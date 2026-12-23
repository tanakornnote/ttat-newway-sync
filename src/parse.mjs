// ตัวอ่านแผ่นงานตารางแข่ง (เฟส 2 — รูปแบบจากแม่แบบของสมาคม ตรวจกับไฟล์ Ambassador Cup 2026)
// แผ่นตารางมีหัวคอลัมน์: Date, Time, No., Event, Round, Group, Table, Name Player 1, Team 1, Result, ..., Name Player 2, Team 2
//   Result ของผู้เล่นคนที่ 1 อยู่คอลัมน์ J (index 9), ของผู้เล่นคนที่ 2 อยู่คอลัมน์ N (index 13)
// คืน matches: [{ key, score, p1, p2 }] เฉพาะนัดที่จบแล้วเท่านั้น (ฝั่งใดฝั่งหนึ่งได้ 3 เกม อีกฝั่ง 0-2)
// score เป็นมุมมองผู้เล่นคนที่ 1 ตามไฟล์ (orient.mjs จะกลับด้านให้ตรงกับนัดในระบบ)
const COL = { no: 2, event: 3, round: 4, group: 5, p1: 7, res1: 9, res2: 13, p2: 14 };

const isWo = (v) => typeof v === "string" && /^w\/?o\.?$/i.test(v.trim());

export function normalizeScore(a, b) {
  if (Number.isInteger(a) && Number.isInteger(b) && ((a === 3 && b >= 0 && b <= 2) || (b === 3 && a >= 0 && a <= 2))) {
    return [a, b];
  }
  if (a === 3 && isWo(b)) return [3, 0];
  if (b === 3 && isWo(a)) return [0, 3];
  return null;
}

export function isFinished(a, b) {
  return normalizeScore(a, b) !== null;
}

export function parseScheduleRows(rows) {
  const out = [];
  let inTable = false;
  for (const r of rows) {
    if (!inTable) { if (String(r[0]).trim() === "Date" && String(r[2]).trim().startsWith("No")) inTable = true; continue; }
    const no = r[COL.no], event = String(r[COL.event] ?? "").trim(), group = r[COL.group];
    if (typeof no !== "number" || !event || typeof group !== "number" || !/^R:\d+$/.test(String(r[COL.round]).trim())) continue;
    const sc = normalizeScore(r[COL.res1], r[COL.res2]);
    if (!sc) continue;
    out.push({ key: `${event}-G${group}-M${no}`, score: `${sc[0]}-${sc[1]}`, p1: String(r[COL.p1] ?? ""), p2: String(r[COL.p2] ?? "") });
  }
  return out;
}

export function parseWorkbook(workbook, sheetToRows) {
  const sheets = workbook.SheetNames.map((name) => ({ name, range: workbook.Sheets[name]?.["!ref"] || "" }));
  const matches = [];
  for (const name of workbook.SheetNames) {
    if (/point|\sf$/i.test(name)) continue;               // ข้ามแผ่นสรุปคะแนน (Point) และสายตัดเชือก (F)
    const rows = sheetToRows(workbook.Sheets[name]);
    matches.push(...parseScheduleRows(rows));
  }
  return { matches, report: { sheets } };
}
