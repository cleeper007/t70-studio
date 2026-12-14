/* T70 Studio app: Bluetooth connection, syncing, and screens. */
(function () {
  "use strict";
  const C = window.T70Core, Ch = window.Charts, U = C.util;
  const { Proto, decode } = C;

  // Only the watch's normal command channels and the standard battery service.
  // The Realtek OTA/DFU services are deliberately NOT listed, so the browser refuses any access to them.
  const uuid16 = (n) => "0000" + n.toString(16).padStart(4, "0") + "-0000-1000-8000-00805f9b34fb";
  const SVC_CMD = uuid16(0x55ff), CHR_CMD_W = uuid16(0x33f1), CHR_CMD_N = uuid16(0x33f2);
  const SVC_DATA = uuid16(0x56ff), CHR_DATA_W = uuid16(0x34f1), CHR_DATA_N = uuid16(0x34f2);
  const SVC_BATT = uuid16(0x180f), CHR_BATT = uuid16(0x2a19);
  const STEP_GOAL = 8000, SLEEP_GOAL = 480;

  const $ = (id) => document.getElementById(id);
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(" ").toUpperCase();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let storage = null;
  try { storage = window.localStorage; } catch (e) { storage = null; }

  let db = C.loadDb(storage);
  const F = window.FolderStore;
  let folderTimer = null, folderSavedAt = null;
  const save = () => {
    try { C.saveDb(storage, db); } catch (e) { log("sys", "Couldn't save: " + e.message); }
    if (F && F.supported && !db.meta.demo) {
      clearTimeout(folderTimer);
      folderTimer = setTimeout(saveToFolder, 1500);
    }
  };
  async function saveToFolder() {
    try {
      if (await F.save(db, U.dayKey(new Date()))) { folderSavedAt = new Date(); updateFolderUi(); }
    } catch (e) { log("sys", "Couldn't save to folder: " + e.message); updateFolderUi(); }
  }

  let device = null, chrCmdW = null, chrDataW = null;
  let hrOn = false, spo2StartedAt = 0;
  let sleepSession = null, sleepEntries = [];
  const hrLive = [];
  const waiters = [];
  let nightIdx = -1;
  const range = { sleep: 30, trends: 30 };

  // ================================================================ visuals: shared
  const RING_C = 2 * Math.PI * 62;
  function setRing(id, frac) {
    const e = $(id);
    e.style.strokeDasharray = RING_C;
    e.style.strokeDashoffset = RING_C * (1 - Math.max(0, Math.min(1, frac || 0)));
  }
  const shortDate = (k) => { const d = U.parseKey(k); return (d.getMonth() + 1) + "/" + d.getDate(); };
  const longDate = (k) => U.parseKey(k).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const scoreColor = (s) => (s >= 80 ? "var(--green)" : s >= 60 ? "var(--yellow)" : "var(--red)");

  function log(cls, t) {
    const el = $("log");
    const line = document.createElement("div");
    line.className = cls;
    line.textContent = new Date().toLocaleTimeString() + "  " + t;
    el.appendChild(line);
    while (el.childNodes.length > 400) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
  }

  // ================================================================ tabs
  const TABS = ["today", "sleep", "trends", "data"];
  function showTab(name) {
    if (!TABS.includes(name)) name = "today";
    currentTab = name;
    if (location.hash.slice(1) !== name) history.replaceState(null, "", "#" + name);
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    document.querySelectorAll(".tabpane").forEach((p) => p.classList.toggle("hidden", p.id !== "tab-" + name));
    render(name);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  let currentTab = "today";
  document.querySelectorAll(".tab").forEach((t) => (t.onclick = () => showTab(t.dataset.tab)));
  document.querySelectorAll(".seg").forEach((seg) => seg.querySelectorAll("button").forEach((b) => (b.onclick = () => {
    seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    range[seg.dataset.rangeFor] = Number(b.dataset.r);
    render(currentTab);
  })));

  function render(name) {
    $("demoNotice").classList.toggle("hidden", !db.meta.demo);
    $("sfSync").textContent = db.meta.lastSync ? db.meta.lastSync.slice(5).replace("-", "/").replace(" ", ", ") : "Never";
    if (name === "today") renderToday();
    if (name === "sleep") renderSleep();
    if (name === "trends") renderTrends();
    if (name === "data") renderData();
  }

  // ================================================================ TODAY
  function renderToday() {
    $("today").textContent = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    const todayKey = U.dayKey(new Date());
    const steps = Object.entries(db.steps).filter(([k]) => k.startsWith(todayKey)).reduce((s, [, v]) => s + v, 0);
    if (Object.keys(db.steps).length) showSteps(steps);
    const t = C.trends(db);
    const last = t.nights[t.nights.length - 1];
    if (last) {
      $("sleepNum").textContent = last.score;
      setRing("ringSleep", last.score / 100);
      $("ringSleep").style.stroke = scoreColor(last.score);
      $("sleepRingSub").textContent = U.fmtDur(last.asleep) + (last.date === todayKey ? " last night" : " on " + shortDate(last.date));
    }
    if (!hrOn) {
      const rhr = [...t.days].reverse().find((d) => d.restingHr != null);
      if (rhr) {
        $("hrNum").textContent = rhr.restingHr;
        setRing("ringHr", (rhr.restingHr - 40) / (100 - 40));
        $("hrRingSub").textContent = "Resting";
      }
    }
    const ins = t.insights[0];
    if (ins) $("weekInsight").textContent = ins.text;
  }

  function showSteps(total) {
    $("stepsNum").textContent = total >= 10000 ? (total / 1000).toFixed(1) + "k" : total.toLocaleString();
    setRing("ringSteps", total / STEP_GOAL);
    $("stepsMeta").textContent = Math.round((total / STEP_GOAL) * 100) + "% of 8,000";
  }

  function showBattery(pct, charging) {
    $("battNum").textContent = pct;
    setRing("ringBatt", pct / 100);
    $("ringBatt").style.stroke = pct <= 20 ? "var(--red)" : "var(--yellow)";
    $("batteryMeta").textContent = charging ? "Charging" : pct <= 20 ? "Low" : "";
  }

  const ZONE_COLORS = ["#4da3ff", "#2fe39a", "#ffd23f", "#ff8a3d", "#ff4d5e"];
  const hrZone = (b) => (b < 100 ? 0 : b < 120 ? 1 : b < 140 ? 2 : b < 160 ? 3 : 4);
  function drawSpark() {
    const pts = hrLive.slice(-60);
    if (pts.length < 2) return;
    const lo = Math.min(...pts) - 5, hi = Math.max(...pts) + 5;
    const x = (i) => (i / (pts.length - 1)) * 300, y = (v) => 82 - ((v - lo) / (hi - lo || 1)) * 74;
    let d = "M" + x(0) + " " + y(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const cx = (x(i - 1) + x(i)) / 2;
      d += " C" + cx + " " + y(pts[i - 1]) + " " + cx + " " + y(pts[i]) + " " + x(i) + " " + y(pts[i]);
    }
    $("sparkLine").setAttribute("d", d);
    $("sparkArea").setAttribute("d", d + " L300 90 L0 90 Z");
  }
  function showHr(bpm) {
    hrLive.push(bpm);
    $("hr").textContent = bpm;
    $("hrNum").textContent = bpm;
    $("hrRingSub").textContent = "Live";
    setRing("ringHr", (bpm - 40) / (190 - 40));
    const z = hrZone(bpm);
    document.querySelectorAll("#zone span").forEach((s, i) => (s.style.background = i <= z ? ZONE_COLORS[i] : ""));
    $("hrMeta").textContent = "Updated " + new Date().toLocaleTimeString();
    drawSpark();
  }
  function setHrUi(on) {
    hrOn = on;
    $("btnHr").textContent = on ? "Stop" : "Start live";
    $("heartIcon").classList.toggle("beat", on);
    $("hrChip").textContent = on ? "Live" : "Idle";
    $("hrChip").classList.toggle("live", on);
  }

  // ================================================================ SLEEP
  function renderSleep() {
    const ns = C.nights(db);
    if (!ns.length) {
      $("nightDate").textContent = "No nights yet";
      ["nAsleep", "nBed", "nWake", "nEff"].forEach((id) => ($(id).textContent = "--"));
      $("nightScore").textContent = "--"; setRing("ringNight", 0);
      $("hypno").innerHTML = ""; $("stageBar").innerHTML = ""; $("stageLegend").innerHTML = ""; $("hypnoAxis").innerHTML = "";
    } else {
      if (nightIdx < 0 || nightIdx >= ns.length) nightIdx = ns.length - 1;
      const n = ns[nightIdx];
      $("nightDate").textContent = "Woke " + longDate(n.date);
      $("nightPrev").disabled = nightIdx === 0;
      $("nightNext").disabled = nightIdx === ns.length - 1;
      $("nightScore").textContent = n.score;
      setRing("ringNight", n.score / 100);
      $("ringNight").style.stroke = scoreColor(n.score);
      $("nAsleep").textContent = U.fmtDur(n.asleep);
      $("nBed").textContent = U.fmtClock(n.bedtimeMin);
      $("nWake").textContent = U.fmtClock(n.wakeMin);
      $("nEff").textContent = n.efficiency != null ? Math.round(n.efficiency * 100) + "%" : "--";

      const segs = db.sleep[n.date].map((s) => ({ start: U.parseKey(s.start), min: s.min, stage: C.STAGES[s.stage] || "other" }));
      const from = segs[0].start, last = segs[segs.length - 1];
      const to = new Date(last.start.getTime() + last.min * 60000);
      Ch.hypnogram($("hypno"), segs, from, to);
      const ticks = 5, axis = [];
      for (let i = 0; i <= ticks; i++) {
        const t = new Date(from.getTime() + ((to - from) * i) / ticks);
        axis.push("<span>" + U.fmtClock(U.eveningMinutes(t)) + "</span>");
      }
      $("hypnoAxis").innerHTML = axis.join("");
      const total = n.deep + n.light + n.rem + n.awake + n.other || 1;
      const parts = [["deep", "Deep", n.deep], ["light", "Light", n.light + n.other], ["rem", "REM", n.rem], ["awake", "Awake", n.awake]];
      $("stageBar").innerHTML = parts.map(([k, , v]) => '<span style="width:' + (v / total) * 100 + "%;background:" + Ch.STAGE_COLOR[k] + '"></span>').join("");
      $("stageLegend").innerHTML = parts.map(([k, label, v]) => '<span><i style="background:' + Ch.STAGE_COLOR[k] + '"></i>' + label + "<b>" + U.fmtDur(v) + "</b></span>").join("");
    }

    const N = range.sleep;
    const keys = lastDays(N);
    const byDate = Object.fromEntries(ns.map((n) => [n.date, n]));
    Ch.bars($("chSleepDur"), keys.map((k) => {
      const n = byDate[k];
      return { label: shortDate(k), value: n ? n.asleep / 60 : null, color: n ? scoreColor(n.score) : null };
    }), { lo: 0, hi: 10, ticks: 5, fmt: (v) => Math.round(v) + "h", tip: (v) => U.fmtDur(v * 60), goal: SLEEP_GOAL / 60, goalLabel: "8h", emptyMsg: "Sync a few nights to see this" });
    const inRange = keys.map((k) => byDate[k]).filter(Boolean);
    const avgDur = U.mean(inRange.map((n) => n.asleep));
    $("sleepDurNote").textContent = avgDur != null ? "Average " + U.fmtDur(avgDur) + " over " + inRange.length + " nights." : "";

    Ch.line($("chBedtime"), keys.map((k) => ({ label: shortDate(k), value: byDate[k] ? byDate[k].bedtimeMin : null })),
      { color: "var(--violet)", fill: "#9b7bff", invert: true, fmt: (v) => U.fmtClock(v), ticks: 4,
        avg: U.mean(inRange.map((n) => n.bedtimeMin)), emptyMsg: "Sync a few nights to see this" });
    const spread = U.stdev(inRange.map((n) => n.bedtimeMin));
    $("bedNote").textContent = inRange.length ? "Usually around " + U.fmtClock(U.mean(inRange.map((n) => n.bedtimeMin))) +
      (spread != null ? ", give or take " + Math.round(spread) + " min." : ".") : "";

    Ch.line($("chScore"), keys.map((k) => ({ label: shortDate(k), value: byDate[k] ? byDate[k].score : null })),
      { color: "var(--green)", fill: "#2fe39a", lo: 0, hi: 100, ticks: 4, avg: U.mean(inRange.map((n) => n.score)), emptyMsg: "Sync a few nights to see this" });
    $("scoreNote").textContent = inRange.length ? "Average " + Math.round(U.mean(inRange.map((n) => n.score))) + "." : "";
  }
  $("nightPrev").onclick = () => { nightIdx--; renderSleep(); };
  $("nightNext").onclick = () => { nightIdx++; renderSleep(); };

  function lastDays(n) {
    const out = [], now = new Date();
    for (let i = n - 1; i >= 0; i--) out.push(U.dayKey(U.addDays(now, -i)));
    return out;
  }

  // ================================================================ TRENDS
  function renderTrends() {
    const t = C.trends(db);
    $("insights").innerHTML = t.insights.length ? t.insights.map((i) =>
      '<div class="insight ' + i.tone + '"><span class="ic">' + (i.tone === "good" ? "&#8593;" : i.tone === "bad" ? "!" : "i") + "</span><span>" +
      i.text.replace(/</g, "&lt;") + "</span></div>").join("") : '<div class="insight neutral"><span class="ic">i</span><span>Sync your watch to start building trends.</span></div>';

    const s = t.sleep, h = t.health;
    const kpi = (label, v, d, goodWhenUp, fmtD) => {
      let cls = "", txt = "No last-week data";
      if (d != null && isFinite(d)) {
        cls = Math.abs(d) < 0.5 ? "" : (d > 0) === goodWhenUp ? "up" : "down";
        txt = (d > 0 ? "+" : "") + fmtD(d) + " vs last week";
      }
      return '<div class="kpi"><div class="eyebrow">' + label + '</div><div class="v">' + v + '</div><div class="d ' + cls + '">' + txt + "</div></div>";
    };
    const diff = (a, b) => (a != null && b != null ? a - b : null);
    $("kpis").innerHTML =
      kpi("Avg sleep", U.fmtDur(s.cur), diff(s.cur, s.prev), true, (d) => Math.round(d) + " min") +
      kpi("Sleep score", s.score != null ? Math.round(s.score) : "--", diff(s.score, s.scorePrev), true, (d) => Math.round(d)) +
      kpi("Resting HR", h.rhr != null ? Math.round(h.rhr) + " bpm" : "--", diff(h.rhr, h.rhrPrev), false, (d) => Math.round(d) + " bpm") +
      kpi("Daily steps", h.steps != null ? Math.round(h.steps).toLocaleString() : "--", diff(h.steps, h.stepsPrev), true, (d) => Math.round(d).toLocaleString());

    const keys = lastDays(range.trends);
    const byDate = Object.fromEntries(t.days.map((d) => [d.date, d]));
    const rhrVals = keys.map((k) => (byDate[k] ? byDate[k].restingHr : null));
    Ch.line($("chRhr"), keys.map((k, i) => ({ label: shortDate(k), value: rhrVals[i] })),
      { color: "var(--red)", fill: "#ff4d5e", fmt: (v) => Math.round(v), tip: (v) => v + " bpm", avg: U.mean(rhrVals.filter((v) => v != null)), emptyMsg: "Needs heart rate history" });
    const todayKey = U.dayKey(new Date());
    Ch.bars($("chSteps"), keys.map((k) => ({ label: shortDate(k), value: byDate[k] ? byDate[k].steps : null,
      color: byDate[k] && byDate[k].steps >= STEP_GOAL ? "var(--green)" : "#6fa8ff", dim: k === todayKey })),
      { lo: 0, fmt: (v) => (v >= 1000 ? Math.round(v / 1000) + "k" : Math.round(v)), tip: (v) => Math.round(v).toLocaleString() + " steps", goal: STEP_GOAL, goalLabel: "8k", emptyMsg: "Needs step history" });
    Ch.line($("chSpo2"), keys.map((k) => ({ label: shortDate(k), value: byDate[k] ? byDate[k].spo2 : null })),
      { color: "var(--blue)", fill: "#4da3ff", lo: 88, hi: 100, ticks: 3, fmt: (v) => Math.round(v) + "%", tip: (v) => v + "%", emptyMsg: "Needs blood oxygen history" });
  }

  // ================================================================ DATA
  function renderData() {
    const ns = Object.keys(db.sleep).length, hd = new Set(Object.keys(db.hr).map((k) => k.slice(0, 10))).size;
    const allDays = [...Object.keys(db.steps), ...Object.keys(db.hr), ...Object.keys(db.sleep)].map((k) => k.slice(0, 10)).sort();
    $("dbStats").textContent = allDays.length
      ? ns + " nights of sleep, " + hd + " days of heart rate, " + Object.keys(db.spo2).length + " oxygen readings. From " + longDate(allDays[0]) + " to " + longDate(allDays[allDays.length - 1]) + "."
      : "Nothing synced yet.";
    $("healthChip").textContent = db.meta.lastExport ? "Last export " + db.meta.lastExport : "Not exported yet";
  }

  function exportPayload(all) {
    const { json, marks } = C.healthExport(db, { all });
    const n = json.steps.length + json.heartRate.length + json.oxygen.length + json.sleep.length;
    return { text: JSON.stringify(json), marks, n, json };
  }
  function exportDone(p) {
    C.commitExport(db, p.marks); save(); renderData();
    $("healthMeta").textContent = p.json.steps.length + " step hours, " + p.json.heartRate.length + " heart rate, " + p.json.oxygen.length +
      " oxygen and " + p.json.sleep.length + " sleep entries copied.";
  }
  $("btnHealthCopy").onclick = async () => {
    const p = exportPayload(false);
    if (!p.n) { $("healthMeta").textContent = "Nothing new since your last export."; return; }
    try { await navigator.clipboard.writeText(p.text); exportDone(p); }
    catch (e) { $("healthMeta").textContent = "Couldn't copy (" + e.message + "). Try Download as file."; }
  };
  $("btnHealthFile").onclick = () => {
    const p = exportPayload(false);
    if (!p.n) { $("healthMeta").textContent = "Nothing new since your last export."; return; }
    download("t70-health-" + U.dayKey(new Date()) + ".json", p.text); exportDone(p);
  };
  $("btnHealthAll").onclick = async () => {
    if (!confirm("Re-export everything? If it's already in Health, it will show up twice.")) return;
    const p = exportPayload(true);
    try { await navigator.clipboard.writeText(p.text); exportDone(p); }
    catch (e) { download("t70-health-all.json", p.text); exportDone(p); }
  };
  function download(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  $("btnBackup").onclick = () => download("t70-studio-backup-" + U.dayKey(new Date()) + ".json", JSON.stringify(db));
  $("fileRestore").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const incoming = JSON.parse(await f.text());
      if (!incoming.steps || !incoming.sleep) throw new Error("not a T70 Studio backup");
      if (!confirm("Replace the data in this browser with this backup?")) return;
      db = Object.assign(C.emptyDb(), incoming); save(); nightIdx = -1;
      alert("Backup restored."); render(currentTab);
    } catch (err) { alert("Couldn't restore: " + err.message); }
    e.target.value = "";
  };
  $("btnDemo").onclick = () => {
    const hasReal = !db.meta.demo && (Object.keys(db.sleep).length || Object.keys(db.steps).length);
    if (hasReal && !confirm("This replaces your synced data with demo data. Back up first if you want to keep it. Continue?")) return;
    db = C.demoDb(45); save(); nightIdx = -1; render(currentTab);
  };
  $("btnClear").onclick = () => {
    if (!confirm("Erase all T70 Studio data in this browser? This can't be undone.")) return;
    db = C.emptyDb(); save(); nightIdx = -1; render(currentTab);
  };

  // ================================================================ save on this Mac
  async function updateFolderUi() {
    if (!F || !F.supported) {
      $("folderTile").classList.add("hidden");
      $("sfFolder").textContent = "Not supported";
      return;
    }
    const st = await F.status();
    const name = F.folderName();
    const on = st === "ready", needs = st === "needs-permission";
    $("btnFolder").textContent = st === "off" ? "Choose folder" : "Change folder";
    $("btnFolder").classList.toggle("cta", st === "off");
    $("btnFolderSave").classList.toggle("hidden", !on);
    $("btnFolderReconnect").classList.toggle("hidden", !needs);
    $("btnFolderReconnect").classList.toggle("cta", needs);
    $("btnFolderOff").classList.toggle("hidden", st === "off");
    $("folderChip").textContent = on ? "On" : needs ? "Paused" : "Off";
    $("sfFolder").textContent = on ? name : needs ? "Click to reconnect" : "Off";
    $("folderText").textContent = on
      ? 'Saving to "' + name + '" as ' + F.MAIN_FILE + " after every sync, plus a copy per day in Daily backups."
      : needs ? 'Chrome needs your OK again to keep saving to "' + name + '".'
      : "Pick a folder and your history is saved there as a file after every sync. Picking an iCloud Drive folder also gets it onto your iPhone.";
    $("folderMeta").textContent = folderSavedAt ? "Last saved " + folderSavedAt.toLocaleTimeString() : "";
  }

  // Pull in what's on disk and combine it with this browser's copy.
  async function loadFromFolder() {
    const disk = await F.load();
    if (disk && disk.steps) {
      const local = db.meta.demo ? C.emptyDb() : db;
      db = C.mergeDb(disk, local);
      nightIdx = -1;
      C.saveDb(storage, db);
      log("sys", "Loaded history from your folder");
    }
    await saveToFolder();
    render(currentTab);
  }

  if (F && F.supported) {
    $("btnFolder").onclick = async () => {
      try {
        await F.choose();
        await loadFromFolder();
      } catch (e) { if (e.name !== "AbortError") alert("Couldn't use that folder: " + e.message); }
      updateFolderUi();
    };
    const reconnect = async () => {
      if (await F.reconnect()) await loadFromFolder();
      updateFolderUi();
    };
    $("btnFolderReconnect").onclick = reconnect;
    $("sfFolder").onclick = () => { if ($("sfFolder").textContent === "Click to reconnect") reconnect(); };
    $("btnFolderSave").onclick = () => saveToFolder();
    $("btnFolderOff").onclick = async () => {
      if (!confirm("Stop saving to this folder? Files already saved stay where they are.")) return;
      await F.forget(); folderSavedAt = null; updateFolderUi();
    };
    F.status().then((st) => (st === "ready" ? loadFromFolder() : null)).catch(() => {}).finally(updateFolderUi);
  } else {
    updateFolderUi();
  }

  // ================================================================ Bluetooth
  function setConnected(on) {
    $("status").classList.toggle("on", on);
    $("statusText").textContent = on ? "Connected" : "Offline";
    document.querySelectorAll("[data-needs-conn]").forEach((b) => (b.disabled = !on));
    $("btnConnect").classList.toggle("hidden", on);
    $("btnDisconnect").classList.toggle("hidden", !on);
    if (!on) setHrUi(false);
  }

  async function send(pkt, channel = "cmd") {
    const chr = channel === "data" ? chrDataW : chrCmdW;
    if (!chr) throw new Error("Not connected");
    log("out", "→ " + hex(pkt));
    if (chr.writeValueWithoutResponse) await chr.writeValueWithoutResponse(pkt);
    else await chr.writeValue(pkt);
  }

  function waitFor(pred, ms = 4000) {
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      waiters.push(w);
      setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); reject(new Error("timeout")); } }, ms);
    });
  }

  function commitSleep() {
    if (sleepSession && sleepEntries.length) C.addSleepSession(db, sleepSession, sleepEntries);
    sleepSession = null; sleepEntries = [];
  }

  function onPacket(b, src) {
    log("in", "← " + hex(b) + (src === "data" ? "  (data)" : ""));
    const m = decode(b);
    for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].pred(m, b)) { waiters[i].resolve(m); waiters.splice(i, 1); }
    switch (m.kind) {
      case "version": $("watchVersion").textContent = "Firmware " + m.text; break;
      case "battery": showBattery(m.pct, m.charging); break;
      case "stepsRecord": case "stepsLive": C.addStepsRecord(db, m); break;
      case "stepsEnd": save(); renderToday(); break;
      case "sleepSession": commitSleep(); sleepSession = m; break;
      case "sleepStages": sleepEntries.push(...m.entries); break;
      case "sleepEnd": commitSleep(); save(); break;
      case "hrHistRecord": C.addHrRecord(db, m); break;
      case "hrAuto": {
        const end = new Date(m.year, m.month - 1, m.day, m.hour, 0);
        db.hr[U.minKey(U.addMin(end, Math.min(5, m.slot) * 10))] = m.bpm; save(); break;
      }
      case "spo2HistRecord": C.addSpo2Record(db, m); break;
      case "hr": if (m.bpm > 0) { showHr(m.bpm); C.addLive(db, "hr", m.bpm); } break;
      case "spo2":
        $("spo2").innerHTML = m.pct + "<small>%</small>";
        $("spo2Meta").textContent = "Measured " + new Date().toLocaleTimeString();
        $("spo2Chip").textContent = "Done";
        $("btnSpo2").disabled = false;
        spo2StartedAt = 0;
        C.addLive(db, "spo2", m.pct); save();
        break;
      case "spo2Fail":
        if (spo2StartedAt && Date.now() - spo2StartedAt > 15000) { // the watch sends a bogus fail right after starting
          $("spo2Meta").textContent = "Couldn't get a reading. Wear it snug, stay still, then try again.";
          $("spo2Chip").textContent = "Retry"; $("btnSpo2").disabled = false; spo2StartedAt = 0;
        }
        break;
      case "findPhone": if (m.on) startFindPhone(); else stopFindPhone(false); break;
    }
  }

  async function syncHistory() {
    const bar = $("syncBar"), txt = $("syncText");
    if (db.meta.demo) {
      db = C.emptyDb(); nightIdx = -1;
      log("sys", "Cleared demo data before syncing real data");
    }
    bar.classList.remove("hidden");
    $("btnSync").disabled = true;
    const step = async (label, pkt, endPred, ms) => {
      txt.textContent = "Syncing " + label;
      try { const p = waitFor(endPred, ms); await send(pkt); await p; }
      catch (e) { log("sys", label + ": " + e.message + " (continuing)"); }
      await sleep(200);
    };
    try {
      await step("steps", Proto.stepsFetch(), (m) => m.kind === "stepsEnd", 8000);
      await step("sleep", Proto.sleepFetch(), (m) => m.kind === "sleepEnd", 10000);
      commitSleep();
      await step("heart rate", Proto.hrHistoryFetch(), (m) => m.kind === "hrHistEnd", 12000);
      await step("blood oxygen", Proto.spo2HistoryFetch(), (m) => m.kind === "spo2HistEnd", 10000);
      db.meta.lastSync = U.shortStamp(new Date());
      save();
      txt.textContent = "Synced";
    } finally {
      setTimeout(() => bar.classList.add("hidden"), 1200);
      $("btnSync").disabled = !(device && device.gatt.connected);
      nightIdx = -1;
      render(currentTab);
    }
  }

  async function connect() {
    try {
      device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: "T70" }], optionalServices: [SVC_CMD, SVC_DATA, SVC_BATT] });
      device.addEventListener("gattserverdisconnected", () => { log("sys", "Disconnected"); setConnected(false); stopFindPhone(false); });
      $("statusText").textContent = "Connecting";
      log("sys", "Connecting to " + (device.name || "watch"));
      const gatt = await device.gatt.connect();
      const cmd = await gatt.getPrimaryService(SVC_CMD);
      chrCmdW = await cmd.getCharacteristic(CHR_CMD_W);
      const cmdN = await cmd.getCharacteristic(CHR_CMD_N);
      await cmdN.startNotifications();
      cmdN.addEventListener("characteristicvaluechanged", (e) => onPacket(new Uint8Array(e.target.value.buffer), "cmd"));
      try {
        const data = await gatt.getPrimaryService(SVC_DATA);
        chrDataW = await data.getCharacteristic(CHR_DATA_W);
        const dataN = await data.getCharacteristic(CHR_DATA_N);
        await dataN.startNotifications();
        dataN.addEventListener("characteristicvaluechanged", (e) => onPacket(new Uint8Array(e.target.value.buffer), "data"));
      } catch (e) { log("sys", "Data channel not available: " + e.message); }
      try {
        const feat = new Uint8Array((await chrCmdW.readValue()).buffer);
        log("sys", "Features: " + hex(feat));
        if (feat.length >= 20 && (feat[19] & 0x01)) $("pwNotice").classList.remove("hidden");
      } catch (e) { log("sys", "Couldn't read feature list: " + e.message); }
      setConnected(true);
      $("watchVersion").textContent = device.name || "T70";
      try {
        const bs = await gatt.getPrimaryService(SVC_BATT);
        const bv = await (await bs.getCharacteristic(CHR_BATT)).readValue();
        showBattery(bv.getUint8(0), false);
      } catch (e) { /* we also ask with A2 */ }
      await send(Proto.setTime(new Date())); await sleep(250);
      await send(Proto.version()); await sleep(250);
      await send(Proto.battery()); await sleep(400);
      await syncHistory();
    } catch (e) {
      log("sys", "Connect failed: " + e.message);
      if (e.name !== "NotFoundError") alert("Couldn't connect: " + e.message + "\n\nMake sure GloryFit is closed and the watch is near you.");
      setConnected(false);
    }
  }

  async function toggleHr() {
    if (!hrOn) {
      setHrUi(true);
      $("hrMeta").textContent = "Warming up, first reading in about 10 seconds";
      await send(Proto.hrMode()); await sleep(1500); await send(Proto.hrStart());
    } else {
      setHrUi(false);
      $("hrMeta").textContent = "Stopped";
      save();
      await send(Proto.hrStop());
    }
  }

  async function measureSpo2() {
    $("btnSpo2").disabled = true;
    $("spo2Chip").textContent = "Measuring";
    $("spo2Meta").textContent = "Measuring. Keep your arm still for about 60 seconds.";
    spo2StartedAt = Date.now();
    await send(Proto.spo2Start());
    setTimeout(() => {
      if (spo2StartedAt) { $("spo2Meta").textContent = "No result came back. Try again."; $("spo2Chip").textContent = "Retry"; $("btnSpo2").disabled = false; spo2StartedAt = 0; }
    }, 120000);
  }

  async function sendMessage(t, type) {
    const pkts = Proto.notification(t, type);
    $("btnSend").disabled = true;
    $("sendMeta").textContent = "Sending";
    try {
      for (let i = 0; i < pkts.length; i++) {
        const last = i === pkts.length - 1;
        const p = waitFor(last ? (m) => m.kind === "notifyDone" : (m) => m.kind === "notifyAck" && m.idx === i, 4000);
        await send(pkts[i]); await p;
      }
      $("sendMeta").textContent = "Delivered to your wrist";
    } catch (e) {
      $("sendMeta").textContent = "The watch didn't confirm (" + e.message + "). It may still have shown it.";
    } finally { $("btnSend").disabled = !device || !device.gatt.connected; }
  }

  // ================================================================ find phone
  let audioCtx = null, beepTimer = null;
  function startFindPhone() {
    $("findOverlay").classList.remove("hidden");
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const beep = () => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = 1320; o.type = "square";
        g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
        o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.4);
      };
      beep(); clearInterval(beepTimer); beepTimer = setInterval(beep, 700);
    } catch (e) { /* sound is optional */ }
  }
  function stopFindPhone(tellWatch) {
    $("findOverlay").classList.add("hidden");
    clearInterval(beepTimer); beepTimer = null;
    if (tellWatch && chrCmdW) send(Proto.findPhoneStop()).catch(() => {});
  }

  // ================================================================ wire up
  ["ringSteps", "ringSleep", "ringHr", "ringBatt", "ringNight"].forEach((id) => setRing(id, 0));
  if (!navigator.bluetooth) { $("noBle").classList.remove("hidden"); $("btnConnect").disabled = true; }
  setConnected(false);
  $("btnConnect").onclick = connect;
  $("btnDisconnect").onclick = () => { if (device && device.gatt.connected) device.gatt.disconnect(); };
  $("btnSync").onclick = () => syncHistory().catch((e) => log("sys", e.message));
  $("btnHr").onclick = () => toggleHr().catch((e) => log("sys", e.message));
  $("btnSpo2").onclick = () => measureSpo2().catch((e) => log("sys", e.message));
  $("btnTime").onclick = () => send(Proto.setTime(new Date())).catch((e) => log("sys", e.message));
  $("btnBattery").onclick = () => send(Proto.battery()).catch((e) => log("sys", e.message));
  $("btnPing").onclick = () => sendMessage("Hey! T70 Studio is connected.", 4);
  $("btnSend").onclick = () => {
    const t = $("msg").value.trim();
    if (!t) { $("sendMeta").textContent = "Type a message first"; return; }
    sendMessage(t, parseInt($("msgType").value, 10));
  };
  $("msg").oninput = () => { $("msgCount").textContent = $("msg").value.length; };
  $("btnFound").onclick = () => stopFindPhone(true);
  showTab(location.hash.slice(1) || "today");
  window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (k >= "1" && k <= "4") showTab(TABS[Number(k) - 1]);
    else if (k === "c" && !(device && device.gatt.connected) && !$("btnConnect").disabled) connect();
    else if (k === "s" && device && device.gatt.connected) syncHistory().catch((err) => log("sys", err.message));
  });
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register("sw.js").catch((e) => log("sys", "Offline mode unavailable: " + e.message));
  }
  let rT = null;
  window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => render(currentTab), 200); });

  // exposed for automated tests only
  window.__t70 = { onPacket, setConnected, showTab, getDb: () => db, render };
})();
