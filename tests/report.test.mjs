// รายงานนัดที่ sync ไม่ได้นำเข้า + สายที่ผู้จัดเปลี่ยน (ชื่อในเทสเป็นชื่อสมมติ)
import test from "node:test";
import assert from "node:assert/strict";
import { buildSkipReport } from "../src/report.mjs";
import { parseScheduleDraw } from "../src/parse.mjs";
import { buildDblIndex } from "../src/bracket_sync.mjs";
import { pairHash, foldHash } from "../src/bracket.mjs";
import { nameHash } from "../src/names.mjs";

const A = "ผู้เล่นเอ ทดสอบหนึ่ง", B = "ผู้เล่นบี ทดสอบสอง", C = "ผู้เล่นซี ทดสอบสาม", D = "ผู้เล่นดี ทดสอบสี่";
const idx = new Map([["B9-G1-M1", { h1: nameHash(A), h2: nameHash(B) }]]);
const dblIndex = buildDblIndex([
  { key: "DBL-XD-S1-43", event: "XD", no: 43, day: 26, h: pairHash([A, B]) },
  { key: "DBL-XD-S2-43", event: "XD", no: 43, day: 26, h: pairHash([C, D]) },
]);
const block = (o) => ({ event: "XD", no: 43, day: 26, upper: `${A} : ${B}`, lower: `${C} : ${D}`, a: "", b: "", ...o });
const run = (o) => buildSkipReport({ index: idx, dblIndex, today: 28, ...o }).items;

test("group draw change is reported before the match is played, with name hashes only", () => {
  const items = run({ draw: [{ key: "B9-G1-M1", p1: A, p2: C }] });
  assert.deepEqual(items, [{ reason: "group-draw", key: "B9-G1-M1", h: [foldHash(A), foldHash(C)] }]);
  assert.ok(!JSON.stringify(items).includes("ทดสอบ"), "no names in the report");
  assert.deepEqual(run({ draw: [{ key: "B9-G1-M1", p1: B, p2: A }] }), [], "same players, swapped order");
});

test("group: accepted spelling slips and results for unknown matches are listed", () => {
  assert.deepEqual(run({ typos: ["B9-G1-M1"] }), [{ reason: "group-typo", key: "B9-G1-M1" }]);
  assert.deepEqual(run({ unknownGroup: [{ key: "B9-G9-M99", score: "3-0" }] }), [{ reason: "group-unknown", key: "B9-G9-M99", file: "3-0" }]);
});

test("doubles first stage: changed pair, unfinished score, missing score after the day, and unknown match", () => {
  const changed = run({ dblDraw: [block({ upper: `${A} : ${D}` })] });
  assert.deepEqual(changed, [{ reason: "dbl-draw", event: "XD", no: 43, day: 26, h: [[foldHash(A), foldHash(D)], [foldHash(C), foldHash(D)]] }]);
  assert.deepEqual(run({ dblDraw: [block({ a: 0, b: 1 })] }), [{ reason: "dbl-unfinished", event: "XD", no: 43, day: 26, file: "0-1" }]);
  assert.deepEqual(run({ dblDraw: [block({})] }), [{ reason: "dbl-noscore", event: "XD", no: 43, day: 26 }]);
  assert.deepEqual(run({ today: 26, dblDraw: [block({})] }), [], "match day not over yet");
  assert.deepEqual(run({ dblDraw: [block({ a: 3, b: 1 })] }), [], "a normal result is not a skip");
  assert.deepEqual(run({ dblDraw: [block({ no: 99, a: 3, b: 1 })] }), [{ reason: "dbl-unknown", event: "XD", no: 99, day: 26, file: "3-1" }]);
  assert.deepEqual(run({ dblDraw: [block({ upper: "BYE" })] }), [], "bye rows are not matches");
  assert.deepEqual(run({ dblDraw: [block({ upper: "", a: 0, b: 1 })] }), [{ reason: "dbl-unfinished", event: "XD", no: 43, day: 26, file: "0-1" }], "a score with one pair left blank");
  assert.deepEqual(run({ dblDraw: [block({ upper: "" })] }), [], "waiting for the earlier match");
});

test("knockout: changed pair, unknown name, result for a match the app lacks; a plain future slot is silent", () => {
  const items = run({
    koDraw: ["B9-28-1"], koUnrecognized: ["B9-28-2"],
    koUnknown: [{ key: "MS-28-1", score: null }, { key: "MS-28-2", score: "3-2" }],
    skippedSheets: ["B9 F"],
  });
  assert.deepEqual(items, [
    { reason: "ko-draw", key: "B9-28-1" },
    { reason: "ko-unrecognized", key: "B9-28-2" },
    { reason: "ko-unknown", key: "MS-28-2", file: "3-2" },
    { reason: "sheet", key: "B9 F" },
  ]);
});

test("counts: draw changes are totalled for the alert, long lists are capped with a total", () => {
  const r = buildSkipReport({ index: idx, dblIndex, today: 28, koDraw: Array.from({ length: 400 }, (_, i) => `B9-28-${i}`), skippedSheets: ["B9 F"] });
  assert.equal(r.items.length, 300);
  assert.equal(r.total, 401);
  assert.equal(r.draw, 400);
});

test("parseScheduleDraw reads every named row, played or not", () => {
  const head = []; head[0] = "Date"; head[2] = "No.";
  const row = (no, p1, p2) => { const r = []; r[2] = no; r[3] = "B9"; r[4] = "R:1"; r[5] = 1; r[7] = p1; r[14] = p2; return r; };
  assert.deepEqual(parseScheduleDraw([head, row(1, A, B), row(2, "", B)]), [{ key: "B9-G1-M1", p1: A, p2: B }]);
});
