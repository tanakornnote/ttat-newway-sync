// ตัวอ่านแผ่นงานตารางแข่ง (เฟส 2 — รูปแบบจากแม่แบบของสมาคม ตรวจกับไฟล์ Ambassador Cup 2026)
// แผ่นตารางมีหัวคอลัมน์: Date, Time, No., Event, Round, Group, Table, Name Player 1, Team 1, Result, ..., Name Player 2, Team 2
//   Result ของผู้เล่นคนที่ 1 อยู่คอลัมน์ J (index 9), ของผู้เล่นคนที่ 2 อยู่คอลัมน์ N (index 13)
// คืน matches: [{ key, score, p1, p2 }] เฉพาะนัดที่จบแล้วเท่านั้น (ฝั่งใดฝั่งหนึ่งได้ 3 เกม อีกฝั่ง 0-2)
// score เป็นมุมมองผู้เล่นคนที่ 1 ตามไฟล์ (orient.mjs จะกลับด้านให้ตรงกับนัดในระบบ)
const COL = { no: 2, event: 3, round: 4, group: 5, p1: 7, res1: 9, res2: 13, p2: 14 };

const isWo = (v) => typeof v === "string" && /^w\/?o\.?$/i.test(v.trim());

// need = จำนวนเกมที่ต้องชนะ (3 = แบบ 5 เกม ; 4 = แบบ 7 เกม รอบรอง/ชิงเดี่ยวทั่วไป) ; ชนะบายรับทั้ง 3 และ need
export function normalizeScore(a, b, need = 3) {
  if (Number.isInteger(a) && Number.isInteger(b) && ((a === need && b >= 0 && b < need) || (b === need && a >= 0 && a < need))) {
    return [a, b];
  }
  if ((a === 3 || a === need) && isWo(b)) return [a, 0];
  if ((b === 3 || b === need) && isWo(a)) return [0, b];
  return null;
}

// ตรวจนัดที่ยังไม่จบครบ 3 เซต แต่มีข้อมูลผิดปกติควรให้ผู้ดูแลตรวจ: w/o ทั้งคู่, สกอร์ค้าง (เช่น 0-1, 1-2, 2-1) หรือ 0-0 ที่เลยวันแข่งไปแล้ว
export function incompleteLabel(a, b, excelSerial, nowMs) {
  if (isWo(a) && isWo(b)) return "w/o-w/o";
  if (Number.isInteger(a) && Number.isInteger(b) && (a > 0 || b > 0) && Math.max(a, b) < 3) return `${a}-${b}`;
  if (a === 0 && b === 0 && typeof excelSerial === "number" && excelSerial > 40000 && excelSerial < 60000 && nowMs) {
    const dayEndUtc = Date.UTC(1899, 11, 30) + (Math.floor(excelSerial) + 1) * 86400000 - 7 * 3600000;
    if (nowMs > dayEndUtc) return "0-0";
  }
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

export function parseScheduleIncomplete(rows, nowMs) {
  const out = [];
  let inTable = false;
  for (const r of rows) {
    if (!inTable) { if (String(r[0]).trim() === "Date" && String(r[2]).trim().startsWith("No")) inTable = true; continue; }
    const no = r[COL.no], event = String(r[COL.event] ?? "").trim(), group = r[COL.group];
    if (typeof no !== "number" || !event || typeof group !== "number" || !/^R:\d+$/.test(String(r[COL.round]).trim())) continue;
    if (normalizeScore(r[COL.res1], r[COL.res2])) continue;
    const file = incompleteLabel(r[COL.res1], r[COL.res2], r[0], nowMs);
    if (!file) continue;
    out.push({ key: `${event}-G${group}-M${no}`, file, p1: String(r[COL.p1] ?? ""), p2: String(r[COL.p2] ?? "") });
  }
  return out;
}

// ทุกนัดรอบแบ่งกลุ่มที่มีชื่อครบ ไม่ว่าแข่งแล้วหรือยัง (ใช้จับสายที่ผู้จัดเปลี่ยน)
export function parseScheduleDraw(rows) {
  const out = [];
  let inTable = false;
  for (const r of rows) {
    if (!inTable) { if (String(r[0]).trim() === "Date" && String(r[2]).trim().startsWith("No")) inTable = true; continue; }
    const no = r[COL.no], event = String(r[COL.event] ?? "").trim(), group = r[COL.group];
    if (typeof no !== "number" || !event || typeof group !== "number" || !/^R:\d+$/.test(String(r[COL.round]).trim())) continue;
    const p1 = String(r[COL.p1] ?? "").trim(), p2 = String(r[COL.p2] ?? "").trim();
    if (p1 && p2) out.push({ key: `${event}-G${group}-M${no}`, p1, p2 });
  }
  return out;
}

export function parseWorkbook(workbook, sheetToRows, { nowMs } = {}) {
  const sheets = workbook.SheetNames.map((name) => ({ name, range: workbook.Sheets[name]?.["!ref"] || "" }));
  const matches = [];
  const incomplete = [];
  const draw = [];
  for (const name of workbook.SheetNames) {
    if (/point|\sf$/i.test(name)) continue;               // ข้ามแผ่นสรุปคะแนน (Point) และสายตัดเชือก (F)
    const rows = sheetToRows(workbook.Sheets[name]);
    matches.push(...parseScheduleRows(rows));
    incomplete.push(...parseScheduleIncomplete(rows, nowMs));
    draw.push(...parseScheduleDraw(rows));
  }
  return { matches, incomplete, draw, report: { sheets } };
}
