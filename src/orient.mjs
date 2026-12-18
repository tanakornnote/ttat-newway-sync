// จัดทิศทางสกอร์ให้ตรงกับนัดในระบบ: ไฟล์ผู้จัดอาจสลับผู้เล่นคนที่ 1/2 เทียบกับโปรแกรม
// index: Map key -> { h1, h2 } (แฮชชื่อ ดู names.mjs); matches: [{ key, score, p1?, p2? }]
import { nameHash } from "./names.mjs";

export function orientMatches(matches, index) {
  const out = [];
  const nameMismatch = [];
  for (const m of matches) {
    const ent = index.get(m.key);
    if (!ent || m.p1 === undefined || !ent.h1) { out.push({ key: m.key, score: m.score }); continue; }
    const a = nameHash(m.p1), b = nameHash(m.p2);
    if (a === ent.h1 && b === ent.h2) out.push({ key: m.key, score: m.score });
    else if (a === ent.h2 && b === ent.h1) out.push({ key: m.key, score: m.score.split("-").reverse().join("-") });
    else nameMismatch.push(m.key);
  }
  return { matches: out, nameMismatch };
}
