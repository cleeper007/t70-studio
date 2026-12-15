/*
 * T70 Studio core: watch protocol, local history store, and health analysis.
 * Pure logic, no DOM. Works in the browser (window.T70Core) and in Node (require).
 *
 * Protocol facts come from public community research on GloryFit-family watches
 * (Gadgetbridge's GloryFit driver and the davidbuzz/RyzeWaveWatch protocol notes).
 * This file is an independent implementation.
 */
(function (root) {
  "use strict";

  // ------------------------------------------------------------------ dates
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const minKey = (d) => dayKey(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  const hourKey = (d) => dayKey(d) + "T" + pad(d.getHours());
  const parseKey = (k) => { // "YYYY-MM-DD", "YYYY-MM-DDTHH" or "YYYY-MM-DDTHH:MM", local time
    const [d, t = "00:00"] = k.split("T");
    const [y, m, dd] = d.split("-").map(Number);
    const [hh, mm = 0] = t.split(":").map(Number);
    return new Date(y, m - 1, dd, hh, mm);
  };
  const addMin = (d, m) => new Date(d.getTime() + m * 60000);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const shortStamp = (d) => dayKey(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());

  // ------------------------------------------------------------------ protocol: phone -> watch
  const Proto = {
    version: () => Uint8Array.of(0xA1),
    battery: () => Uint8Array.of(0xA2),
    setTime: (d) => {
      const y = d.getFullYear();
      return Uint8Array.of(0xA3, (y >> 8) & 0xff, y & 0xff, d.getMonth() + 1, d.getDate(),
        d.getHours(), d.getMinutes(), d.getSeconds());
    },
    stepsFetch: () => Uint8Array.of(0xB2, 0xFA),
    sleepFetch: () => Uint8Array.of(0x31, 0x01),
    hrHistoryFetch: () => Uint8Array.of(0xF7, 0xFA, 0, 0, 0, 0, 0, 0), // zero stamp = everything stored
    spo2HistoryFetch: () => Uint8Array.of(0x34, 0xFA),
    hrMode: () => Uint8Array.of(0xD6, 0x02), // dynamic measuring mode
    hrStart: () => Uint8Array.of(0xE5, 0x11),
    hrStop: () => Uint8Array.of(0xE5, 0x00),
    spo2Start: () => Uint8Array.of(0x34, 0x11),
    findPhoneStop: () => Uint8Array.of(0xD1, 0x0A, 0x00),
    // C5 notification: chunk 0 = C5 00 <type> <totalBytes> + 16 bytes UTF-16BE,
    // then C5 <idx> + 16 bytes each, then C5 FD. Max 127 UTF-16 units.
    notification: (text, type = 4) => {
      if (type === 0) throw new Error("type 0 is an incoming call");
      const units = String(text).slice(0, 127);
      const bytes = [];
      for (let i = 0; i < units.length; i++) {
        const c = units.charCodeAt(i);
        bytes.push((c >> 8) & 0xff, c & 0xff);
      }
      const chunks = [];
      for (let i = 0; i < bytes.length; i += 16) chunks.push(bytes.slice(i, i + 16));
      if (chunks.length === 0) chunks.push([]);
      const pkts = [Uint8Array.from([0xC5, 0x00, type & 0xff, bytes.length, ...chunks[0]])];
      for (let i = 1; i < chunks.length; i++) pkts.push(Uint8Array.from([0xC5, i, ...chunks[i]]));
      pkts.push(Uint8Array.of(0xC5, 0xFD));
      return pkts;
    },
  };

  // ------------------------------------------------------------------ protocol: watch -> phone
  function decode(b) {
    if (!b || !b.length) return { kind: "empty" };
    const op = b[0];
    const ascii = (from) => String.fromCharCode(...b.slice(from)).replace(/\0+$/, "");
    const year = (i) => (b[i] << 8) | b[i + 1];
    switch (op) {
      case 0xA1: return { kind: "version", text: ascii(b[1] === 0x01 ? 2 : 1) };
      case 0xA2: return { kind: "battery", pct: b[1], charging: b[2] === 0x01 };
      case 0xA3: return { kind: "timeAck" };
      case 0xB2:
        if (b[1] === 0xFD) return { kind: "stepsEnd" };
        if (b.length >= 8) return { kind: "stepsRecord", year: year(1), month: b[3], day: b[4], hour: b[5], steps: (b[6] << 8) | b[7] };
        return { kind: "other" };
      case 0xB1:
        if (b.length >= 8) return { kind: "stepsLive", year: year(1), month: b[3], day: b[4], hour: b[5], steps: (b[6] << 8) | b[7] };
        return { kind: "other" };
      case 0x31:
        if (b[1] === 0x01 && b.length >= 7) return { kind: "sleepSession", year: year(2), month: b[4], day: b[5], count: b[6] };
        if (b[1] === 0x02) return { kind: "sleepEnd" };
        return { kind: "other" };
      case 0x32: {
        // 32 <HH mm stage 01 dur16> * n  (arrives on the data channel)
        const entries = [];
        for (let o = 1; o + 6 <= b.length; o += 6) {
          entries.push({ hour: b[o], minute: b[o + 1], stage: b[o + 2], minutes: (b[o + 4] << 8) | b[o + 5] });
        }
        return { kind: "sleepStages", entries };
      }
      case 0xF7:
        if (b[1] === 0xFD) return { kind: "hrHistEnd" };
        if (b.length >= 18 && b[1] === 0x07) {
          return { kind: "hrHistRecord", year: year(1), month: b[3], day: b[4], hour: b[5], values: Array.from(b.slice(6, 18)) };
        }
        if (b[1] === 0x03 && b.length >= 9) return { kind: "hrAuto", year: year(2), month: b[4], day: b[5], hour: b[6], slot: b[7], bpm: b[8] };
        return { kind: "other" };
      case 0xE5:
        if (b[1] === 0x11 && b.length >= 4) return { kind: "hr", bpm: b[3] };
        return { kind: "other" };
      case 0x34:
        if (b[1] === 0x11) return { kind: "spo2Ack" };
        if (b[1] === 0xFA) {
          if (b[2] === 0xFD) return { kind: "spo2HistEnd" };
          if (b.length >= 20) return { kind: "spo2HistRecord", year: year(2), month: b[4], day: b[5], hour: b[6], minute: b[7], values: Array.from(b.slice(8, 20)) };
          return { kind: "other" };
        }
        if (b[1] === 0x00 && b.length >= 4) {
          if (b[2] === 0xFF && b[3] === 0xFF) return { kind: "spo2Fail" };
          return { kind: "spo2", pct: b[3] };
        }
        return { kind: "other" };
      case 0xC5:
        if (b[1] === 0xFD) return { kind: "notifyDone" };
        return { kind: "notifyAck", idx: b[1] };
      case 0xD1:
        if (b[1] === 0x0A) return { kind: "findPhone", on: b[2] === 0x01 };
        return { kind: "other" };
      default: return { kind: "other" };
    }
  }

  // Sleep stage codes. 3 = awake and 4 = REM were checked against GloryFit on Carson's
  // watch (2026-12-15). 1 = deep and 2 = light are still the community-research guess.
  const STAGES = { 1: "deep", 2: "light", 3: "awake", 4: "rem" };
  const STAGE_AWAKE = 3;
  const STAGE_GUESS = true;

  // ------------------------------------------------------------------ history store
  // Everything is kept locally so history keeps growing past the ~7 days the watch holds.
  const STORE_KEY = "t70studio.v1";
  const emptyDb = () => ({ steps: {}, hr: {}, spo2: {}, sleep: {}, live: { hr: [], spo2: [] }, meta: { exported: {} } });

  function loadDb(storage) {
    try {
      const raw = storage && storage.getItem(STORE_KEY);
      if (!raw) return emptyDb();
      const db = Object.assign(emptyDb(), JSON.parse(raw));
      db.meta = Object.assign({ exported: {} }, db.meta);
      db.live = Object.assign({ hr: [], spo2: [] }, db.live);
      return db;
    } catch (e) { return emptyDb(); }
  }
  function saveDb(storage, db) { if (storage) storage.setItem(STORE_KEY, JSON.stringify(db)); }

  // Apply decoded history records to the db.
  function addStepsRecord(db, r) {
    db.steps[r.year + "-" + pad(r.month) + "-" + pad(r.day) + "T" + pad(r.hour)] = r.steps;
  }
  function addHrRecord(db, r) {
    // 12 ten-minute values; the hour byte is the END of the 2-hour window.
    const end = new Date(r.year, r.month - 1, r.day, r.hour, 0);
    const start = addMin(end, -120);
    r.values.forEach((v, i) => { if (v > 0 && v < 0xFF) db.hr[minKey(addMin(start, i * 10))] = v; });
  }
  function addSpo2Record(db, r) {
    const end = new Date(r.year, r.month - 1, r.day, r.hour, r.minute);
    const start = addMin(end, -120);
    r.values.forEach((v, i) => { if (v >= 70 && v <= 100) db.spo2[minKey(addMin(start, i * 10))] = v; });
  }
  // A sleep session is keyed by its wake-up date. Entries after noon belong to the evening before.
  function addSleepSession(db, session, entries) {
    const wake = new Date(session.year, session.month - 1, session.day);
    const segs = entries.map((e) => {
      const base = e.hour >= 12 ? addDays(wake, -1) : wake;
      const start = new Date(base.getFullYear(), base.getMonth(), base.getDate(), e.hour % 24, e.minute % 60);
      return { start: minKey(start), stage: e.stage, min: e.minutes };
    }).filter((s) => s.min > 0).sort((a, b) => (a.start < b.start ? -1 : 1));
    if (segs.length) db.sleep[dayKey(wake)] = segs;
  }
  // Combine two histories (e.g. this browser + the file on disk). Nothing is lost:
  // every reading from either side is kept; when both have the same slot, `b` wins.
  function mergeDb(a, b) {
    const out = emptyDb();
    for (const k of ["steps", "hr", "spo2", "sleep"]) out[k] = Object.assign({}, a[k] || {}, b[k] || {});
    for (const k of ["hr", "spo2"]) {
      const seen = new Set(), list = [];
      for (const x of [...((a.live || {})[k] || []), ...((b.live || {})[k] || [])]) {
        const id = x.t + ":" + x.v;
        if (!seen.has(id)) { seen.add(id); list.push(x); }
      }
      list.sort((x, y) => (x.t < y.t ? -1 : 1));
      out.live[k] = list.slice(-500);
    }
    const ea = (a.meta && a.meta.exported) || {}, eb = (b.meta && b.meta.exported) || {};
    const exported = {};
    for (const k of new Set([...Object.keys(ea), ...Object.keys(eb)])) exported[k] = [ea[k], eb[k]].filter(Boolean).sort().pop();
    const later = (x, y) => [x, y].filter(Boolean).sort().pop();
    out.meta = Object.assign({}, a.meta, b.meta, {
      exported,
      lastSync: later(a.meta && a.meta.lastSync, b.meta && b.meta.lastSync),
      lastExport: later(a.meta && a.meta.lastExport, b.meta && b.meta.lastExport),
      demo: !!((a.meta && a.meta.demo) && (b.meta && b.meta.demo)),
    });
    return out;
  }

  function addLive(db, kind, value, when = new Date()) {
    const list = db.live[kind];
    list.push({ t: minKey(when), v: value });
    if (list.length > 500) list.splice(0, list.length - 500);
  }

  // ------------------------------------------------------------------ analysis
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const median = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const stdev = (a) => {
    if (a.length < 2) return null;
    const m = mean(a);
    return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1));
  };
  // Clock times as minutes after 6 PM, so 11:30 PM and 12:30 AM sit next to each other.
  const eveningMinutes = (d) => (d.getHours() * 60 + d.getMinutes() - 18 * 60 + 1440) % 1440;
  const fromEveningMinutes = (m) => { const t = (Math.round(m) + 18 * 60) % 1440; return { h: Math.floor(t / 60), m: t % 60 }; };
  const fmtClock = (m) => {
    if (m == null) return "--";
    const { h, m: mm } = fromEveningMinutes(m);
    const h12 = ((h + 11) % 12) + 1;
    return h12 + ":" + pad(mm) + (h < 12 ? " AM" : " PM");
  };
  const fmtDur = (min) => {
    if (min == null) return "--";
    const r = Math.round(min);
    return r < 60 ? r + " min" : Math.floor(r / 60) + "h " + pad(r % 60) + "m";
  };

  function analyzeNight(wakeKey, segs) {
    const out = { date: wakeKey, deep: 0, light: 0, rem: 0, awake: 0, other: 0 };
    let first = null, last = null;
    for (const s of segs) {
      const st = parseKey(s.start), en = addMin(st, s.min);
      const name = STAGES[s.stage] || "other";
      out[name] += s.min;
      if (name !== "awake") {
        if (!first || st < first) first = st;
        if (!last || en > last) last = en;
      }
    }
    if (!first) return null;
    out.bedtime = first;
    out.wake = last;
    out.inBed = (last - first) / 60000;
    out.asleep = out.deep + out.light + out.rem + out.other;
    out.efficiency = out.inBed > 0 ? Math.min(1, out.asleep / out.inBed) : null;
    out.deepPct = out.asleep ? out.deep / out.asleep : 0;
    out.bedtimeMin = eveningMinutes(first);
    out.wakeMin = eveningMinutes(last);
    return out;
  }

  // T70 Studio sleep score (0-100). See docs/ANALYSIS.md.
  function sleepScore(n, typicalBedtime, targetMin = 480) {
    const clamp = (x) => Math.max(0, Math.min(1, x));
    const dur = clamp(n.asleep / targetMin) * 40;
    const eff = clamp(((n.efficiency || 0) - 0.75) / 0.2) * 25;
    const deep = clamp(n.deepPct / 0.2) * 20;
    let cons = 15;
    if (typicalBedtime != null) cons = clamp(1 - Math.abs(n.bedtimeMin - typicalBedtime) / 90) * 15;
    return Math.round(dur + eff + deep + cons);
  }

  function nights(db) {
    const list = Object.keys(db.sleep).sort().map((k) => analyzeNight(k, db.sleep[k])).filter(Boolean);
    list.forEach((n, i) => {
      const prev = list.slice(Math.max(0, i - 14), i).map((x) => x.bedtimeMin);
      n.score = sleepScore(n, prev.length >= 3 ? median(prev) : null);
    });
    return list;
  }

  function dailyHealth(db) {
    const days = {};
    const day = (k) => (days[k] = days[k] || { date: k, steps: 0, hr: [], spo2: [] });
    for (const [k, v] of Object.entries(db.steps)) day(k.slice(0, 10)).steps += v;
    for (const [k, v] of Object.entries(db.hr)) day(k.slice(0, 10)).hr.push({ t: parseKey(k), v });
    for (const [k, v] of Object.entries(db.spo2)) day(k.slice(0, 10)).spo2.push({ t: parseKey(k), v });
    const sleepByWake = {};
    nights(db).forEach((n) => (sleepByWake[n.date] = n));
    return Object.keys(days).sort().map((k) => {
      const d = days[k];
      const n = sleepByWake[k];
      const inSleep = (x) => n && x.t >= n.bedtime && x.t <= n.wake;
      // Resting HR estimate: median of readings while asleep, else mean of the lowest quarter.
      let resting = null;
      const sleepHr = d.hr.filter(inSleep).map((x) => x.v);
      if (sleepHr.length >= 3) resting = median(sleepHr);
      else if (d.hr.length >= 4) {
        const s = d.hr.map((x) => x.v).sort((a, b) => a - b);
        resting = mean(s.slice(0, Math.max(1, Math.floor(s.length / 4))));
      }
      const sp = (d.spo2.filter(inSleep).length >= 3 ? d.spo2.filter(inSleep) : d.spo2).map((x) => x.v);
      return {
        date: k,
        steps: d.steps,
        restingHr: resting == null ? null : Math.round(resting),
        avgHr: d.hr.length ? Math.round(mean(d.hr.map((x) => x.v))) : null,
        spo2: sp.length ? Math.round(mean(sp) * 10) / 10 : null,
        spo2Low: sp.length ? Math.min(...sp) : null,
        spo2Count: sp.length,
        spo2Under90: sp.filter((v) => v < 90).length,
      };
    });
  }

  // Compare the last `span` days against the `span` days before that.
  function windows(list, span, today) {
    const end = today || new Date();
    const k = (d) => dayKey(d);
    const curFrom = k(addDays(end, -(span - 1))), prevFrom = k(addDays(end, -(2 * span - 1))), to = k(end);
    return {
      cur: list.filter((x) => x.date >= curFrom && x.date <= to),
      prev: list.filter((x) => x.date >= prevFrom && x.date < curFrom),
    };
  }

  function trends(db, today) {
    const ns = nights(db), hs = dailyHealth(db);
    const sw = windows(ns, 7, today), hw = windows(hs, 7, today);
    const avg = (arr, f) => { const v = arr.map(f).filter((x) => x != null); return v.length ? mean(v) : null; };
    const t = {
      nights: ns, days: hs,
      sleep: {
        cur: avg(sw.cur, (n) => n.asleep), prev: avg(sw.prev, (n) => n.asleep),
        bed: avg(sw.cur, (n) => n.bedtimeMin), bedPrev: avg(sw.prev, (n) => n.bedtimeMin),
        wake: avg(sw.cur, (n) => n.wakeMin),
        bedSpread: stdev(sw.cur.map((n) => n.bedtimeMin)), bedSpreadPrev: stdev(sw.prev.map((n) => n.bedtimeMin)),
        score: avg(sw.cur, (n) => n.score), scorePrev: avg(sw.prev, (n) => n.score),
        deepPct: avg(sw.cur, (n) => n.deepPct), eff: avg(sw.cur, (n) => n.efficiency),
        count: sw.cur.length, countPrev: sw.prev.length,
      },
      health: {
        rhr: avg(hw.cur, (d) => d.restingHr), rhrPrev: avg(hw.prev, (d) => d.restingHr),
        // today isn't over yet, so leave it out of the step average
        steps: avg(hw.cur.filter((d) => d.steps > 0 && d.date !== dayKey(today || new Date())), (d) => d.steps),
        stepsPrev: avg(hw.prev.filter((d) => d.steps > 0), (d) => d.steps),
        spo2: avg(hw.cur, (d) => d.spo2), spo2Prev: avg(hw.prev, (d) => d.spo2),
        spo2Under90: hw.cur.reduce((s, d) => s + d.spo2Under90, 0),
        spo2Count: hw.cur.reduce((s, d) => s + d.spo2Count, 0),
      },
    };
    t.insights = insights(t);
    return t;
  }

  function insights(t) {
    const out = [];
    const s = t.sleep, h = t.health;
    const signed = (x, unit) => (x > 0 ? "+" : "") + Math.round(x) + unit;
    if (s.count === 0) {
      out.push({ tone: "neutral", text: "No sleep data yet. Wear the watch to bed, then sync in the morning." });
      return out;
    }
    if (s.cur != null && s.prev != null && s.countPrev >= 3) {
      const d = s.cur - s.prev;
      if (Math.abs(d) >= 10) out.push({ tone: d > 0 ? "good" : "bad", text: "You're averaging " + fmtDur(s.cur) + " of sleep this week, " + (d > 0 ? "up " : "down ") + fmtDur(Math.abs(d)) + " from last week." });
      else out.push({ tone: "neutral", text: "Sleep is steady at about " + fmtDur(s.cur) + " a night, close to last week." });
    } else if (s.cur != null) {
      out.push({ tone: "neutral", text: "You're averaging " + fmtDur(s.cur) + " of sleep over the last " + s.count + " night" + (s.count === 1 ? "" : "s") + "." });
    }
    if (s.cur != null && s.cur < 420) out.push({ tone: "bad", text: "That's under 7 hours. Most adults do best with 7 to 9." });
    if (s.bed != null && s.bedPrev != null && s.countPrev >= 3) {
      const d = s.bed - s.bedPrev;
      if (Math.abs(d) >= 15) out.push({ tone: d < 0 ? "good" : "neutral", text: "You're falling asleep around " + fmtClock(s.bed) + ", " + Math.abs(Math.round(d)) + " min " + (d < 0 ? "earlier" : "later") + " than last week." });
    } else if (s.bed != null) {
      out.push({ tone: "neutral", text: "You usually fall asleep around " + fmtClock(s.bed) + "." });
    }
    if (s.bedSpread != null) {
      if (s.bedSpread > 60) out.push({ tone: "bad", text: "Your bedtime swings by about " + Math.round(s.bedSpread) + " min night to night. A steadier bedtime tends to improve sleep quality." });
      else if (s.bedSpread <= 30 && s.count >= 4) out.push({ tone: "good", text: "Your bedtime has been really consistent this week." });
    }
    if (s.score != null && s.scorePrev != null && s.countPrev >= 3 && Math.abs(s.score - s.scorePrev) >= 3) {
      out.push({ tone: s.score > s.scorePrev ? "good" : "bad", text: "Sleep score is " + Math.round(s.score) + " this week (" + signed(s.score - s.scorePrev, "") + " vs last week)." });
    }
    if (h.rhr != null && h.rhrPrev != null && Math.abs(h.rhr - h.rhrPrev) >= 2) {
      out.push({ tone: h.rhr < h.rhrPrev ? "good" : "neutral", text: "Resting heart rate is about " + Math.round(h.rhr) + " bpm, " + signed(h.rhr - h.rhrPrev, " bpm") + " vs last week. " + (h.rhr < h.rhrPrev ? "Lower usually means you're well rested or getting fitter." : "A rise can come from short sleep, stress, a hard workout or getting sick.") });
    }
    if (h.steps != null && h.stepsPrev != null && h.stepsPrev > 0) {
      const p = (h.steps - h.stepsPrev) / h.stepsPrev;
      if (Math.abs(p) >= 0.1) out.push({ tone: p > 0 ? "good" : "neutral", text: "Steps are " + (p > 0 ? "up " : "down ") + Math.round(Math.abs(p) * 100) + "% this week (" + Math.round(h.steps).toLocaleString("en-US") + " a day)." });
    }
    if (h.spo2Count >= 6 && h.spo2Under90 / h.spo2Count > 0.2) {
      out.push({ tone: "bad", text: Math.round((h.spo2Under90 / h.spo2Count) * 100) + "% of blood oxygen readings were under 90% this week." });
    }
    return out;
  }

  // ------------------------------------------------------------------ Apple Health export
  // Produces JSON for the iPhone Shortcut described in docs/APPLE_HEALTH.md.
  // Only complete data newer than the last export is included, so nothing gets logged twice.
  function healthExport(db, opts = {}) {
    const now = opts.now || new Date();
    const since = opts.all ? {} : db.meta.exported || {};
    const newer = (k, key) => !since[key] || k > since[key];
    const out = { app: "T70 Studio", format: 1, exportedAt: shortStamp(now), steps: [], heartRate: [], oxygen: [], sleep: [] };
    const marks = {};
    const mark = (key, k) => { if (!marks[key] || k > marks[key]) marks[key] = k; };

    for (const k of Object.keys(db.steps).sort()) {
      const start = parseKey(k), end = addMin(start, 60);
      if (end > now || !newer(k, "steps") || db.steps[k] <= 0) continue;
      out.steps.push({ start: shortStamp(start), end: shortStamp(end), value: db.steps[k] });
      mark("steps", k);
    }
    for (const k of Object.keys(db.hr).sort()) {
      if (!newer(k, "hr")) continue;
      out.heartRate.push({ date: shortStamp(parseKey(k)), value: db.hr[k] });
      mark("hr", k);
    }
    for (const k of Object.keys(db.spo2).sort()) {
      if (!newer(k, "spo2")) continue;
      out.oxygen.push({ date: shortStamp(parseKey(k)), value: db.spo2[k] });
      mark("spo2", k);
    }
    for (const k of Object.keys(db.sleep).sort()) {
      // Nights are keyed by wake-up date, so today's key is last night (already finished).
      if (!newer(k, "sleep") || k > dayKey(now)) continue;
      for (const s of db.sleep[k]) {
        const st = parseKey(s.start), en = addMin(st, s.min);
        const name = STAGES[s.stage] || "light";
        out.sleep.push({
          start: shortStamp(st), end: shortStamp(en), stage: name,
          health: name === "awake" ? "Awake" : name === "deep" ? "Deep" : name === "rem" ? "REM" : "Core",
        });
      }
      mark("sleep", k);
    }
    return { json: out, marks };
  }
  function commitExport(db, marks) {
    db.meta.exported = Object.assign({}, db.meta.exported, marks);
    db.meta.lastExport = shortStamp(new Date());
  }

  // ------------------------------------------------------------------ demo data
  // Fake but realistic history so the screens can be explored before syncing.
  function demoDb(days = 45, today = new Date(), seed = 7) {
    let x = seed;
    const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    const db = emptyDb();
    db.meta.demo = true;
    for (let i = days; i >= 0; i--) {
      const d = addDays(today, -i);
      const improving = (days - i) / days; // trends get a little better over time
      // sleep: bedtime drifts earlier, duration grows
      const bedMin = 23 * 60 + 55 - improving * 40 + (rnd() - 0.5) * 70;
      const asleep = 380 + improving * 55 + (rnd() - 0.5) * 70;
      const bed = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 0, 0);
      bed.setMinutes(bedMin);
      const segs = [];
      let t = bed, left = Math.round(asleep);
      let cyc = 0;
      while (left >= 1 && cyc < 40) {
        const pattern = cyc < 2 ? [[2, 25], [1, 30], [2, 20], [4, 15]] : [[2, 35], [1, 10], [4, 25], [3, 4]];
        for (const [st, m0] of pattern) {
          const m = Math.max(3, Math.round(m0 * (0.7 + rnd() * 0.6)));
          const use = st === STAGE_AWAKE ? m : Math.min(m, Math.round(left));
          if (use <= 0) break;
          segs.push({ start: minKey(t), stage: st, min: use });
          t = addMin(t, use);
          if (st !== STAGE_AWAKE) left -= use;
          if (left <= 0) break;
        }
        cyc++;
      }
      db.sleep[dayKey(d)] = segs;
      const wake = t;
      // heart rate every 10 minutes
      const rhr = 62 - improving * 4 + (rnd() - 0.5) * 3;
      for (let m = 0; m < 1440; m += 10) {
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m);
        if (i === 0 && at > today) break;
        const sleeping = at >= bed && at <= wake;
        const hr = sleeping ? rhr + rnd() * 4 : rhr + 14 + rnd() * 25 + (at.getHours() === 17 && rnd() > 0.5 ? 40 : 0);
        db.hr[minKey(at)] = Math.round(hr);
        if (sleeping) db.spo2[minKey(at)] = Math.round(95 + rnd() * 3.4);
      }
      // steps per hour
      const daySteps = 5500 + improving * 2500 + (rnd() - 0.5) * 3000;
      for (let h = 8; h <= 21; h++) {
        const at = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h);
        if (i === 0 && at > today) break;
        db.steps[hourKey(at)] = Math.max(0, Math.round((daySteps / 14) * (0.4 + rnd() * 1.2)));
      }
    }
    return db;
  }

  const api = {
    Proto, decode, STAGES, STAGE_GUESS,
    loadDb, saveDb, emptyDb, STORE_KEY,
    addStepsRecord, addHrRecord, addSpo2Record, addSleepSession, addLive, mergeDb,
    analyzeNight, sleepScore, nights, dailyHealth, trends, insights,
    healthExport, commitExport, demoDb,
    util: { dayKey, minKey, hourKey, parseKey, addDays, addMin, fmtClock, fmtDur, eveningMinutes, mean, median, stdev, shortStamp },
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.T70Core = api;
})(typeof window !== "undefined" ? window : this);
