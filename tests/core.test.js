// Run with: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/core.js");

const hex = (u) => Array.from(u, (x) => x.toString(16).padStart(2, "0")).join(" ");
const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => (m[k] = v) }; };

test("set time packet matches the documented capture", () => {
  assert.equal(hex(C.Proto.setTime(new Date(2026, 8, 4, 18, 50, 56))), "a3 07 ea 09 04 12 32 38");
});

test("notification is chunked into 16-byte UTF-16BE pieces", () => {
  const p = C.Proto.notification("x".repeat(20), 3).map(hex);
  assert.equal(p.length, 4);
  assert.ok(p[0].startsWith("c5 00 03 28 00 78"));
  assert.ok(p[1].startsWith("c5 01 00 78"));
  assert.equal(p[3], "c5 fd");
  assert.throws(() => C.Proto.notification("hi", 0));
});

test("decodes live readings and acks", () => {
  assert.deepEqual(C.decode(Uint8Array.of(0xA2, 78)), { kind: "battery", pct: 78, charging: false });
  assert.deepEqual(C.decode(Uint8Array.of(0xE5, 0x11, 0, 94)), { kind: "hr", bpm: 94 });
  assert.equal(C.decode(Uint8Array.of(0x34, 0, 0xFF, 0xFF)).kind, "spo2Fail");
  assert.equal(C.decode(Uint8Array.of(0x34, 0, 0, 0x61)).pct, 97);
});

test("sleep session + stages land on the right nights", () => {
  const db = C.emptyDb();
  const s = C.decode(Uint8Array.of(0x31, 0x01, 0x07, 0xEA, 0x09, 0x05, 3));
  assert.equal(s.kind, "sleepSession");
  // 23:40 light 50min, 00:30 deep 40min, 01:10 awake 5min, 01:15 REM 20min
  const st = C.decode(Uint8Array.of(0x32, 23, 40, 2, 1, 0, 50, 0, 30, 1, 1, 0, 40, 1, 10, 3, 1, 0, 5, 1, 15, 4, 1, 0, 20));
  assert.equal(st.entries.length, 4);
  C.addSleepSession(db, s, st.entries);
  const segs = db.sleep["2026-09-05"];
  assert.equal(segs[0].start, "2026-09-04T23:40"); // after noon -> evening before
  assert.equal(segs[1].start, "2026-09-05T00:30");
  const n = C.analyzeNight("2026-09-05", segs);
  assert.equal(n.asleep, 110);
  assert.equal(n.awake, 5);
  assert.equal(n.rem, 20);
  assert.equal(C.util.fmtClock(n.bedtimeMin), "11:40 PM");
});

test("HR history record: hour byte is the end of a 2-hour window", () => {
  const db = C.emptyDb();
  const vals = [60, 61, 0xFF, 63, 0, 65, 66, 67, 68, 69, 70, 71];
  const r = C.decode(Uint8Array.of(0xF7, 0x07, 0xEA, 9, 4, 20, ...vals));
  assert.equal(r.kind, "hrHistRecord");
  C.addHrRecord(db, r);
  assert.equal(db.hr["2026-09-04T18:00"], 60);
  assert.equal(db.hr["2026-09-04T19:50"], 71);
  assert.equal(db.hr["2026-09-04T18:20"], undefined); // 0xFF = no sample
  assert.equal(Object.keys(db.hr).length, 10);
  assert.equal(C.decode(Uint8Array.of(0xF7, 0xFD, 3)).kind, "hrHistEnd");
});

test("SpO2 history record", () => {
  const db = C.emptyDb();
  const r = C.decode(Uint8Array.of(0x34, 0xFA, 0x07, 0xEA, 9, 4, 2, 0, 97, 96, 0xFF, 95, 0, 0, 0, 0, 0, 0, 0, 98));
  assert.equal(r.kind, "spo2HistRecord");
  C.addSpo2Record(db, r);
  assert.equal(db.spo2["2026-09-04T00:00"], 97);
  assert.equal(db.spo2["2026-09-04T01:50"], 98);
  assert.equal(C.decode(Uint8Array.of(0x34, 0xFA, 0xFD, 2)).kind, "spo2HistEnd");
});

test("history survives save/load and grows", () => {
  const store = mem();
  const db = C.emptyDb();
  C.addStepsRecord(db, { year: 2026, month: 12, day: 1, hour: 9, steps: 500 });
  C.saveDb(store, db);
  const db2 = C.loadDb(store);
  C.addStepsRecord(db2, { year: 2026, month: 12, day: 14, hour: 9, steps: 700 });
  assert.equal(Object.keys(db2.steps).length, 2);
});

test("trends + insights on demo data show improvement", () => {
  const today = new Date(2026, 11, 14, 10, 0);
  const db = C.demoDb(45, today);
  const t = C.trends(db, today);
  assert.ok(t.nights.length >= 40);
  assert.ok(t.sleep.cur > 300 && t.sleep.cur < 600);
  assert.ok(t.nights.every((n) => n.score >= 0 && n.score <= 100));
  assert.ok(t.health.rhr > 45 && t.health.rhr < 75);
  assert.ok(t.insights.length >= 2);
});

test("health export skips already-exported and incomplete data", () => {
  const now = new Date(2026, 11, 14, 10, 30);
  const db = C.emptyDb();
  C.addStepsRecord(db, { year: 2026, month: 12, day: 14, hour: 9, steps: 800 });
  C.addStepsRecord(db, { year: 2026, month: 12, day: 14, hour: 10, steps: 300 }); // hour not over yet
  db.hr["2026-12-14T09:00"] = 70;
  const a = C.healthExport(db, { now });
  assert.equal(a.json.steps.length, 1);
  assert.equal(a.json.steps[0].start, "2026-12-14 09:00");
  assert.equal(a.json.heartRate.length, 1);
  C.commitExport(db, a.marks);
  const b = C.healthExport(db, { now });
  assert.equal(b.json.steps.length, 0);
  assert.equal(b.json.heartRate.length, 0);
  assert.equal(C.healthExport(db, { now, all: true }).json.steps.length, 1);
});

test("mergeDb keeps everything from both sides", () => {
  const a = C.emptyDb(), b = C.emptyDb();
  a.steps["2026-12-01T09"] = 100; b.steps["2026-12-02T09"] = 200;
  a.hr["2026-12-01T09:00"] = 60; b.hr["2026-12-01T09:00"] = 61;
  a.meta.exported = { steps: "2026-12-01T09" }; b.meta.exported = { steps: "2026-11-30T09", hr: "2026-12-01T08:00" };
  a.live.hr = [{ t: "2026-12-01T10:00", v: 70 }]; b.live.hr = [{ t: "2026-12-01T10:00", v: 70 }, { t: "2026-12-01T11:00", v: 72 }];
  const m = C.mergeDb(a, b);
  assert.equal(Object.keys(m.steps).length, 2);
  assert.equal(m.hr["2026-12-01T09:00"], 61);
  assert.equal(m.meta.exported.steps, "2026-12-01T09");
  assert.equal(m.meta.exported.hr, "2026-12-01T08:00");
  assert.equal(m.live.hr.length, 2);
});
