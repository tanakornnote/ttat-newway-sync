import test from "node:test";
import assert from "node:assert/strict";
import { readBlocks, layoutBrackets, finishedMatches, bracketMatches, pairHash, foldHash, cleanName, excelDay } from "../src/bracket.mjs";
import { parseBrackets, planKo, orientDbl, buildDblIndex, syncBrackets } from "../src/bracket_sync.mjs";
import { runSync } from "../src/run_sync.mjs";

// ---- สร้างแผ่นสายจำลอง (ชื่อสมมติ ไม่ใช่ชื่อจริง) ----
const DAY = 46378;    // 22 ธ.ค. 2569
const width = 30;
const row = () => Array(width).fill("");
const header = () => { const r = row(); r[0] = "Match"; r[6] = "Pla1/Pla2"; return r; };
// players: ชื่อรอบแรก (ยาว = จำนวนผู้เล่น); results: { [เลขนัดของแผ่น]: [a, b] }; nos: เลขคู่ของแต่ละนัด
// fillLater=true: เติมลำดับ/ชื่อรอบถัดไปเหมือนสูตรของผู้เล่น (ไฟล์ผู้จัดเติมให้เมื่อรู้คู่)
function bracketRows({ players, results = {}, startId = 100, noBase = 200, fillLater = false, day = DAY }) {
  const rows = [row(), row(), header()];
  const n1 = players.length / 2;
  const sizes = []; for (let s = n1; s >= 1; s = s >> 1) sizes.push(s);
  let id = startId, no = noBase;
  let prev = players.map((n, i) => ({ f: i + 1, n }));
  sizes.forEach((size, ri) => {
    const winners = [];
    for (let j = 0; j < size; j++) {
      const up = ri === 0 ? prev[2 * j] : prev[2 * j], lo = prev[2 * j + 1];
      const r1 = row(), r2 = row();
      r1[0] = id; r1[1] = day; r1[2] = (ri === 0 && (/^BYE$/i.test(up.n) || /^BYE$/i.test(lo.n))) ? "" : no++;
      if (ri === 0 || fillLater) { r1[5] = up.f; r2[5] = lo.f; r1[6] = up.n; r2[6] = lo.n; }
      const res = results[id];
      if (res) { r1[22] = res[0]; r1[23] = res[1]; }
      rows.push(r1, r2);
      const isBye = (x) => /^BYE$/i.test(x.n);
      let w;
      if (isBye(up)) w = lo; else if (isBye(lo)) w = up; else if (res && Math.max(...res) === 3) w = res[0] > res[1] ? up : lo; else w = { f: "", n: "" };
      winners.push(w);
      id++;
    }
    prev = winners;
  });
  return rows;
}
const P8 = ["สมชาย ก", "สมหมาย ข", "BYE", "สมศักดิ์ ค", "สมปอง ง", "สมคิด จ", "สมพร ฉ", "สมหวัง ช"];   // 8 คน → 4/2/1

test("excelDay: serial → day of month (22 Dec 2026)", () => { assert.equal(excelDay(46378), 22); assert.equal(excelDay("x"), null); assert.equal(excelDay(5), null); });

test("readBlocks + layout: 8-player bracket is 4/2/1; blank later rounds (template) and filled later rounds give the same layout", () => {
  for (const fillLater of [false, true]) {
    const lay = layoutBrackets(readBlocks(bracketRows({ players: P8, fillLater })));
    assert.deepEqual(lay.panels.map((p) => p.map((r) => r.length)), [[4, 2, 1]], `fillLater=${fillLater}`);
    assert.equal(lay.final, null);
  }
});

test("finishedMatches: winners advance (bye included), orientation is upper/lower of the sheet, unfinished/partial matches are ignored", () => {
  // 100: สมชาย v สมหมาย 3-1 ; 101: BYE v สมศักดิ์ (บาย) ; 102: สมปอง v สมคิด 1-3 ; 103: สมพร v สมหวัง 3-2
  // รอบสอง 104: สมชาย v สมศักดิ์ 3-0 ; 105: สมคิด v สมพร 2-1 (ยังไม่จบ: ต้องถึง 3) ; ชิง 106 ยังไม่เล่น
  const rows = bracketRows({ players: P8, results: { 100: [3, 1], 102: [1, 3], 103: [3, 2], 104: [3, 0], 105: [2, 1] }, noBase: 300 });
  const r = finishedMatches(readBlocks(rows));
  assert.equal(r.ok, true);
  const by = (u, l) => r.matches.find((m) => m.upper === u && m.lower === l);
  assert.equal(by("สมชาย ก", "สมหมาย ข").score, "3-1");
  assert.equal(by("สมปอง ง", "สมคิด จ").score, "1-3");
  assert.equal(by("สมพร ฉ", "สมหวัง ช").score, "3-2");
  assert.equal(by("สมชาย ก", "สมศักดิ์ ค").score, "3-0", "round 2 participants come from earlier winners");
  assert.equal(r.matches.length, 4, "bye, 2-1 partial and unplayed final are not reported");
  assert.equal(r.matches.some((m) => m.isFinal), false);
});

test("finishedMatches: the final is flagged isFinal; own-row names that disagree with the propagated winners are skipped, not trusted", () => {
  const res = { 100: [3, 0], 102: [3, 0], 103: [3, 0], 104: [3, 1], 105: [3, 0], 106: [3, 2] };
  const rows = bracketRows({ players: P8, results: res, fillLater: true, noBase: 300 });
  let r = finishedMatches(readBlocks(rows));
  assert.equal(r.matches.length, 6);
  const fin = r.matches.filter((m) => m.isFinal);
  assert.equal(fin.length, 1); assert.equal(fin[0].score, "3-2"); assert.equal(fin[0].upper, "สมชาย ก");
  // ทำให้ชื่อในแถวนัดชิงไม่ตรงกับผู้ชนะที่ไล่มา → ข้ามนัดนั้นและนับ
  const bad = rows.map((x) => x.slice());
  const finalRowIdx = bad.findIndex((x) => x[0] === 106);
  bad[finalRowIdx][6] = "คนอื่น ที่ไม่ใช่";
  r = finishedMatches(readBlocks(bad));
  assert.equal(r.matches.some((m) => m.isFinal), false);
  assert.equal(r.conflicts, 1);
});

test("layout: 64-draw sheets come as two halves + a single final row; odd or unexpected layouts return null (sheet skipped, nothing guessed)", () => {
  // สองฝั่ง: สร้างสายย่อยสองสาย (รอบแรก 2 นัด/รอบสอง 1 นัด ต่อฝั่ง) + นัดชิงต่อท้าย
  const half = (startId, startF, names) => {
    const out = [];
    const mk = (id, f1, f2, n1, n2) => { const a = row(), b = row(); a[0] = id; a[1] = DAY; a[2] = 400 + id; a[5] = f1; a[6] = n1; b[5] = f2; b[6] = n2; return [a, b]; };
    out.push(...mk(startId, startF, startF + 1, names[0], names[1]), ...mk(startId + 1, startF + 2, startF + 3, names[2], names[3]));
    const sf = row(), sf2 = row(); sf[0] = startId + 2; sf[1] = DAY; sf[2] = 500 + startId; out.push(sf, sf2);
    return out;
  };
  const f = row(), f2 = row(); f[0] = 120; f[1] = DAY; f[2] = 27;
  const rows = [row(), row(), header(), ...half(100, 1, ["ก1", "ข1", "ค1", "ง1"]), ...half(110, 5, ["ก2", "ข2", "ค2", "ง2"]), f, f2];
  const lay = layoutBrackets(readBlocks(rows));
  assert.deepEqual(lay.panels.map((p) => p.map((r) => r.length)), [[2, 1], [2, 1]]);
  assert.ok(lay.final);
  // เลขนัดในแผ่นของผู้จัดซ้ำกันได้จริง (พบในสาย 64 คน) — จัดรอบตามลำดับแถว จึงยังอ่านได้เหมือนเดิม
  const dup = rows.map((x) => x.slice()); dup[dup.findIndex((x) => x[0] === 110)][0] = 100;
  assert.deepEqual(layoutBrackets(readBlocks(dup)).panels.map((p) => p.map((r) => r.length)), [[2, 1], [2, 1]]);
  // มีแถวเกินที่ไม่ใช่นัดชิงเดียว → null
  const extra = [...rows]; { const a = row(), b = row(); a[0] = 121; extra.push(a, b); }
  assert.equal(layoutBrackets(readBlocks(extra)), null);
  // นับไม่ลงตัว (3 นัดรอบแรกแล้วตามด้วยนัดรอบสองจำนวนไม่ตรง) → null
  const odd = [row(), row(), header()];
  for (let i = 0; i < 3; i++) { const a = row(), b = row(); a[0] = 100 + i; a[5] = 2 * i + 1; b[5] = 2 * i + 2; odd.push(a, b); }
  assert.equal(layoutBrackets(readBlocks(odd)), null);
});

// ---- ซิงก์เข้า Firebase ----
function fakeFb(init = {}) {
  const data = structuredClone(init);
  const getp = (path) => path.split("/").filter(Boolean).reduce((o, k) => (o == null ? o : o[k]), data) ?? null;
  const setp = (path, v) => { const ps = path.split("/").filter(Boolean); let o = data; for (const k of ps.slice(0, -1)) o = o[k] ??= {}; o[ps.at(-1)] = v; };
  return { data, async get(p) { return getp(p); }, async put(p, v) { setp(p, structuredClone(v)); }, async patch(p, v) { for (const [k, x] of Object.entries(v)) setp(`${p}/${k}`, x); }, async remove() {} };
}
const wbOf = (sheets) => ({ SheetNames: Object.keys(sheets), Sheets: Object.fromEntries(Object.keys(sheets).map((k) => [k, { "!ref": "A1:Z9" }])), _rows: sheets });
const toRows = (ws) => ws._rows ?? [];
const withRows = (wb) => ({ ...wb, Sheets: Object.fromEntries(Object.keys(wb._rows).map((k) => [k, { _rows: wb._rows[k] }])) });
const parse = (sheets) => parseBrackets(wbOf(sheets), (ws) => ws._rows);
const mkWb = (sheets) => { const wb = wbOf(sheets); wb.Sheets = Object.fromEntries(Object.keys(sheets).map((k) => [k, { _rows: sheets[k] }])); return wb; };

// ข้อมูลฝั่งแอป (จำลอง): ช่องตาราง + ทะเบียนนักกีฬาของรุ่น B17
const ALL = [...P8, "คนอื่น นอกทะเบียน"].filter((n) => n !== "BYE");
const rosterOf = (names) => ({ B17: new Set(names.map(foldHash)) });
function koSetup(results) {
  const rows = bracketRows({ players: P8, results, noBase: 300 });
  const blocks = readBlocks(rows);
  const noOf = (id) => blocks.find((b) => b.id === id).no;
  const key = (id) => `B17-22-${noOf(id)}`;
  const slots = {};
  for (const b of blocks) if (b.no !== null) slots[`B17-22-${b.no}`] = { date: "22 ธ.ค. 69", time: "16:00", no: b.no };
  return { rows, key, noOf, ko: { slots, finals: ["B17"] }, parsed: parseBrackets(mkWb({ "B17 F": rows }), (ws) => ws._rows) };
}

test("bracketMatches: pairings are reported as soon as both sides are known, before any result; placeholders pass through for the caller to filter", () => {
  const rows = bracketRows({ players: ["ที่ 1 กลุ่ม 1 - 23", "สมหมาย ข", "สมศักดิ์ ค", "สมปอง ง"], noBase: 300 });
  const r = bracketMatches(readBlocks(rows));
  assert.equal(r.matches.length, 2, "two round-one matches known, the final's players are not");
  assert.ok(r.matches.every((m) => m.score === null));
});

test("singles KO: a missing pairing is created from the file (p1=upper, p2=lower + slot date/time/no); result written in the same pass; names are cleaned", async () => {
  const s = koSetup({ 100: [3, 1] });
  const fb = fakeFb({ knockout: {} });
  const roster = rosterOf(ALL);
  const dry = await syncBrackets({ fb, parsed: s.parsed, ko: s.ko, roster, write: false });
  assert.ok(dry.pairsWould >= 3, "round-one matches with real names get a pairing"); assert.equal(dry.written, 0);
  assert.deepEqual(fb.data.knockout, {}, "dry-run writes nothing");
  const w = await syncBrackets({ fb, parsed: s.parsed, ko: s.ko, roster, write: true });
  const e = fb.data.knockout[s.key(100)];
  assert.deepEqual([e.p1, e.p2, e.score, e.date, e.time, e.no], ["สมชาย ก", "สมหมาย ข", "3-1", "22 ธ.ค. 69", "16:00", s.noOf(100)]);
  assert.equal(w.pairsCreated, dry.pairsWould);
  const again = await syncBrackets({ fb, parsed: s.parsed, ko: s.ko, roster, write: true });
  assert.equal(again.written, 0, "second run changes nothing"); assert.equal(again.same, 1);
  assert.equal(cleanName("สม\u200bชาย  ก "), "สมชาย ก");
});

test("singles KO: existing hand-entered pairing — oriented to p1/p2, partial pairing completed, mismatching pairing left alone, existing results never overwritten", async () => {
  const s = koSetup({ 100: [3, 1], 102: [1, 3], 103: [3, 2] });
  const roster = rosterOf(ALL);
  const fb = fakeFb({ knockout: {
    [s.key(100)]: { p1: "สมหมาย ข", p2: "สมชาย ก" },                     // ฝั่งสลับกับไฟล์ → 1-3
    [s.key(102)]: { p1: "สมปอง ง", p2: "สมคิด จ", score: "0-3" },          // ผลเดิมต่างจากไฟล์ → ขัดแย้ง
    [s.key(103)]: { p2: "สมหวัง ช" },                                      // มีฝั่งเดียว: เติมให้ (p1 = สมพร) แล้วลงผล
  } });
  const r = await syncBrackets({ fb, parsed: s.parsed, ko: s.ko, roster, write: true });
  assert.equal(fb.data.knockout[s.key(100)].score, "1-3");
  assert.equal(fb.data.knockout[s.key(102)].score, "0-3"); assert.equal(r.conflicts.length, 1);
  assert.deepEqual([fb.data.knockout[s.key(103)].p1, fb.data.knockout[s.key(103)].p2, fb.data.knockout[s.key(103)].score], ["สมพร ฉ", "สมหวัง ช", "3-2"]);
  assert.equal(r.pairsFilled, 1);
  // คู่ที่ลงไว้ไม่ตรงไฟล์ → ไม่แตะ นับไว้
  const fb2 = fakeFb({ knockout: { [s.key(100)]: { p1: "สมศักดิ์ ค", p2: "สมปอง ง" } } });
  const r2 = await syncBrackets({ fb: fb2, parsed: s.parsed, ko: s.ko, roster, write: true });
  assert.deepEqual(fb2.data.knockout[s.key(100)], { p1: "สมศักดิ์ ค", p2: "สมปอง ง" });
  assert.equal(r2.pairMismatch, 1);
});

test("singles KO: placeholders wait silently; real-looking names missing from the roster are skipped and counted; unknown keys are ignored; tone-mark/space differences still match", () => {
  const ko = { slots: { "B17-22-1": { date: "22 ธ.ค. 69", time: "09:00", no: 1 } }, finals: ["B17"] };
  const roster = rosterOf(["สมชาย ก", "สมหมาย ข"]);
  const mk = (upper, lower, key = "B17-22-1") => ({ key, event: "B17", isFinal: false, upper, lower, score: null });
  const r = planKo([mk("ที่ 1 กลุ่ม 1 - 23", "สมหมาย ข"), mk("RANK1", "สมหมาย ข"), mk("ใคร ไม่รู้จัก", "สมหมาย ข"), mk("สมชาย ก", "สมหมาย ข", "B17-22-999")], ko, roster, {});
  assert.deepEqual([r.counters.waiting, r.counters.unrecognized, r.counters.unknown, Object.keys(r.writes).length], [2, 1, 1, 0]);
  const toned = planKo([mk("สมชาย  ก", "สม\u200bหมาย ข")], ko, rosterOf(["สมชาย ก", "สมหมาย ข"]), {});
  assert.equal(toned.writes["B17-22-1"].p1, "สมชาย ก");
  // วรรณยุกต์ต่างกันแต่ตัวอักษรเดียวกัน = ผู้เล่นคนเดียวกัน
  const e = planKo([mk("สมหมาย ข", "สมชาย ก")], ko, rosterOf(["สมชาย ก", "สมหมาย ข"]), { "B17-22-1": { p1: "สมชาย ก", p2: "สมหมา้ย ข" } });
  assert.equal(e.counters.pairMismatch, 0, "fold ignores tone marks like the app does");
});

test("singles KO: the final uses the {event}-final key and carries no date/time/no", () => {
  const ko = { slots: {}, finals: ["B17"] };
  const r = planKo([{ key: "B17-final", event: "B17", isFinal: true, upper: "สมชาย ก", lower: "สมหมาย ข", score: "3-0" }], ko, rosterOf(["สมชาย ก", "สมหมาย ข"]), {});
  assert.deepEqual(r.writes["B17-final"], { p1: "สมชาย ก", p2: "สมหมาย ข", score: "3-0" });
});

// ---- ประเภทคู่ ----
function dblRows({ results }) {
  const rows = [row(), row(), header()];
  const mk = (id, no, n1, n2, a, b) => { const r = row(), s = row(); r[0] = id; r[1] = DAY; r[2] = no; r[6] = n1; s[6] = n2; if (a !== undefined) { r[22] = a; r[23] = b; } rows.push(r, s); };
  mk(101, 1, "อา อา : บี บี", "ซี ซี : ดี ดี", ...(results[1] || []));
  mk(102, 2, "อี อี : เอฟ เอฟ", "BYE", ...(results[2] || []));
  mk(103, 3, "จี จี : เอช เอช", "ไอ ไอ : เจ เจ", ...(results[3] || []));
  return rows;
}
const DBL = [
  { key: "DBL-BD11-S1-1", event: "BD11", no: 1, day: 22, h: pairHash(["บี บี", "อา อา"]) },     // ลำดับชื่อสลับกับในไฟล์ได้
  { key: "DBL-BD11-S2-1", event: "BD11", no: 1, day: 22, h: pairHash(["ซี ซี", "ดี ดี"]) },
  { key: "DBL-BD11-S5-3", event: "BD11", no: 3, day: 22, h: pairHash(["จี จี", "เอช เอช"]) },
  { key: "DBL-BD11-S6-3", event: "BD11", no: 3, day: 22, h: pairHash(["ไอ ไอ", "เจ เจ"]) },
];

test("doubles: both pairs get their own-view score; bye, unfinished and unknown-pair matches are skipped", async () => {
  const sheet = { BD11: dblRows({ results: { 1: [3, 1], 2: [3, 0], 3: [2, 1] } }) };   // 2 = บาย, 3 = ยังไม่จบ
  const parsed = parseBrackets(mkWb(sheet), (ws) => ws._rows);
  assert.equal(parsed.dbl.length, 1);
  const idx = buildDblIndex(DBL);
  const o = orientDbl(parsed.dbl, idx);
  assert.deepEqual(o.matches, [{ key: "DBL-BD11-S1-1", score: "3-1" }, { key: "DBL-BD11-S2-1", score: "1-3" }]);
  const fb = fakeFb({ knockout: {} });
  const r = await syncBrackets({ fb, parsed, dblIndex: idx, write: true });
  assert.equal(r.written, 2); assert.equal(r.writtenDbl, 2);
  assert.equal(fb.data.knockout["DBL-BD11-S1-1"].score, "3-1"); assert.equal(fb.data.knockout["DBL-BD11-S2-1"].score, "1-3");
  // ชื่อคู่ไม่ตรงกับในระบบ → ข้าม
  const o2 = orientDbl([{ ...parsed.dbl[0], upper: "คนอื่น ใคร : บี บี" }], idx);
  assert.deepEqual([o2.matches.length, o2.pairMismatch], [0, 1]);
  // วันไม่ตรง/ไม่มีนัดนี้ → unknown
  assert.equal(orientDbl([{ ...parsed.dbl[0], day: 23 }], idx).unknown, 1);
});

test("two-stage doubles (e.g. BD11, MD, XD): every finished first-stage match goes to dbl, stage-2 matches do not", () => {
  const pairs = (tag) => [1, 2, 3, 4].map((i) => `ก${tag}${i} สมมติ : ข${tag}${i} สมมติ`);
  const first = bracketRows({ players: pairs("x"), results: { 100: [3, 1], 101: [3, 0], 102: [3, 2] }, noBase: 200, fillLater: true });
  const second = bracketRows({ players: pairs("y"), results: { 200: [3, 0] }, startId: 200, noBase: 300 }).slice(3);   // ตัดหัวตารางออก
  const parsed = parseBrackets(mkWb({ BD11: [...first, ...second] }), (ws) => ws._rows);
  assert.deepEqual(parsed.dbl.map((m) => [m.no, `${m.a}-${m.b}`]), [[200, "3-1"], [201, "3-0"], [202, "3-2"]]);
});

test("runSync: pairings + results are written in write mode, reported in the summary (keys only, no names), and a bracket failure never undoes the group results", async () => {
  const s = koSetup({ 100: [3, 0] });
  const wb = mkWb({ "B17 F": s.rows, BD11: dblRows({ results: { 1: [3, 2] } }) });
  const base = { url: "u", index: new Map([["G-1", {}]]), download: async () => ({ buffer: Buffer.from("PK"), name: "x.xlsx" }), readWorkbook: () => wb, parse: () => ({ matches: [{ key: "G-1", score: "3-0" }], report: { sheets: [] } }), ko: s.ko, roster: rosterOf(ALL), dblIndex: buildDblIndex(DBL) };
  const parseBr = (w) => parseBrackets(w, (ws) => ws._rows);
  const fb = fakeFb({ scores: {}, knockout: {} });
  const r = await runSync({ ...base, fb, mode: "write", parseBr });
  assert.equal(r.written, 1);
  assert.ok(r.bracket.pairsCreated >= 3); assert.equal(r.bracket.writtenDbl, 2);
  assert.equal(fb.data.knockout[s.key(100)].score, "3-0");
  assert.match(fb.data.last_audit, /กลุ่ม 1 · ลงคู่ตัดเชือก \d+ · ตัดเชือก \d+ · คู่ 1/);   // หนึ่งนัด (เขียนสองแถว)
  const logged = JSON.stringify(fb.data.sync.log);
  assert.ok(!/สมชาย|สมหมาย|อา อา/.test(logged), "no athlete names in sync/log");
  const fb2 = fakeFb({ scores: {}, knockout: {} });
  const d = await runSync({ ...base, fb: fb2, mode: "dry-run", parseBr });
  assert.ok(d.bracket.wouldWrite >= 4); assert.equal(d.bracket.written, 0);
  assert.deepEqual(fb2.data.knockout, {});
  const fb3 = fakeFb({ scores: {}, knockout: {} });
  const f = await runSync({ ...base, fb: fb3, mode: "write", parseBr: () => { throw new Error("แผ่นพัง"); } });
  assert.equal(f.written, 1); assert.equal(f.bracket, null); assert.match(f.bracketError, /แผ่นพัง/);
  assert.equal(fb3.data.scores["G-1"], "3-0");
});

test("BYE: the seed who got a bye is placed into the next round before the opponent is known (p2 of match 104), completed later, never overwriting others", async () => {
  // P8: block 101 = BYE v สมศักดิ์ ค → สมศักดิ์ ค goes to round 2 (block 104, lower side). ยังไม่มีผลใดๆ
  const s0 = koSetup({});
  const bm = bracketMatches(readBlocks(s0.rows));
  const half = bm.matches.filter((m) => m.partial);
  assert.equal(half.length, 1, "only the bye seed is a certain half-pairing");
  assert.deepEqual([half[0].upper, half[0].lower, half[0].score], [null, "สมศักดิ์ ค", null]);
  const roster = rosterOf(ALL);
  const fb = fakeFb({ knockout: {} });
  const dry = await syncBrackets({ fb, parsed: s0.parsed, ko: s0.ko, roster, write: false });
  assert.equal(dry.advancedWould, 1); assert.equal(dry.advanced, 0); assert.deepEqual(fb.data.knockout, {});
  const w = await syncBrackets({ fb, parsed: s0.parsed, ko: s0.ko, roster, write: true });
  const k104 = s0.key(104);
  const e = fb.data.knockout[k104];
  assert.deepEqual([e.p1, e.p2, e.date, e.time, e.no], [undefined, "สมศักดิ์ ค", "22 ธ.ค. 69", "16:00", s0.noOf(104)]);
  assert.equal(w.advanced, 1);
  assert.equal((await syncBrackets({ fb, parsed: s0.parsed, ko: s0.ko, roster, write: true })).written, 0, "rerun is a no-op");
  // ผลรอบแรกออก: สมชาย ก ชนะ 100 → คู่ 104 ครบ ระบบเติมฝั่ง p1 ให้ (สมศักดิ์ ค ที่ลงไว้ยังเป็น p2)
  const s1 = koSetup({ 100: [3, 1] });
  await syncBrackets({ fb, parsed: s1.parsed, ko: s1.ko, roster, write: true });
  assert.deepEqual([fb.data.knockout[k104].p1, fb.data.knockout[k104].p2], ["สมชาย ก", "สมศักดิ์ ค"]);
  // ช่องว่างฝั่งตรงข้ามถูกคนอื่นลงไว้ด้วยมือ → ใส่ฝั่งที่ว่าง ; ทั้งสองฝั่งมีคนอื่น → ไม่แตะ ; ชื่อนอกทะเบียน → ข้าม
  const k = s0.key(104);
  const fb2 = fakeFb({ knockout: { [k]: { p1: "สมปอง ง" } } });
  await syncBrackets({ fb, parsed: s0.parsed, ko: s0.ko, roster, write: false });
  await syncBrackets({ fb: fb2, parsed: s0.parsed, ko: s0.ko, roster, write: true });
  assert.deepEqual([fb2.data.knockout[k].p1, fb2.data.knockout[k].p2], ["สมปอง ง", "สมศักดิ์ ค"]);
  const fb3 = fakeFb({ knockout: { [k]: { p1: "สมปอง ง", p2: "สมคิด จ" } } });
  const r3 = await syncBrackets({ fb: fb3, parsed: s0.parsed, ko: s0.ko, roster, write: true });
  assert.deepEqual(fb3.data.knockout[k], { p1: "สมปอง ง", p2: "สมคิด จ" }); assert.equal(r3.pairMismatch, 1);
  assert.equal(r3.pairMismatches.length, 1);
  assert.equal(r3.pairMismatches[0].key, k);
  assert.equal(r3.pairMismatches[0].fileH2, foldHash("สมศักดิ์ ค"));
  assert.ok(!/สมปอง|สมคิด|สมศักดิ์/.test(JSON.stringify(r3.pairMismatches)), "no names in pairMismatches");
  const fb4 = fakeFb({ knockout: {} });
  const r4 = await syncBrackets({ fb: fb4, parsed: s0.parsed, ko: s0.ko, roster: rosterOf(ALL.filter((n) => n !== "สมศักดิ์ ค")), write: true });
  assert.equal(r4.unrecognized >= 1, true); assert.equal(fb4.data.knockout[k], undefined);
});

test("single-panel open-roster doubles (e.g. WD, GD12-15, GD16-19): blank sheet is a no-op; once names arrive, pairs, BYEs and scores sync without a pre-built pair roster", async () => {
  const wdBlank = bracketRows({ players: ["", "BYE", "", ""], noBase: 86 });
  const ko = {
    slots: {
      "WD-22-86": { date: "27 ธ.ค. 69", time: "11:30", no: 86 },
      "WD-22-87": { date: "27 ธ.ค. 69", time: "13:25", no: 87 },
    },
    finals: ["WD"],
  };
  const emptyRoster = { WD: new Set() };
  const pBlank = parseBrackets(mkWb({ WD: wdBlank }), (ws) => ws._rows);
  assert.deepEqual([pBlank.ko.length, pBlank.dbl.length], [0, 0], "blank WD sheet produces zero matches and zero dbl noise");

  // เมื่อผู้จัดกรอกชื่อคู่ลงแผ่น WD (รูปแบบ "ก : ข" พร้อม BYE และผล)
  const wdFilled = bracketRows({
    players: ["สมหญิง ก : สมใจ ข", "BYE", "สมศรี ค : สมฤดี ง", "สมพร จ : สมปอง ฉ"],
    results: { 101: [3, 1], 102: [3, 2] },
    noBase: 86,
  });
  const pFilled = parseBrackets(mkWb({ WD: wdFilled }), (ws) => ws._rows);
  assert.equal(pFilled.dbl.length, 0, "single-panel doubles goes to ko, not dbl");
  const fb = fakeFb({ knockout: {} });
  const r = await syncBrackets({ fb, parsed: pFilled, ko, roster: emptyRoster, write: true });
  assert.equal(r.unrecognized, 0);
  assert.equal(fb.data.knockout["WD-22-86"].p1, "สมศรี ค : สมฤดี ง");
  assert.equal(fb.data.knockout["WD-22-86"].score, "3-1");
  assert.equal(fb.data.knockout["WD-final"].p1, "สมหญิง ก : สมใจ ข", "BYE seed advanced into final");
  assert.equal(fb.data.knockout["WD-final"].p2, "สมศรี ค : สมฤดี ง");
  assert.equal(fb.data.knockout["WD-final"].score, "3-2");

  // ข้อความที่ไม่ใช่คู่ "ก : ข" (เช่น ชื่อเดี่ยวหรือข้อความแทน) ยังถูกปฏิเสธ
  const bad = planKo([
    { key: "WD-22-86", event: "WD", isFinal: false, upper: "รอประกาศ", lower: "สมหญิง ก : สมใจ ข", score: null },
    { key: "WD-22-86", event: "WD", isFinal: false, upper: "ชื่อเดียวไม่มีคู่", lower: "สมหญิง ก : สมใจ ข", score: null },
  ], ko, emptyRoster, {});
  assert.deepEqual([bad.counters.waiting, bad.counters.unrecognized, Object.keys(bad.writes).length], [1, 1, 0]);
});

test("retired/incomplete feeder score (e.g. 1-2): later round accepts own-row name if it matches one of the feeder's actual players, still rejects unrelated names", () => {
  // 100: สมชาย v สมหมาย 1-2 (ไม่ครบ 3 เซต) ; 101: BYE v สมศักดิ์
  // รอบสอง 104: แถวของไฟล์ใส่ สมหมาย ข (หนึ่งในผู้เล่นคู่ 100) พบ สมศักดิ์ ค ผล 1-3 -> ต้องอ่านคู่ 104 ได้และส่ง สมศักดิ์ เข้ารอบชิง
  const rows = bracketRows({ players: ["สมชาย ก", "สมหมาย ข", "BYE", "สมศักดิ์ ค"], results: { 100: [1, 2], 102: [1, 3] }, noBase: 185 });
  const r102 = rows.findIndex((x) => x[0] === 102);
  rows[r102][6] = "สมหมาย ข";
  rows[r102 + 1][6] = "สมศักดิ์ ค";
  const r = bracketMatches(readBlocks(rows));
  assert.equal(r.ok, true);
  const m102 = r.matches.find((m) => m.isFinal);
  assert.ok(m102, "later round recovered from feeder player name");
  assert.deepEqual([m102.upper, m102.lower, m102.score], ["สมหมาย ข", "สมศักดิ์ ค", "1-3"]);

  // ถ้าแถวรอบถัดไปใส่ชื่อคนนอกที่ไม่ใช่ผู้เล่นคู่ 100 -> ไม่รับ
  const bad = rows.map((x) => x.slice());
  bad[r102][6] = "คนนอก ไม่เกี่ยว";
  const rb = bracketMatches(readBlocks(bad));
  const mBad = rb.matches.find((m) => m.isFinal && m.upper && m.lower);
  assert.equal(mBad, undefined, "unrelated name is never trusted");
});

test("doubles: writtenMatches counts a match once although both pairs' rows are written", async () => {
  const parsed = parseBrackets(mkWb({ BD11: dblRows({ results: { 1: [3, 1] } }) }), (ws) => ws._rows);
  const fb = fakeFb({ knockout: {} });
  const r = await syncBrackets({ fb, parsed, dblIndex: buildDblIndex(DBL), write: true });
  assert.deepEqual([r.written, r.writtenMatches], [2, 1]);
});

test("audit line counts a doubles match once", async () => {
  const parsed = parseBrackets(mkWb({ BD11: dblRows({ results: { 1: [3, 1] } }) }), (ws) => ws._rows);
  const fb = fakeFb({ knockout: {}, scores: {} });
  await runSync({ fb, url: "u", mode: "write", index: new Map([["G-1", {}]]), dblIndex: buildDblIndex(DBL), download: async () => ({ buffer: Buffer.from("PK"), name: "x.xlsx" }), readWorkbook: () => ({}), parse: () => ({ matches: [], report: { sheets: [] } }), parseBr: () => parsed });
  assert.match(fb.data.last_audit, /1 นัด \(กลุ่ม 0 · คู่ 1\)/);
});

test("doubles: a first-stage block with one side still blank is kept for the report", () => {
  const rows = dblRows({ results: { 1: [3, 1] } });
  rows.at(-2)[6] = ""; rows.at(-2)[22] = 0; rows.at(-2)[23] = 1;   // นัด 3: ช่องบนว่างแต่มีสกอร์
  const parsed = parseBrackets(mkWb({ BD11: rows }), (ws) => ws._rows);
  const kept = parsed.dblDraw.find((m) => m.no === 3);
  assert.deepEqual([kept?.upper, kept?.a, kept?.b], ["", 0, 1]);
});

// ---- ยศทหาร/ตำรวจหน้าชื่อ: ผู้จัดเติมมาในรอบท้าย ๆ แต่ทะเบียนนักกีฬาไม่มียศ ----
test("names: a military or police rank in front of a name is dropped, in singles and in both names of a pair", () => {
  const players = [
    "ดาบตำรวจสมชาย ก", "ร้อยตำรวจโทสมหมาย ข",
    "สิบเอกหญิงสมหญิง ค : จ่าสิบเอกหญิงสมใจ ง", "ร้อยตำรวจเอกหญิง สมปอง จ",
    "ว่าที่ร้อยตรีสมคิด ฉ", "พลตำรวจตรีสมพร ช",
    "จ่าอากาศเอกสมหวัง ซ", "พันจ่าเอกสมศักดิ์ ฌ",
  ];
  const got = readBlocks(bracketRows({ players })).slice(0, 4).flatMap((b) => [b.n1, b.n2]);
  assert.deepEqual(got, [
    "สมชาย ก", "สมหมาย ข", "สมหญิง ค : สมใจ ง", "สมปอง จ",
    "สมคิด ฉ", "สมพร ช", "สมหวัง ซ", "สมศักดิ์ ฌ",
  ]);
});

test("names: ordinary names that only look a little like a rank are left alone", () => {
  const players = ["ร้อยแก้ว ก", "สิบทิศ ข", "พันธ์ศักดิ์ ค", "จ่าง ง", "ดาบเพชร จ", "เรือนแก้ว ฉ", "BYE", "ที่ 1 กลุ่ม 2"];
  const got = readBlocks(bracketRows({ players })).slice(0, 4).flatMap((b) => [b.n1, b.n2]);
  assert.deepEqual(got, players);
});

test("knockout: a ranked name matches the registry, fills the empty side without the rank, and lets the result in", () => {
  const roster = { MS: new Set(["สมชาย ก", "สมหมาย ข"].map(foldHash)) };
  const [b] = readBlocks(bracketRows({ players: ["ดาบตำรวจสมชาย ก", "สมหมาย ข"] }));
  const parsed = [{ key: "MS-final", event: "MS", isFinal: true, upper: b.n1, lower: b.n2, score: "3-1", incomplete: null }];
  const { writes, counters } = planKo(parsed, { slots: {}, finals: ["MS"] }, roster, { "MS-final": { p2: "สมหมาย ข" } });
  assert.equal(counters.unrecognized, 0);
  assert.equal(counters.pairMismatch, 0);
  assert.deepEqual(writes["MS-final"], { p1: "สมชาย ก", score: "3-1" });
});

// ---- รอบรอง/ชิง เดี่ยวทั่วไป เล่นแบบชนะ 4 เกม (7 เกม) ส่วนรอบก่อนหน้าชนะ 3 เกม ----
function finalSheet({ sf1 = ["", ""], sf2 = ["", ""], final = ["", ""], finalNames = ["", ""], sfNames = true }) {
  const match = (id, n1, n2, [a, b], f) => {
    const up = row(), lo = row();
    up[0] = id; up[1] = DAY; up[2] = id; up[6] = n1; lo[6] = n2; up[22] = a; up[23] = b;
    if (f) { up[5] = f; lo[5] = f + 1; }
    return [up, lo];
  };
  const half = (start, f, n, sf) => [
    ...match(start, n[0], n[1], [3, 0], f), ...match(start + 1, n[2], n[3], [3, 2], f + 2),
    ...match(start + 2, sfNames ? n[0] : "", sfNames ? n[2] : "", sf),
  ];
  return [row(), row(), header(), ...half(10, 1, ["ก1", "ข1", "ค1", "ง1"], sf1), ...half(20, 5, ["ก2", "ข2", "ค2", "ง2"], sf2), ...match(30, finalNames[0], finalNames[1], final)];
}
const byNo = (matches, no) => matches.find((m) => m.no === no);

test("best of 7: semifinal results of 4 games are read and send the winners to the final", () => {
  const r = bracketMatches(readBlocks(finalSheet({ sf1: [4, 2], sf2: [3, 4], final: [4, 3] })), { longFinals: true });
  assert.equal(byNo(r.matches, 12).score, "4-2");
  assert.equal(byNo(r.matches, 22).score, "3-4");
  assert.deepEqual([byNo(r.matches, 30).upper, byNo(r.matches, 30).lower, byNo(r.matches, 30).score], ["ก1", "ค2", "4-3"]);
  assert.equal(byNo(r.matches, 10).score, "3-0", "earlier rounds stay best of 5");
});

test("best of 7: three games do not finish a semifinal or a final, and raise no card while in play", () => {
  const r = bracketMatches(readBlocks(finalSheet({ sf1: [3, 1], sf2: ["w/o", "w/o"], final: [3, 0], finalNames: ["ก1", "ก2"] })), { longFinals: true });
  assert.deepEqual([byNo(r.matches, 12).score, byNo(r.matches, 12).incomplete], [null, null]);
  assert.deepEqual([byNo(r.matches, 30).score, byNo(r.matches, 30).incomplete], [null, null]);
  assert.equal(byNo(r.matches, 22).incomplete, "w/o-w/o");
});

test("best of 7: a walkover still counts whether the organiser writes 3 or 4", () => {
  const r = bracketMatches(readBlocks(finalSheet({ sf1: [4, "w/o"], sf2: ["w/o", 3] })), { longFinals: true });
  assert.equal(byNo(r.matches, 12).score, "4-0");
  assert.equal(byNo(r.matches, 22).score, "0-3");
});

test("best of 7: only the open singles final sheets use it", () => {
  const rows = finalSheet({ sf1: [3, 1], sf2: [4, 1] });
  const parsed = parseBrackets({ SheetNames: ["MS F", "B9 F"], Sheets: { "MS F": rows, "B9 F": rows } }, (x) => x);
  const score = (key) => parsed.ko.find((m) => m.key === key).score;
  assert.equal(score("MS-22-12"), null);
  assert.equal(score("MS-22-22"), "4-1");
  assert.equal(score("B9-22-12"), "3-1");
  assert.equal(score("B9-22-22"), null);
});

test("best of 7: a final sheet drawn as one bracket (no separate final row) uses it for its last two rounds", () => {
  const players = ["ก1", "ข1", "ค1", "ง1", "จ1", "ฉ1", "ช1", "ซ1"];
  const results = { 100: [3, 0], 101: [3, 1], 102: [3, 2], 103: [3, 0], 104: [4, 0], 105: [3, 4], 106: [4, 2] };
  const rows = bracketRows({ players, results, fillLater: false });
  for (const [id, a, b] of [[104, "ก1", "ค1"], [105, "จ1", "ช1"], [106, "ก1", "ช1"]]) {
    const i = rows.findIndex((r) => r[0] === id); rows[i][6] = a; rows[i + 1][6] = b;
  }
  const r = bracketMatches(readBlocks(rows), { longFinals: true });
  assert.deepEqual(r.matches.map((m) => m.score), ["3-0", "3-1", "3-2", "3-0", "4-0", "3-4", "4-2"]);
  assert.equal(r.matches.at(-1).isFinal, true);
});
