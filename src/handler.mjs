// ตัวจัดการรอบเดียวจบ: เริ่มจากการกดปุ่ม Sync ในหน้าเว็บ → เกตเวย์ (Netlify Function) ตรวจรหัสผ่าน/จำกัดความถี่แล้วสั่ง workflow_dispatch
// พร้อม inputs {url?, req_id}. ผู้สั่ง workflow ได้มีแค่ผู้ถือโทเค็นของ repo นี้ ตัวทำงานจึงไม่ต้องตรวจรหัสผ่านซ้ำ
//   ผลลัพธ์เขียนที่ Firebase: sync/status (สถานะ), sync/reply {id, ok, message, at} (หน้าเว็บรอ id นี้), sync/config {url}
import { isAllowedUrl } from "./allowlist.mjs";

export function createHandler({ fb, runSync, mode = "dry-run", now = () => Date.now() }) {
  const setStatus = (patch) => fb.patch("sync/status", patch);
  async function reply(id, ok, message) {
    if (id) await fb.put("sync/reply", { id: String(id), ok, message, at: now() });
  }

  async function doSync(trigger, urlArg) {
    const url = urlArg || (await fb.get("sync/config"))?.url;
    if (!url) return { ok: false, message: "ยังไม่ได้ตั้ง URL หน้าผลของสมาคม" };
    if (!isAllowedUrl(url)) return { ok: false, message: "URL ไม่อยู่ในรายการที่อนุญาต" };
    await setStatus({ state: "running", trigger, started: now(), mode });
    try {
      const summary = await runSync({ url, mode });
      await setStatus({ state: "idle", mode, last_run: now(), last_ok: true, last_error: null, summary: briefSummary(summary) });
      return { ok: true, message: describe(summary) };
    } catch (e) {
      await setStatus({ state: "error", mode, last_run: now(), last_ok: false, last_error: String(e.message || e).slice(0, 200) });
      return { ok: false, message: `ซิงก์ไม่สำเร็จ: ${String(e.message || e).slice(0, 120)}` };
    }
  }

  // คำขอจากปุ่มในหน้าเว็บ: บันทึก URL ที่ผ่านรายการอนุญาตเป็นค่าที่ใช้ต่อไป แล้วซิงก์ และตอบกลับด้วย id เดิม
  async function runRequested({ id = "", url = "" } = {}) {
    if (url) {
      if (!isAllowedUrl(url)) {
        const r = { ok: false, message: "URL ต้องเป็น https ของ ttatregister.github.io เท่านั้น" };
        await reply(id, r.ok, r.message);
        return r;
      }
      const cur = await fb.get("sync/config");
      if (cur?.url !== url) await fb.put("sync/config", { url, at: now() });
    }
    const r = await doSync("button", url || undefined);
    await reply(id, r.ok, r.message);
    return r;
  }

  return { doSync, runRequested };
}

function briefSummary(s) {
  const b = s.bracket || {};
  return {
    at: s.at, mode: s.mode, parsed: s.parsed, wouldWrite: s.wouldWrite, written: s.written, same: s.same, conflicts: s.conflicts.length, incomplete: (s.incomplete || []).length, sheets: s.sheets.length,
    ko: s.bracket ? { parsed: b.parsed, wouldWrite: b.wouldWrite, written: b.writtenMatches ?? b.written, same: b.same, conflicts: b.conflicts.length, incomplete: (b.incomplete || []).length, pairs: b.pairsCreated, advanced: b.advanced, pairMismatch: b.pairMismatch, unrecognized: b.unrecognized } : null,
    koError: s.bracketError || "",
    draw: s.skip?.draw || 0,
  };
}
function describe(s) {
  const b = s.bracket;
  const w = s.mode === "write";
  const tail = b ? ` · ตัดเชือก/คู่: ${w ? `เขียน ${b.writtenMatches ?? b.written}` : `จะเขียน ${b.wouldWrite}`} นัด${(w ? b.pairsCreated : b.pairsWould) ? ` (ลงคู่ให้ ${w ? b.pairsCreated : b.pairsWould})` : ""}${(w ? b.advanced : b.advancedWould) ? ` (ใส่ผู้เล่นเข้ารอบถัดไป/บาย ${w ? b.advanced : b.advancedWould})` : ""}, ตรงแล้ว ${b.same}, ขัดแย้ง ${b.conflicts.length}${b.pairMismatch ? `, คู่ไม่ตรงไฟล์ ${b.pairMismatch}` : ""}${b.unrecognized ? `, ชื่อไม่อยู่ในทะเบียน ${b.unrecognized}` : ""}` : "";
  const err = s.bracketError ? ` · ตัดเชือก/คู่ผิดพลาด: ${s.bracketError}` : "";
  if (!w) return `ทดลอง (ยังไม่เขียนผล): พบ ${s.sheets.length} แผ่นงาน, อ่านผลกลุ่มได้ ${s.parsed} นัด, จะเขียน ${s.wouldWrite} นัด${tail}${err}`;
  return `เขียนผลกลุ่ม ${s.written} นัด, ตรงกับระบบแล้ว ${s.same}, ขัดแย้ง ${s.conflicts.length}${tail}${err}`;
}
