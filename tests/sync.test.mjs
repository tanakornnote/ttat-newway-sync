import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedUrl } from "../src/allowlist.mjs";
import { planWrites } from "../src/plan.mjs";
import { createHandler } from "../src/handler.mjs";
import { runSync } from "../src/run_sync.mjs";
import { nameHash } from "../src/names.mjs";
import { parseScheduleRows, isFinished } from "../src/parse.mjs";
import { orientMatches } from "../src/orient.mjs";

// Firebase จำลองในหน่วยความจำ
function fakeFb(init = {}) {
  const data = structuredClone(init);
  const walk = (path, create) => {
    const parts = path.split("/").filter(Boolean);
    let o = data;
    for (const p of parts.slice(0, -1)) { if (typeof o[p] !== "object" || o[p] === null) { if (!create) return [undefined, null]; o[p] = {}; } o = o[p]; }
    return [o, parts.at(-1)];
  };
  return {
    data,
    async get(path) { const [o, k] = walk(path, false); return o === undefined ? null : (o[k] ?? null); },
    async put(path, v) { const [o, k] = walk(path, true); o[k] = structuredClone(v); },
    async patch(path, v) { const [o, k] = walk(path, true); o[k] = { ...(o[k] || {}), ...structuredClone(v) }; },
    async remove(path) { const [o, k] = walk(path, false); if (o) delete o[k]; },
  };
}
const URL_OK = "https://ttatregister.github.io/result/KING-CUP-2026.html";

test("URL allowlist: https ttatregister.github.io only", () => {
  assert.ok(isAllowedUrl(URL_OK));
  for (const bad of ["http://ttatregister.github.io/x", "https://evil.com/x", "https://ttatregister.github.io.evil.com/x", "https://user:pw@ttatregister.github.io/x", "javascript:alert(1)", "", null])
    assert.ok(!isAllowedUrl(bad), String(bad));
});

test("planWrites: writes only empty matches; differing results are conflicts, never overwritten", () => {
  const valid = new Set(["A-1", "A-2", "A-3", "A-4"]);
  const r = planWrites(
    [{ key: "A-1", score: "3-0" }, { key: "A-2", score: "3-1" }, { key: "A-3", score: "0-3" }, { key: "Z-9", score: "3-0" }, { key: "A-4", score: "5-0" }],
    { "A-2": "3-1", "A-3": "3-0" }, valid);
  assert.deepEqual(r.writes, { "A-1": "3-0" });
  assert.deepEqual(r.same, ["A-2"]);
  assert.deepEqual(r.conflicts, [{ key: "A-3", system: "3-0", file: "0-3" }]);
  assert.deepEqual(r.unknown, ["Z-9"]);
  assert.equal(r.invalid.length, 1);
});

function mk({ config = { url: URL_OK }, runSyncImpl, mode = "dry-run" } = {}) {
  let t = 1_000_000;
  const fb = fakeFb({ sync: config ? { config } : {} });
  const calls = [];
  const h = createHandler({
    fb, mode, now: () => t,
    runSync: runSyncImpl || (async (a) => { calls.push(a); return { at: t, mode: a.mode, parsed: 5, wouldWrite: 2, written: 0, same: 1, conflicts: [], sheets: [{ name: "B13" }] }; }),
  });
  return { fb, h, calls };
}

test("button request: saves an allowed URL, syncs it, and answers with the same request id", async () => {
  const s = mk({ config: { url: "https://ttatregister.github.io/result/Old.html" } });
  const r = await s.h.runRequested({ id: "req-1", url: URL_OK });
  assert.equal(r.ok, true);
  assert.deepEqual(s.calls.map((c) => c.url), [URL_OK]);
  assert.equal((await s.fb.get("sync/config")).url, URL_OK);
  const rep = await s.fb.get("sync/reply");
  assert.equal(rep.id, "req-1"); assert.equal(rep.ok, true); assert.match(rep.message, /พบ 1 แผ่นงาน/);
  const st = await s.fb.get("sync/status");
  assert.equal(st.state, "idle"); assert.equal(st.trigger, "button"); assert.equal(st.last_ok, true);
});

test("status carries the current mode on every run (the web badge reads it), including after a switch from dry-run to write", async () => {
  const dry = mk({ mode: "dry-run" });
  await dry.h.runRequested({ id: "1", url: URL_OK });
  assert.equal((await dry.fb.get("sync/status")).mode, "dry-run");
  const w = mk({ mode: "write" });
  await w.fb.patch("sync/status", { mode: "dry-run" });   // stale value left by an older run
  await w.h.runRequested({ id: "2", url: URL_OK });
  assert.equal((await w.fb.get("sync/status")).mode, "write");
  const bad = mk({ mode: "write", runSyncImpl: async () => { throw new Error("boom"); } });
  await bad.h.runRequested({ id: "3", url: URL_OK });
  const st = await bad.fb.get("sync/status");
  assert.equal(st.state, "error"); assert.equal(st.mode, "write");
});

test("button request without a URL uses the saved one; with none saved it says so", async () => {
  const s = mk();
  assert.equal((await s.h.runRequested({ id: "a" })).ok, true);
  assert.deepEqual(s.calls.map((c) => c.url), [URL_OK]);
  const none = mk({ config: null });
  const r = await none.h.runRequested({ id: "b" });
  assert.equal(r.ok, false); assert.match(r.message, /ยังไม่ได้ตั้ง URL/);
  assert.equal((await none.fb.get("sync/reply")).id, "b");
  assert.equal(none.calls.length, 0);
});

test("a disallowed URL is refused, never fetched and never saved", async () => {
  for (const bad of ["https://evil.example/x", "http://ttatregister.github.io/x", "https://user:pw@ttatregister.github.io/x"]) {
    const s = mk();
    const r = await s.h.runRequested({ id: "x", url: bad });
    assert.equal(r.ok, false);
    assert.equal(s.calls.length, 0);
    assert.equal((await s.fb.get("sync/config")).url, URL_OK);
    assert.equal((await s.fb.get("sync/reply")).ok, false);
  }
  assert.equal((await mk().h.doSync("manual", "https://evil.example/x")).ok, false);
});

test("manual run with a URL never touches sync/config and writes no reply", async () => {
  const s = mk();
  const OV = "https://ttatregister.github.io/result/Ambassador-Cup-2026.html";
  assert.equal((await s.h.doSync("manual", OV)).ok, true);
  assert.deepEqual(s.calls.map((c) => c.url), [OV]);
  assert.equal((await s.fb.get("sync/config")).url, URL_OK);
  assert.equal(await s.fb.get("sync/reply"), null);
  assert.equal((await s.fb.get("sync/status")).trigger, "manual");
});

test("a failing download is reported to the page and recorded in status (no crash)", async () => {
  const s = mk({ runSyncImpl: async () => { throw new Error("ไม่พบลิงก์ดาวน์โหลด Excel"); } });
  const r = await s.h.runRequested({ id: "f" });
  assert.equal(r.ok, false);
  assert.equal((await s.fb.get("sync/reply")).ok, false);
  const st = await s.fb.get("sync/status");
  assert.equal(st.state, "error"); assert.match(st.last_error, /ไม่พบลิงก์/);
});

test("runSync: dry-run never writes scores; write mode writes only empty matches", async () => {
  const wb = { SheetNames: ["B13"], Sheets: { B13: { "!ref": "A1:C3" } } };
  const base = { url: URL_OK, index: new Map([["B17-G1-M1", {}]]), download: async () => ({ buffer: Buffer.from("PK"), name: "x.xlsx" }), readWorkbook: () => wb };
  const fb = fakeFb({ scores: {} });
  const s = await runSync({ ...base, fb, mode: "dry-run" });
  assert.equal(s.sheets[0].name, "B13");
  assert.equal(s.written, 0);
  assert.deepEqual(await fb.get("scores"), {});
  assert.ok(await fb.get(`sync/log/${s.at}`));
  // write mode: เขียนเฉพาะนัดที่ว่าง, ไม่แตะผลที่ขัดกัน
  const parse = () => ({ matches: [{ key: "B17-G1-M1", score: "3-1" }, { key: "B17-G1-M2", score: "0-3" }], report: { sheets: [{ name: "B17", range: "A1:B2" }] } });
  const fb2 = fakeFb({ scores: { "B17-G1-M2": "3-0" } });
  const s2 = await runSync({ ...base, index: new Map([["B17-G1-M1", {}], ["B17-G1-M2", {}]]), fb: fb2, mode: "write", parse });
  assert.equal(s2.written, 1);
  assert.equal((await fb2.get("scores"))["B17-G1-M1"], "3-1");
  assert.equal((await fb2.get("scores"))["B17-G1-M2"], "3-0");
  assert.equal(s2.conflicts.length, 1);
  const fb3 = fakeFb({ scores: {} });
  const s3 = await runSync({ ...base, index: new Map([["B17-G1-M1", {}]]), fb: fb3, mode: "dry-run", parse });
  assert.equal(s3.wouldWrite, 1);
  assert.equal(s3.written, 0);
  assert.deepEqual(await fb3.get("scores"), {});
});

// ---------- ตัวอ่านแผ่นงาน (รูปแบบเดียวกับไฟล์สมาคม) ----------
const HEAD = ["Date", "Time", "No.", "Event", "Round", "Group", "Table", "Name Player 1", "Team 1", "Result", "", "", "", "", "Name Player 2", "Team 2"];
const row = (no, ev, grp, p1, p2, a, b, round = "R:1") => [46350, 0.375, no, ev, round, grp, 0, p1, "T1", a, "B1/1", "-", "B1/3", b, p2, "T2"];

test("parse: only finished matches (3 vs 0-2) become results; blank, 0-0 and in-progress rows are skipped", () => {
  const rows = [["Ambassador"], [], HEAD,
    row(1, "B13", 1, "ก", "ข", 3, 0), row(2, "B13", 2, "ค", "ง", 1, 3), row(3, "B13", 3, "จ", "ฉ", "", ""),
    row(4, "B13", 4, "ช", "ซ", 0, 0), row(5, "B13", 5, "ฌ", "ญ", 2, 1), row(6, "B13", 6, "ฎ", "ฏ", 3, 3),
    row(7, "G13", 1, "ฐ", "ฑ", 3, 2, "R:3")];
  const r = parseScheduleRows(rows);
  assert.deepEqual(r.map((m) => [m.key, m.score]), [["B13-G1-M1", "3-0"], ["B13-G2-M2", "1-3"], ["G13-G1-M7", "3-2"]]);
  assert.ok(isFinished(3, 2) && isFinished(0, 3) && !isFinished(3, 3) && !isFinished(2, 2) && !isFinished(4, 0));
});

test("parse: rows above the header, non-schedule rows and knockout-style rounds are ignored", () => {
  const rows = [row(9, "B13", 1, "ก", "ข", 3, 0), HEAD, ["", "", "", "", "", "", "", "note"], row(10, "B13", 2, "ค", "ง", 3, 1, "F")];
  assert.deepEqual(parseScheduleRows(rows), []);
});

test("names: hash folds spaces, zero-width chars, ำ/า and decomposed ํ+า (U+0E4D+U+0E32)", () => {
  assert.equal(nameHash("ปิ ญชาน์"), nameHash("ปิญชาน์"));
  assert.equal(nameHash("กำลัง"), nameHash("กาลัง"));
  assert.equal(nameHash("หลำวิไล"), nameHash("หล\u0e4d\u0e32วิไล"));
  assert.equal(nameHash("A\u200bB"), nameHash("ab"));
  assert.notEqual(nameHash("ก"), nameHash("ข"));
});

test("orient: same order keeps the score, swapped order flips it, unknown names are skipped with oriented hint", () => {
  const index = new Map([["K1", { h1: nameHash("ก"), h2: nameHash("ข") }]]);
  const r1 = orientMatches([{ key: "K1", score: "3-1", p1: "ก", p2: "ข" }], index);
  assert.deepEqual(r1.matches, [{ key: "K1", score: "3-1" }]);
  const r2 = orientMatches([{ key: "K1", score: "3-1", p1: " ข", p2: "ก " }], index);
  assert.deepEqual(r2.matches, [{ key: "K1", score: "1-3" }]);
  const r3 = orientMatches([{ key: "K1", score: "3-1", p1: "ก", p2: "ค" }], index);
  assert.deepEqual(r3.matches, []);
  assert.deepEqual(r3.nameMismatch, ["K1"]);
  assert.deepEqual(r3.nameMismatches, [{ key: "K1", file: "3-1" }]);
  const r4 = orientMatches([{ key: "K1", score: "3-1", p1: "ค", p2: "ก" }], index);
  assert.deepEqual(r4.nameMismatches, [{ key: "K1", file: "1-3" }]);
  assert.deepEqual(orientMatches([{ key: "K1", score: "3-1" }], index).matches, [{ key: "K1", score: "3-1" }]);
});

test("parse: walkovers (3 vs w/o or wo) normalize to 3-0 / 0-3, double w/o is skipped", () => {
  const mk = (no, a, b) => ["21/12/69", "9:00", no, "B17", "R:1", 6, 1, "ก", "T1", a, "", "-", "", b, "ข", "T2"];
  const rows = [
    ["Date", "Time", "No.", "Event", "Round", "Group"],
    mk(1, 3, "w/o"),
    mk(2, 3, "wo"),
    mk(3, "W/O", 3),
    mk(4, "w/o", "w/o"),
    mk(5, 0, 1),
  ];
  const ms = parseScheduleRows(rows);
  assert.deepEqual(ms.map((m) => [m.key, m.score]), [
    ["B17-G6-M1", "3-0"],
    ["B17-G6-M2", "3-0"],
    ["B17-G6-M3", "0-3"],
  ]);
});

test("parseWorkbook + orientIncomplete: flags double w/o, partial scores, and past-day 0-0 only (never future 0-0)", async () => {
  const { parseWorkbook } = await import("../src/parse.mjs");
  const { orientIncomplete } = await import("../src/orient.mjs");
  const PAST = 46378;   // 22 Dec 2026
  const FUT = 46382;    // 26 Dec 2026
  const NOW = Date.parse("2026-12-24T08:00:00+07:00");
  const mk = (day, no, a, b, p1 = "ก", p2 = "ข") => [day, "9:00", no, "B15", "R:2", 17, 1, p1, "T1", a, "", "-", "", b, p2, "T2"];
  const rows = [
    ["Date", "Time", "No.", "Event", "Round", "Group"],
    mk(PAST, 77, "w/o", "w/o"),
    mk(PAST, 129, 2, 1, "ข", "ก"),     // swapped order relative to app index -> flips to 1-2
    mk(PAST, 92, 0, 0),                // past-day 0-0 -> flagged
    mk(FUT, 200, 0, 0),                // future 0-0 -> NOT flagged
  ];
  const wb = { SheetNames: ["B15"], Sheets: { B15: rows } };
  const parsed = parseWorkbook(wb, (s) => s, { nowMs: NOW });
  assert.equal(parsed.matches.length, 0);
  const idx = new Map([
    ["B15-G17-M77", { h1: nameHash("ก"), h2: nameHash("ข") }],
    ["B15-G17-M129", { h1: nameHash("ก"), h2: nameHash("ข") }],
    ["B15-G17-M92", { h1: nameHash("ก"), h2: nameHash("ข") }],
    ["B15-G17-M200", { h1: nameHash("ก"), h2: nameHash("ข") }],
  ]);
  const inc = orientIncomplete(parsed.incomplete, idx);
  assert.deepEqual(inc, [
    { key: "B15-G17-M77", file: "w/o-w/o" },
    { key: "B15-G17-M129", file: "1-2" },
    { key: "B15-G17-M92", file: "0-0" },
  ]);
  assert.ok(!/ก|ข/.test(JSON.stringify(inc)), "no names in incomplete log");
});


// ชื่อสมมติ: สะกดต่างกันตัวเดียว (ณ/ฌ) กับอีกฝั่งตรง = คนเดิม ; ต่างมากกว่านั้น = ไม่ใช่
test("orient: a one-character spelling slip is accepted when the other name matches exactly", () => {
  const index = new Map([["K1", { h1: nameHash("ณภาพัฒน์ ตัวอย่างมาก"), h2: nameHash("มานะชัย สมมติสกุล") }]]);
  const run = (p1, p2, score = "3-1") => orientMatches([{ key: "K1", score, p1, p2 }], index);
  const substituted = run("ฌภาพัฒน์ ตัวอย่างมาก", "มานะชัย สมมติสกุล", "2-3");
  assert.deepEqual(substituted.matches, [{ key: "K1", score: "2-3" }]);
  assert.deepEqual(substituted.typos, ["K1"]);
  assert.deepEqual(substituted.nameMismatch, []);
  assert.deepEqual(run("มานะชัย สมมติสกุล", "ฌภาพัฒน์ ตัวอย่างมาก").matches, [{ key: "K1", score: "1-3" }], "swapped order in the file");
  assert.deepEqual(run("ณภาพัฒน์ ตัวอย่างมา", "มานะชัย สมมติสกุล").typos, ["K1"], "one character missing");
  assert.deepEqual(run("ณภาพัฒน์ ตัวอย่างมากก", "มานะชัย สมมติสกุล").typos, ["K1"], "one character extra");
  for (const [p1, p2, why] of [
    ["ฌภาพัฒน์ ตัวอย่างนาก", "มานะชัย สมมติสกุล", "two characters differ"],
    ["ทดสอบชื่อ คนละคนเลย", "มานะชัย สมมติสกุล", "a different player"],
    ["ฌภาพัฒน์ ตัวอย่างมาก", "มานะชั สมมติสกุล", "neither name is exact"],
  ]) {
    const r = run(p1, p2);
    assert.deepEqual(r.matches, [], why);
    assert.deepEqual(r.nameMismatch, ["K1"], why);
    assert.deepEqual(r.typos, [], why);
  }
});

test("status summary counts matches, not rows: a doubles match written for both pairs is one", async () => {
  const fb = fakeFb({ sync: { config: { url: URL_OK } } });
  const bracket = { parsed: 4, wouldWrite: 5, written: 5, writtenMatches: 3, writtenDbl: 4, same: 0, conflicts: [], incomplete: [] };
  const summary = { at: 1, mode: "write", parsed: 2, wouldWrite: 2, written: 2, same: 0, conflicts: [], sheets: [], bracket, bracketError: "" };
  await createHandler({ fb, runSync: async () => summary, mode: "write" }).runRequested({ id: "r1" });
  assert.equal(fb.data.sync.status.summary.ko.written, 3);
  assert.match(fb.data.sync.reply.message, /เขียน 3 นัด/);
});
