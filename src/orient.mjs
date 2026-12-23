// จัดทิศทางสกอร์ให้ตรงกับนัดในระบบ: ไฟล์ผู้จัดอาจสลับผู้เล่นคนที่ 1/2 เทียบกับโปรแกรม
// index: Map key -> { h1, h2 } (แฮชชื่อ ดู names.mjs); matches: [{ key, score, p1?, p2? }]
import { nameHash } from "./names.mjs";

export function orientMatches(matches, index) {
  const out = [];
  const nameMismatch = [];
  const nameMismatches = [];
  const flip = (s) => String(s).split("-").reverse().join("-");
  for (const m of matches) {
    const ent = index.get(m.key);
    if (!ent || m.p1 === undefined || !ent.h1) { out.push({ key: m.key, score: m.score }); continue; }
    const a = nameHash(m.p1), b = nameHash(m.p2);
    if (a === ent.h1 && b === ent.h2) out.push({ key: m.key, score: m.score });
    else if (a === ent.h2 && b === ent.h1) out.push({ key: m.key, score: flip(m.score) });
    else {
      nameMismatch.push(m.key);
      // ถ้าตรงอย่างน้อย 1 ฝั่ง รู้ทิศทางสกอร์ของไฟล์โดยไม่ต้องเก็บชื่อใดๆ ลง log
      let file = "";
      if (a === ent.h1 || b === ent.h2) file = m.score;
      else if (a === ent.h2 || b === ent.h1) file = flip(m.score);
      nameMismatches.push({ key: m.key, file });
    }
  }
  return { matches: out, nameMismatch, nameMismatches };
}
