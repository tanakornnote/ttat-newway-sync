import test from "node:test";
import assert from "node:assert/strict";
import { proofFor, verifyProof } from "../src/auth.mjs";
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
const PW = "รหัสทดสอบ-ยาวพอสมควร";
const URL_OK = "https://ttatregister.github.io/result/KING-CUP-2026.html";

async function setup({ runSyncImpl, mode = "dry-run", config = { url: URL_OK } } = {}) {
  let t = 1_000_000;
  const fb = fakeFb({ sync: { config } });
  const calls = [];
  const h = createHandler({
    fb, password: PW, mode, now: () => t,
    runSync: runSyncImpl || (async (a) => { calls.push(a); return { at: t, mode: a.mode, parsed: 0, wouldWrite: 0, written: 0, same: 0, conflicts: [], sheets: [{ name: "B13" }] }; }),
  });
  await h.ensureChallenge();
  const advance = (ms) => { t += ms; };
  const send = async (kind, extra = {}, pw = PW) => {
    const { nonce } = await fb.get("sync/challenge");
    const id = `${kind}-${t}-${Math.random()}`;
    await fb.put("sync/request", { id, kind, nonce, proof: proofFor(pw, nonce), at: t, ...extra });
    await h.pollOnce();
    return fb.get("sync/reply");
  };
  return { fb, h, send, calls, advance };
}

test("proof: correct password verifies, wrong or malformed does not", () => {
  const p = proofFor("abc", "n1");
  assert.equal(p.length, 64);
  assert.ok(verifyProof("abc", "n1", p));
  assert.ok(!verifyProof("abd", "n1", p));
  assert.ok(!verifyProof("abc", "n2", p));
  assert.ok(!verifyProof("abc", "n1", "zz"));
  assert.ok(!verifyProof("", "n1", p));
});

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

test("verifier: published salt+hash matches the password, is stable, and is replaced when the password changes", async () => {
  const s = await setup();
  await s.h.ensureVerifier();
  const v1 = await s.fb.get("sync/verifier");
  assert.ok(verifyProof(PW, v1.salt, v1.hash));
  assert.ok(!JSON.stringify(v1).includes(PW));
  await s.h.ensureVerifier();
  assert.deepEqual(await s.fb.get("sync/verifier"), v1);
  const h2 = createHandler({ fb: s.fb, password: "รหัสใหม่", runSync: async () => ({}) });
  await h2.ensureVerifier();
  const v2 = await s.fb.get("sync/verifier");
  assert.notDeepEqual(v2, v1);
  assert.ok(verifyProof("รหัสใหม่", v2.salt, v2.hash));
});

test("handler: wrong password is rejected, nonce rotates, nothing runs", async () => {
  const s = await setup();
  const before = (await s.fb.get("sync/challenge")).nonce;
  const r = await s.send("sync", {}, "ผิด");
  assert.equal(r.ok, false);
  assert.match(r.message, /รหัสผ่านไม่ถูกต้อง/);
  assert.notEqual((await s.fb.get("sync/challenge")).nonce, before);
  assert.equal(s.calls.length, 0);
});

test("handler: replaying a used proof fails (nonce is single-use); an already-answered request is not run twice", async () => {
  const s = await setup();
  const { nonce } = await s.fb.get("sync/challenge");
  const req = { id: "a1", kind: "sync", nonce, proof: proofFor(PW, nonce) };
  await s.fb.put("sync/request", req);
  assert.equal(await s.h.pollOnce(), true);
  assert.equal((await s.fb.get("sync/reply")).ok, true);
  assert.equal(await s.h.pollOnce(), false);                  // คำขอเดิมที่ตอบแล้ว ไม่ทำซ้ำ
  assert.equal(s.calls.length, 1);
  await s.fb.put("sync/request", { ...req, id: "a2" });       // เล่นซ้ำด้วย proof เดิม
  await s.h.pollOnce();
  const r = await s.fb.get("sync/reply");
  assert.equal(r.ok, false);
  assert.match(r.message, /หมดอายุ/);
  assert.equal(s.calls.length, 1);
});

test("handler: sync with a URL saves it (allowlist only); 5-minute limit persists in Firebase", async () => {
  const s = await setup();
  const bad = await s.send("sync", { url: "https://evil.com/x" });
  assert.equal(bad.ok, false);
  assert.equal((await s.fb.get("sync/config")).url, URL_OK);
  assert.equal(s.calls.length, 0);
  const NEW = "https://ttatregister.github.io/result/new.html";
  const r1 = await s.send("sync", { url: NEW });
  assert.equal(r1.ok, true);
  assert.equal((await s.fb.get("sync/config")).url, NEW);
  assert.equal(s.calls[0].url, NEW);
  s.advance(60_000);
  const r2 = await s.send("sync");
  assert.equal(r2.ok, false);
  assert.match(r2.message, /1 ครั้งต่อ 5 นาที/);
  assert.equal(s.calls.length, 1);
  s.advance(5 * 60_000);
  assert.equal((await s.send("sync")).ok, true);
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[1].url, NEW);                          // ไม่ส่ง url = ใช้ค่าที่บันทึกไว้
});

test("handler: five wrong passwords lock requests (state kept in Firebase, survives a new worker instance)", async () => {
  const s = await setup();
  for (let i = 0; i < 5; i++) await s.send("sync", {}, "ผิด");
  assert.ok((await s.fb.get("sync/lock")).until > 0);
  const locked = await s.send("sync");                         // รหัสถูกแต่ถูกล็อก
  assert.equal(locked.ok, false);
  assert.match(locked.message, /ลองรหัสผิดหลายครั้ง/);
  s.advance(5 * 60_000 + 1000);
  assert.equal((await s.send("sync")).ok, true);
});

test("handler: sync without a URL, and a failing download, are reported (no crash)", async () => {
  const s0 = await setup({ config: null });
  const r0 = await s0.send("sync");
  assert.equal(r0.ok, false);
  assert.match(r0.message, /ยังไม่ได้ตั้ง URL/);
  const s1 = await setup({ runSyncImpl: async () => { throw new Error("ไม่พบลิงก์ดาวน์โหลด Excel"); } });
  const r1 = await s1.send("sync");
  assert.equal(r1.ok, false);
  const st = await s1.fb.get("sync/status");
  assert.equal(st.state, "error");
  assert.match(st.last_error, /ไม่พบลิงก์/);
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

test("handler: urlOverride is used for sync but never written to config; disallowed override is refused", async () => {
  const fb = fakeFb({ sync: { config: { url: URL_OK } } });
  const seen = [];
  const mk = (urlOverride) => createHandler({ fb, password: PW, urlOverride, runSync: async (a) => { seen.push(a.url); return { at: 1, mode: "dry-run", parsed: 0, wouldWrite: 0, written: 0, same: 0, conflicts: [], sheets: [] }; } });
  const OV = "https://ttatregister.github.io/result/Ambassador-Cup-2026.html";
  assert.equal((await mk(OV).doSync("auto")).ok, true);
  assert.deepEqual(seen, [OV]);
  assert.equal((await fb.get("sync/config")).url, URL_OK);
  assert.equal((await mk("https://evil.com/x").doSync("auto")).ok, false);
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

test("names: hash folds spaces, zero-width chars and ำ/า", () => {
  assert.equal(nameHash("ปิ ญชาน์"), nameHash("ปิญชาน์"));
  assert.equal(nameHash("กำลัง"), nameHash("กาลัง"));
  assert.equal(nameHash("A\u200bB"), nameHash("ab"));
  assert.notEqual(nameHash("ก"), nameHash("ข"));
});

test("orient: same order keeps the score, swapped order flips it, unknown names are skipped", () => {
  const index = new Map([["K1", { h1: nameHash("ก"), h2: nameHash("ข") }]]);
  const r1 = orientMatches([{ key: "K1", score: "3-1", p1: "ก", p2: "ข" }], index);
  assert.deepEqual(r1.matches, [{ key: "K1", score: "3-1" }]);
  const r2 = orientMatches([{ key: "K1", score: "3-1", p1: " ข", p2: "ก " }], index);
  assert.deepEqual(r2.matches, [{ key: "K1", score: "1-3" }]);
  const r3 = orientMatches([{ key: "K1", score: "3-1", p1: "ก", p2: "ค" }], index);
  assert.deepEqual(r3.matches, []);
  assert.deepEqual(r3.nameMismatch, ["K1"]);
  assert.deepEqual(orientMatches([{ key: "K1", score: "3-1" }], index).matches, [{ key: "K1", score: "3-1" }]);
});

test("tokenbox: round-trips, wrong password fails, boxes differ every time and never contain the token", async () => {
  const { encryptToken, decryptToken } = await import("../src/tokenbox.mjs");
  const tok = "github_pat_TEST_ONLY_0123456789";
  const box = await encryptToken("รหัสผ่านยาว", tok);
  assert.equal(await decryptToken("รหัสผ่านยาว", box), tok);
  await assert.rejects(() => decryptToken("ผิด", box));
  const box2 = await encryptToken("รหัสผ่านยาว", tok);
  assert.notEqual(box.ct, box2.ct);
  assert.ok(!JSON.stringify(box).includes("TEST_ONLY"));
});
