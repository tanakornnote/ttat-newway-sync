// จัดทิศทางสกอร์ให้ตรงกับนัดในระบบ: ไฟล์ผู้จัดอาจสลับผู้เล่นคนที่ 1/2 เทียบกับโปรแกรม
// index: Map key -> { h1, h2 } (แฮชชื่อ ดู names.mjs); matches: [{ key, score, p1?, p2? }]
import { nameHash, normalizeName } from "./names.mjs";

// ตัวอักษรที่ใช้ลองแก้การสะกดผิด 1 ตัว (ไทย + อังกฤษ)
const LETTERS = [..."abcdefghijklmnopqrstuvwxyz", ...Array.from({ length: 0x0e4e - 0x0e01 + 1 }, (_, i) => String.fromCharCode(0x0e01 + i))];
const MIN_TYPO_LENGTH = 10;   // ชื่อสั้นมากต่างกันตัวเดียวอาจเป็นคนละคน

// name สะกดต่างจากเจ้าของแฮชตัวเดียวหรือไม่ (เปลี่ยน/ขาด/เกิน) : เรามีแค่แฮช จึงลองแก้ทีละตำแหน่งแล้วเทียบ
function oneLetterOff(name, hash) {
  const s = [...normalizeName(name)];
  if (s.length < MIN_TYPO_LENGTH) return false;
  const hit = (before, mid, from) => nameHash(before + mid + s.slice(from).join("")) === hash;
  for (let i = 0; i <= s.length; i++) {
    const before = s.slice(0, i).join("");
    if (i < s.length && hit(before, "", i + 1)) return true;
    for (const c of LETTERS) if (hit(before, c, i) || (i < s.length && hit(before, c, i + 1))) return true;
  }
  return false;
}

export function orientMatches(matches, index) {
  const out = [];
  const nameMismatch = [];
  const nameMismatches = [];
  const typos = [];
  const flip = (s) => String(s).split("-").reverse().join("-");
  for (const m of matches) {
    const ent = index.get(m.key);
    if (!ent || m.p1 === undefined || !ent.h1) { out.push({ key: m.key, score: m.score }); continue; }
    const a = nameHash(m.p1), b = nameHash(m.p2);
    if (a === ent.h1 && b === ent.h2) out.push({ key: m.key, score: m.score });
    else if (a === ent.h2 && b === ent.h1) out.push({ key: m.key, score: flip(m.score) });
    // ฝั่งหนึ่งตรงเป๊ะ อีกฝั่งสะกดต่างตัวเดียว = คนเดิม (บันทึกไว้ให้ตรวจ)
    else if ((a === ent.h1 && oneLetterOff(m.p2, ent.h2)) || (b === ent.h2 && oneLetterOff(m.p1, ent.h1))) { out.push({ key: m.key, score: m.score }); typos.push(m.key); }
    else if ((a === ent.h2 && oneLetterOff(m.p2, ent.h1)) || (b === ent.h1 && oneLetterOff(m.p1, ent.h2))) { out.push({ key: m.key, score: flip(m.score) }); typos.push(m.key); }
    else {
      nameMismatch.push(m.key);
      // ถ้าตรงอย่างน้อย 1 ฝั่ง รู้ทิศทางสกอร์ของไฟล์โดยไม่ต้องเก็บชื่อใดๆ ลง log
      let file = "";
      if (a === ent.h1 || b === ent.h2) file = m.score;
      else if (a === ent.h2 || b === ent.h1) file = flip(m.score);
      nameMismatches.push({ key: m.key, file });
    }
  }
  return { matches: out, nameMismatch, nameMismatches, typos };
}

// จัดทิศทางสกอร์ไม่ครบ (เช่น 0-1, 2-1, w/o-w/o) ให้ตรงกับลำดับผู้เล่นในแอป — คืนเฉพาะ { key, file } ไม่มีชื่อ
export function orientIncomplete(items, index) {
  const flip = (s) => /^\d+-\d+$/.test(String(s)) ? String(s).split("-").reverse().join("-") : String(s);
  const out = [];
  for (const m of (items || [])) {
    const ent = index.get(m.key);
    if (!ent) continue;
    let file = m.file;
    if (m.p1 !== undefined && ent.h1) {
      const a = nameHash(m.p1), b = nameHash(m.p2);
      if ((a === ent.h2 && b === ent.h1) || (a !== ent.h1 && b !== ent.h2 && (a === ent.h2 || b === ent.h1))) file = flip(file);
    }
    out.push({ key: m.key, file });
  }
  return out;
}
