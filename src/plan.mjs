// วางแผนการเขียนผล: เขียนเฉพาะนัดที่ "ยังไม่มีผล", ผลที่ต่างจากในระบบ = ข้อขัดแย้ง (ไม่เขียนทับ)
// parsed: [{ key: "B17-G22-M22", score: "3-1" }]  (score มุมมองผู้เล่นคนแรกของนัด ตรงกับกฎ Firebase ^[0-3]-[0-3]$)
const SCORE_RE = /^[0-3]-[0-3]$/;

export function planWrites(parsed, currentScores, validKeys) {
  const writes = {};
  const same = [];
  const conflicts = [];
  const unknown = [];
  const invalid = [];
  for (const { key, score } of parsed) {
    if (!validKeys.has(key)) { unknown.push(key); continue; }
    if (!SCORE_RE.test(String(score))) { invalid.push({ key, score }); continue; }
    const cur = currentScores?.[key];
    if (cur === undefined || cur === null || cur === "") writes[key] = score;
    else if (cur === score) same.push(key);
    else conflicts.push({ key, system: cur, file: score });
  }
  return { writes, same, conflicts, unknown, invalid };
}
