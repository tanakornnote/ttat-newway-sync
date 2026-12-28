// อ่านแผ่นสายตัดเชือก ("<รุ่น> F" และแผ่นรอบแรก ๆ) ของไฟล์สมาคม — ตารางซ้ายมือของแผ่น:
//   แต่ละนัดกินสองแถว (แถวบน = ผู้เล่นบน, แถวล่าง = ผู้เล่นล่าง)
//   A = เลขนัดในแผ่น, B = วัน (เลขวันที่ของ Excel), C = เลขคู่ตามตารางแข่ง, F = ลำดับในสาย (เฉพาะรอบแรก),
//   G = ชื่อ (เฉพาะรอบแรก; รอบถัดไปไม่มีชื่อ ต้องไล่จากผู้ชนะรอบก่อน), W/X = เซ็ตของผู้เล่นบน/ล่าง
// ไม่เก็บ/ไม่พิมพ์ชื่อใด ๆ ลงที่อื่น (repo สาธารณะ); ชื่อใช้เทียบด้วยแฮชใน orient เท่านั้น
import { normalizeScore, incompleteLabel } from "./parse.mjs";
import { createHash } from "node:crypto";
import { normalizeName } from "./names.mjs";

// แฮชของ "คู่" (ประเภทคู่): ชื่อสองคนที่ทำให้เป็นรูปมาตรฐานแล้วเรียงลำดับ จึงไม่สนว่าใครมาก่อน — ต้องตรงกับ tools/export_sync_keys.mjs ในแอป
export function pairHash(names) {
  return createHash("sha256").update(names.map(normalizeName).sort().join("|"), "utf8").digest("hex").slice(0, 8);
}

const COL = { id: 0, day: 1, no: 2, f: 5, name: 6, w: 22, x: 23 };

export function excelDay(serial) {
  if (typeof serial !== "number" || !(serial > 40000 && serial < 60000)) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000).getUTCDate();
}

// คืนรายการนัด [{ id, day, no, f1, f2, n1, n2, a, b }] เรียงตามแผ่น
// ยศทหาร/ตำรวจหน้าชื่อ: ผู้จัดเติมในรอบท้าย ๆ แต่ทะเบียนนักกีฬาไม่มี → ตัดทิ้งตั้งแต่ตอนอ่าน (ประเภทคู่ตัดทั้งสองชื่อ)
// รับเฉพาะคำยศเต็ม กันชื่อจริงที่ขึ้นต้นคล้ายยศ (เช่น ร้อยแก้ว สิบทิศ)
const TTT = "(?:ตรี|โท|เอก)";
const RANK = new RegExp(`(^|:\\s*)(?:ว่าที่\\s*)?(?:จ่าสิบ(?:ตำรวจ)?${TTT}?|พันจ่า(?:อากาศ)?${TTT}|จ่าอากาศ${TTT}|จ่า${TTT}|ดาบตำรวจ|พล(?:ตำรวจ)?${TTT}|(?:พัน|ร้อย|สิบ)(?:ตำรวจ)?${TTT}|นาวา(?:อากาศ)?${TTT}|เรือ(?:อากาศ)?${TTT}|พลทหาร)(?:หญิง)?\\s*(?=[^\\s:])`, "g");
export function stripRank(s) {
  return String(s ?? "").replace(/[\u200b-\u200d\ufeff]/g, "").trim().replace(RANK, "$1");
}

export function readBlocks(rows) {
  let start = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[COL.id]).trim() === "Match" && String(r[COL.name] ?? "").startsWith("Pla1")) { start = i + 1; break; }
  }
  if (start < 0) return [];
  const out = [];
  for (let i = start; i < rows.length - 1; i++) {
    const r = rows[i];
    if (typeof r[COL.id] !== "number") continue;
    const s = rows[i + 1];
    out.push({
      id: r[COL.id], day: excelDay(r[COL.day]), no: typeof r[COL.no] === "number" ? r[COL.no] : null,
      f1: r[COL.f], f2: s[COL.f], n1: stripRank(r[COL.name]), n2: stripRank(s[COL.name]),
      a: r[COL.w], b: r[COL.x],
    });
    i++;
  }
  return out;
}

const isBye = (n) => /^BYE$/i.test(n);

// นัดรอบแรกของสาย: ลำดับผู้เล่นเป็นคู่ติดกัน (1/2, 3/4, ...) — รอบถัดไปที่สูตรเติมลำดับให้แล้ว (เช่น 1/3, 6/8) ไม่เข้าเงื่อนไขนี้
const hasF = (b) => Number.isInteger(b.f1) && Number.isInteger(b.f2) && b.f1 % 2 === 1 && b.f2 === b.f1 + 1;

// แยกแผ่นเป็น "สายย่อย" ตามลำดับแถว: สายหนึ่งเริ่มด้วยรอบแรก (นัดที่มีลำดับผู้เล่นในสาย F ติดกัน) แล้วลดครึ่งไปเรื่อย ๆ
// จนเหลือนัดเดียวหรือหมดแถว. แผ่นสาย 64 คนแบ่งเป็นสองฝั่ง (สองสายย่อย) แล้วมีนัดชิงเดี่ยวต่อท้ายอีก 1 นัด.
// รูปแบบอื่น (นับไม่ลงตัว ฯลฯ) = null → ข้ามทั้งแผ่น ไม่เดา
export function layoutBrackets(blocks) {
  const panels = [];
  let i = 0;
  while (i < blocks.length) {
    let m = 0;
    while (i + m < blocks.length && hasF(blocks[i + m])) m++;
    if (m < 1) break;
    const rounds = [];
    let size = m;
    while (i < blocks.length && size >= 1) {
      rounds.push(blocks.slice(i, i + size)); i += size;
      if (size === 1 || (i < blocks.length && hasF(blocks[i]))) break;   // ถึงนัดชิง หรือสายย่อยถัดไปเริ่มแล้ว
      if (size % 2) return null;
      size /= 2;
    }
    panels.push(rounds);
  }
  const left = blocks.slice(i);
  if (!panels.length) return null;
  let final = null;
  if (left.length) {
    if (left.length !== 1 || panels.length !== 2 || panels.some((p) => p.at(-1).length !== 1)) return null;
    final = left[0];
  }
  return { panels, final };
}

// ผู้ชนะของนัด (ชื่อ) หรือ null ถ้ายังไม่จบ/ยังไม่รู้คู่
function winnerOf(b, upper, lower, need) {
  if (upper === null || lower === null) return null;
  if (isBye(upper)) return isBye(lower) ? null : lower;
  if (isBye(lower)) return upper;
  const sc = normalizeScore(b.a, b.b, need);
  if (!sc) return null;
  return sc[0] > sc[1] ? upper : lower;
}

// ชื่อที่ผ่านการทำความสะอาดก่อนเขียนลงระบบ: ตัดอักขระความกว้างศูนย์ (พบในไฟล์ผู้จัด) และช่องว่างซ้ำ — แอปเทียบชื่อด้วย koFold ซึ่งไม่ตัดอักขระพวกนี้
export function cleanName(s) {
  return String(s ?? "").normalize("NFC").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
}
// แฮชชื่อแบบเดียวกับ koFold ของแอป (ตัดวรรณยุกต์/ช่องว่าง) — ใช้ยืนยันว่าเป็นนักกีฬาในทะเบียน และเทียบกับคู่ที่ลงไว้ในระบบ
// ต้องตรงกับ tools/export_sync_keys.mjs
export function foldName(s) {
  return String(s ?? "").normalize("NFC").replace(/\u0e4d\u0e32/g, "\u0e33").replace(/[\u0e47-\u0e4e\s\u200b-\u200d\ufeff]/g, "").toLowerCase();
}
export function foldHash(s) {
  return createHash("sha256").update(foldName(s), "utf8").digest("hex").slice(0, 8);
}

// ทุกนัดที่รู้ตัวผู้เล่นครบสองฝั่ง (ยังไม่เล่นก็นับ): [{ no, day, isFinal, upper, lower, score|null }]  score = เซ็ตของผู้เล่นบน-ล่าง เมื่อจบแล้ว
// ชื่อที่ยังเป็นข้อความแทน (เช่น "ที่ 1 กลุ่ม 1") ก็ถูกส่งออกมาด้วย — ผู้เรียกเป็นคนกรองด้วยทะเบียนนักกีฬา
// longFinals: รอบรองและชิงของแผ่นนี้เล่นแบบชนะ 4 เกม. แผ่นมีสองแบบ: สองฝั่ง + แถวนัดชิงแยก (รอบรอง = รอบสุดท้ายของแต่ละฝั่ง)
// หรือสายเดียว (รอบรอง + ชิง = สองรอบสุดท้าย)
export function bracketMatches(blocks, { longFinals = false } = {}) {
  const lay = layoutBrackets(blocks);
  if (!lay) return { ok: false, matches: [], conflicts: 0 };
  const matches = [];
  let conflicts = 0;   // นัดที่ชื่อในแถวของนัดเองไม่ตรงกับที่ไล่ผู้ชนะมา (รูปแบบแผ่นไม่ตรงที่คาด) — ข้าม ไม่เดา
  const same = (x, y) => normalizeName(x) === normalizeName(y);
  // later=true: นัดรอบหลัง (ผู้เล่นมาจากการไล่ผู้ชนะ) — ถ้ารู้ผู้เล่นฝั่งเดียว (เช่น มือวางที่ได้ BYE) ส่งออกเป็นนัด partial ให้ลงชื่อเข้ารอบนี้ไว้ก่อน
  const play = (b, upper, lower, isFinal, later, long) => {
    const need = long ? 4 : 3;
    const w = winnerOf(b, upper, lower, need);
    if (later && (upper === null) !== (lower === null)) {
      const nm = upper ?? lower;
      if (nm && !isBye(nm)) {
        const own = upper !== null ? b.n1 : b.n2;
        if (own && !same(own, nm)) conflicts++;
        else matches.push({ no: b.no, day: b.day, isFinal, upper, lower, score: null, partial: true });
      }
    }
    if (upper && lower && !isBye(upper) && !isBye(lower)) {
      if ((b.n1 && !same(b.n1, upper)) || (b.n2 && !same(b.n2, lower))) conflicts++;
      else {
        const sc = normalizeScore(b.a, b.b, need);
        // นัดแบบ 7 เกมที่ยังแข่งอยู่ไม่ส่งเป็น "สกอร์ไม่ครบ": การ์ดในแอปให้เลือกได้แค่ผลแบบ 5 เกม กดแล้วจะได้ผลผิด
        let inc = sc ? null : incompleteLabel(b.a, b.b);
        if (long && inc !== "w/o-w/o") inc = null;
        matches.push({ no: b.no, day: b.day, isFinal, upper, lower, score: sc ? `${sc[0]}-${sc[1]}` : null, incomplete: inc });
      }
    }
    return { w, u: upper, l: lower };
  };
  // ถ้านัดก่อนหน้ายังไม่มีผลครบ 3 เซต (เช่น ถอนตัวกลางเกม/ผู้จัดกรอกตก) แต่แถวรอบถัดไปใส่ชื่อที่เป็น 1 ใน 2 ผู้เล่นของนัดก่อนหน้าไว้ชัดเจนแล้ว ให้รับชื่อนั้นไปต่อได้
  const pickSide = (feed, own) => {
    if (!feed) return null;
    if (feed.w !== null) return feed.w;
    if (own && !isBye(own) && ((feed.u && same(own, feed.u)) || (feed.l && same(own, feed.l)))) return own;
    return null;
  };
  const tops = [];
  for (const rounds of lay.panels) {
    let prev = null;
    rounds.forEach((round, ri) => {
      const winners = round.map((b, j) => {
        const upper = ri === 0 ? (b.n1 || null) : pickSide(prev[2 * j], b.n1);
        const lower = ri === 0 ? (b.n2 || null) : pickSide(prev[2 * j + 1], b.n2);
        return play(b, upper, lower, !lay.final && ri === rounds.length - 1 && round.length === 1, ri > 0,
          longFinals && ri >= rounds.length - (lay.final ? 1 : 2));
      });
      prev = winners;
    });
    tops.push(prev.length === 1 ? prev[0] : null);
  }
  if (lay.final) play(lay.final, pickSide(tops[0], lay.final.n1), pickSide(tops[1], lay.final.n2), true, true, longFinals);
  return { ok: true, matches, conflicts };
}

// นัดที่จบแล้วเท่านั้น (ใช้ในการทดสอบและตรวจกับไฟล์เก่า)
export function finishedMatches(blocks) {
  const r = bracketMatches(blocks);
  return { ...r, matches: r.matches.filter((m) => m.score !== null) };
}

// กุญแจผลแต่ละนัดของแผ่น (ทุกนัดที่มีเลขคู่) — ใช้ตรวจกับกุญแจที่แอปรู้จัก: { key } ; isFinal → "{รุ่น}-final"
export function blockKeys(event, blocks) {
  const lay = layoutBrackets(blocks);
  if (!lay) return null;
  const all = [...lay.panels.flatMap((p) => p.flat()), ...(lay.final ? [lay.final] : [])];
  return all.filter((b) => b.no !== null && b.day !== null).map((b) => `${event}-${b.day}-${b.no}`);
}
