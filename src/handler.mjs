// ตัวจัดการคำขอจากหน้าเว็บ (ผ่าน Firebase ambassador2026/sync/*)
//   request {id, kind: auth|save_url|sync, nonce, proof, url?}  →  reply {id, ok, message, at}
// ทุกคำขอต้องมี proof ที่ถูกต้องกับ nonce ปัจจุบัน และ nonce จะหมุนใหม่ทุกครั้งที่ใช้ (ใช้ซ้ำไม่ได้)
import { verifyProof, proofFor, newNonce } from "./auth.mjs";
import { isAllowedUrl } from "./allowlist.mjs";

const KINDS = new Set(["auth", "save_url", "sync"]);
const MAX_FAILS = 5;
const LOCK_MS = 60_000;
const SYNC_MIN_GAP_MS = 60_000;

export function createHandler({ fb, password, runSync, mode = "dry-run", now = () => Date.now(), urlOverride = "" }) {
  let fails = 0;
  let lockedUntil = 0;
  let lastSyncAt = 0;
  let lastHandledId = null;

  async function rotate() {
    const nonce = newNonce();
    await fb.put("sync/challenge", { nonce, at: now() });
    return nonce;
  }
  async function reply(id, ok, message) {
    await fb.put("sync/reply", { id: String(id ?? ""), ok, message, at: now() });
  }
  async function setStatus(patch) {
    await fb.patch("sync/status", patch);
  }

  async function ensureChallenge() {
    const cur = await fb.get("sync/challenge");
    return cur?.nonce || (await rotate());
  }

  // ประกาศ salt+hash ของรหัสผ่าน ให้หน้าเว็บเปิดหน้าต่างเฟืองได้แม้ตัวทำงานออฟไลน์ (ไม่ใช่ตัวรหัสผ่านเอง)
  async function ensureVerifier() {
    const cur = await fb.get("sync/verifier");
    if (cur?.salt && cur?.hash && verifyProof(password, cur.salt, cur.hash)) return;
    const salt = newNonce();
    await fb.put("sync/verifier", { salt, hash: proofFor(password, salt) });
  }

  async function heartbeat(extra = {}) {
    await setStatus({ heartbeat: now(), mode, ...extra });
  }

  async function doSync(trigger) {
    // urlOverride: ใช้ทดสอบด้วยมือผ่าน workflow_dispatch เท่านั้น (ไม่แตะค่าใน Firebase)
    const config = urlOverride ? { url: urlOverride } : await fb.get("sync/config");
    if (!config?.url) return { ok: false, message: "ยังไม่ได้ตั้ง URL หน้าผลของสมาคม" };
    if (!isAllowedUrl(config.url)) return { ok: false, message: "URL ไม่อยู่ในรายการที่อนุญาต" };
    await setStatus({ state: "running", trigger });
    try {
      const summary = await runSync({ url: config.url, mode });
      lastSyncAt = now();
      await setStatus({ state: "idle", last_run: lastSyncAt, last_ok: true, last_error: null, summary: briefSummary(summary) });
      return { ok: true, message: describe(summary) };
    } catch (e) {
      lastSyncAt = now();
      await setStatus({ state: "error", last_run: lastSyncAt, last_ok: false, last_error: String(e.message || e).slice(0, 200) });
      return { ok: false, message: `ซิงก์ไม่สำเร็จ: ${String(e.message || e).slice(0, 120)}` };
    }
  }

  // ประมวลผลคำขอที่ค้างอยู่ (ถ้ามี) หนึ่งรายการ
  async function pollOnce() {
    const req = await fb.get("sync/request");
    if (!req || req.id === undefined || String(req.id) === lastHandledId) return false;
    lastHandledId = String(req.id);
    const challenge = await fb.get("sync/challenge");
    const t = now();

    if (t < lockedUntil) { await reply(req.id, false, "ลองรหัสผิดหลายครั้ง รอ 1 นาทีแล้วลองใหม่"); return true; }
    if (!KINDS.has(req.kind)) { await reply(req.id, false, "คำขอไม่ถูกต้อง"); return true; }
    if (!challenge?.nonce || req.nonce !== challenge.nonce) {
      await reply(req.id, false, "รหัสชั่วคราวหมดอายุ ลองใหม่อีกครั้ง");
      return true;
    }
    const ok = verifyProof(password, challenge.nonce, req.proof);
    await rotate();                       // ใช้แล้วทิ้งเสมอ ไม่ว่าถูกหรือผิด
    if (!ok) {
      fails += 1;
      if (fails >= MAX_FAILS) { lockedUntil = t + LOCK_MS; fails = 0; }
      await reply(req.id, false, "รหัสผ่านไม่ถูกต้อง");
      return true;
    }
    fails = 0;

    if (req.kind === "auth") { await reply(req.id, true, "ตรวจรหัสผ่านแล้ว"); return true; }
    if (req.kind === "save_url") {
      if (!isAllowedUrl(req.url)) { await reply(req.id, false, "URL ต้องเป็น https ของ ttatregister.github.io เท่านั้น"); return true; }
      await fb.put("sync/config", { url: String(req.url), at: t });
      await reply(req.id, true, "บันทึก URL แล้ว");
      return true;
    }
    // sync
    if (t - lastSyncAt < SYNC_MIN_GAP_MS) { await reply(req.id, false, "ซิงก์ได้ไม่เกิน 1 ครั้งต่อนาที"); return true; }
    const r = await doSync("button");
    await reply(req.id, r.ok, r.message);
    return true;
  }

  return { ensureChallenge, ensureVerifier, heartbeat, pollOnce, doSync };
}

function briefSummary(s) {
  return { at: s.at, mode: s.mode, parsed: s.parsed, wouldWrite: s.wouldWrite, written: s.written, same: s.same, conflicts: s.conflicts.length, sheets: s.sheets.length };
}
function describe(s) {
  if (s.mode !== "write") return `ทดลอง (ยังไม่เขียนผล): พบ ${s.sheets.length} แผ่นงาน, อ่านผลได้ ${s.parsed} นัด`;
  return `เขียนผล ${s.written} นัด, ตรงกับระบบแล้ว ${s.same}, ขัดแย้ง ${s.conflicts.length}`;
}
