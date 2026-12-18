// ตัวจัดการคำขอจากหน้าเว็บ (ผ่าน Firebase ambassador2026/sync/*) — ทำงานแบบรอบเดียวจบ ไม่มีการวนเฝ้า
//   request {id, kind:"sync", nonce, proof, url?}  →  reply {id, ok, message, at}
// ทุกคำขอต้องมี proof ที่ถูกต้องกับ nonce ปัจจุบัน และ nonce จะหมุนใหม่ทุกครั้งที่ใช้ (ใช้ซ้ำไม่ได้)
// ข้อจำกัดต่าง ๆ (ซิงก์ได้ 1 ครั้ง/5 นาที, ล็อกเมื่อรหัสผิดซ้ำ) เก็บใน Firebase เพราะแต่ละรอบเป็นเครื่องใหม่
import { verifyProof, proofFor, newNonce } from "./auth.mjs";
import { isAllowedUrl } from "./allowlist.mjs";

export const SYNC_MIN_GAP_MS = 5 * 60_000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;

export function createHandler({ fb, password, runSync, mode = "dry-run", now = () => Date.now(), urlOverride = "" }) {
  async function rotate() {
    const nonce = newNonce();
    await fb.put("sync/challenge", { nonce, at: now() });
    return nonce;
  }
  async function reply(id, ok, message) {
    await fb.put("sync/reply", { id: String(id ?? ""), ok, message, at: now() });
  }
  const setStatus = (patch) => fb.patch("sync/status", patch);

  async function ensureChallenge() {
    const cur = await fb.get("sync/challenge");
    return cur?.nonce || (await rotate());
  }
  // ประกาศ salt+hash ของรหัสผ่าน ให้หน้าเว็บเปิดหน้าต่างเฟืองได้โดยไม่ต้องรอตัวทำงาน (ไม่ใช่ตัวรหัสผ่านเอง)
  async function ensureVerifier() {
    const cur = await fb.get("sync/verifier");
    if (cur?.salt && cur?.hash && verifyProof(password, cur.salt, cur.hash)) return;
    const salt = newNonce();
    await fb.put("sync/verifier", { salt, hash: proofFor(password, salt) });
  }

  async function doSync(trigger, urlArg) {
    // urlOverride: ใช้ทดสอบด้วยมือผ่าน workflow_dispatch เท่านั้น (ไม่แตะค่าใน Firebase)
    const url = urlArg || urlOverride || (await fb.get("sync/config"))?.url;
    if (!url) return { ok: false, message: "ยังไม่ได้ตั้ง URL หน้าผลของสมาคม" };
    if (!isAllowedUrl(url)) return { ok: false, message: "URL ไม่อยู่ในรายการที่อนุญาต" };
    await setStatus({ state: "running", trigger, started: now() });
    try {
      const summary = await runSync({ url, mode });
      await setStatus({ state: "idle", last_run: now(), last_ok: true, last_error: null, summary: briefSummary(summary) });
      return { ok: true, message: describe(summary) };
    } catch (e) {
      await setStatus({ state: "error", last_run: now(), last_ok: false, last_error: String(e.message || e).slice(0, 200) });
      return { ok: false, message: `ซิงก์ไม่สำเร็จ: ${String(e.message || e).slice(0, 120)}` };
    }
  }

  // ประมวลผลคำขอที่ค้างอยู่ (ถ้ามี) หนึ่งรายการ — คืน true ถ้าได้จัดการ
  async function pollOnce() {
    const req = await fb.get("sync/request");
    if (!req || req.id === undefined) return false;
    const last = await fb.get("sync/reply");
    if (last && String(last.id) === String(req.id)) return false;      // ตอบไปแล้ว
    const [challenge, lock, status] = await Promise.all([fb.get("sync/challenge"), fb.get("sync/lock"), fb.get("sync/status")]);
    const t = now();

    if (lock?.until && t < lock.until) { await reply(req.id, false, "ลองรหัสผิดหลายครั้ง รอสักครู่แล้วลองใหม่"); return true; }
    if (req.kind !== "sync") { await reply(req.id, false, "คำขอไม่ถูกต้อง"); return true; }
    if (!challenge?.nonce || req.nonce !== challenge.nonce) { await reply(req.id, false, "รหัสชั่วคราวหมดอายุ ลองใหม่อีกครั้ง"); return true; }

    const ok = verifyProof(password, challenge.nonce, req.proof);
    await rotate();                       // ใช้แล้วทิ้งเสมอ ไม่ว่าถูกหรือผิด
    if (!ok) {
      const fails = (lock?.fails || 0) + 1;
      await fb.put("sync/lock", fails >= MAX_FAILS ? { fails: 0, until: t + LOCK_MS } : { fails, until: 0 });
      await reply(req.id, false, "รหัสผ่านไม่ถูกต้อง");
      return true;
    }
    if (lock?.fails) await fb.put("sync/lock", { fails: 0, until: 0 });

    if (status?.last_run && t - status.last_run < SYNC_MIN_GAP_MS) {
      const wait = Math.ceil((SYNC_MIN_GAP_MS - (t - status.last_run)) / 60_000);
      await reply(req.id, false, `ซิงก์ได้ไม่เกิน 1 ครั้งต่อ 5 นาที (รออีกประมาณ ${wait} นาที)`);
      return true;
    }
    let url;
    if (req.url) {
      if (!isAllowedUrl(req.url)) { await reply(req.id, false, "URL ต้องเป็น https ของ ttatregister.github.io เท่านั้น"); return true; }
      url = String(req.url);
      const cur = await fb.get("sync/config");
      if (cur?.url !== url) await fb.put("sync/config", { url, at: t });
    }
    const r = await doSync("button", url);
    await reply(req.id, r.ok, r.message);
    return true;
  }

  return { ensureChallenge, ensureVerifier, pollOnce, doSync };
}

function briefSummary(s) {
  return { at: s.at, mode: s.mode, parsed: s.parsed, wouldWrite: s.wouldWrite, written: s.written, same: s.same, conflicts: s.conflicts.length, sheets: s.sheets.length };
}
function describe(s) {
  if (s.mode !== "write") return `ทดลอง (ยังไม่เขียนผล): พบ ${s.sheets.length} แผ่นงาน, อ่านผลได้ ${s.parsed} นัด, จะเขียน ${s.wouldWrite} นัด`;
  return `เขียนผล ${s.written} นัด, ตรงกับระบบแล้ว ${s.same}, ขัดแย้ง ${s.conflicts.length}`;
}
