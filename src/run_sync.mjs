// ขั้นตอนซิงก์หนึ่งรอบ: โหลดไฟล์ → อ่าน → วางแผน → (โหมด write เท่านั้น) เขียนผล → บันทึก log
import { downloadWorkbookBuffer } from "./fetch_xlsx.mjs";
import { parseWorkbook } from "./parse.mjs";
import { planWrites } from "./plan.mjs";
import { orientMatches, orientIncomplete } from "./orient.mjs";
import { parseBrackets, syncBrackets } from "./bracket_sync.mjs";
import { buildSkipReport } from "./report.mjs";

export async function runSync({ fb, url, mode, index, now = () => Date.now(), download = downloadWorkbookBuffer, readWorkbook, parse = parseWorkbook, ko = { slots: {}, finals: [] }, roster = {}, dblIndex = new Map(), parseBr = parseBrackets }) {
  const startedAt = now();
  const { buffer, name } = await download(url);
  let workbook, sheetToRows;
  if (readWorkbook) {
    workbook = readWorkbook(buffer);
    sheetToRows = (ws) => (Array.isArray(ws) ? ws : []);
  } else {
    const XLSX = (await import("xlsx")).default;
    workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
    sheetToRows = (ws) => XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true });
  }
  const { matches: raw, incomplete: rawInc = [], draw = [], report } = parse(workbook, sheetToRows, { nowMs: startedAt });
  const { matches, nameMismatch, nameMismatches, typos } = orientMatches(raw, index);
  const scores = (await fb.get("scores")) || {};
  const plan = planWrites(matches, scores, new Set(index.keys()));
  const incomplete = orientIncomplete(rawInc, index).filter((x) => scores[x.key] === undefined || scores[x.key] === null || scores[x.key] === "");
  const written = mode === "write" ? Object.keys(plan.writes).length : 0;
  if (written > 0) await fb.patch("scores", plan.writes);
  // สายตัดเชือกเดี่ยว + ประเภทคู่ (ล้มเหลวส่วนนี้ไม่ทำให้ผลรอบกลุ่มที่เขียนไปแล้วเสียหาย — บันทึกเป็นข้อผิดพลาดแยก)
  let bracket = null, bracketError = "", parsedBr = null;
  try {
    parsedBr = parseBr(workbook, sheetToRows);
    bracket = await syncBrackets({ fb, parsed: parsedBr, ko, roster, dblIndex, write: mode === "write" });
  } catch (e) { bracketError = String(e.message || e).slice(0, 120); }
  const extra = bracket ? bracket.written : 0;
  if (written + extra > 0) {
    const parts = [`กลุ่ม ${written}`];
    if (bracket && bracket.pairsCreated) parts.push(`ลงคู่ตัดเชือก ${bracket.pairsCreated}`);
    if (bracket && bracket.advanced) parts.push(`เข้ารอบถัดไป/บาย ${bracket.advanced}`);
    if (bracket && bracket.writtenKo) parts.push(`ตัดเชือก ${bracket.writtenKo}`);
    if (bracket && bracket.writtenDbl) parts.push(`คู่ ${bracket.writtenMatches - bracket.writtenKo}`);
    await fb.put("last_audit", `ซิงก์ผลจากไฟล์ผู้จัด ${written + (bracket?.writtenMatches || 0)} นัด (${parts.join(" · ")}) (${new Date(now()).toISOString().slice(11, 16)} UTC)`);
  }
  // รายการที่ไม่ได้นำเข้า (แยกออกจาก bracket เพื่อไม่ให้ log ซ้ำ)
  const { koDraw = [], koUnrecognized = [], koUnknown = [], ...bracketLog } = bracket || {};
  const skip = buildSkipReport({
    draw, typos, index, dblIndex, koDraw, koUnrecognized, koUnknown,
    unknownGroup: matches.filter((m) => plan.unknown.includes(m.key)),
    dblDraw: parsedBr?.dblDraw, skippedSheets: parsedBr?.skipped,
    today: Number(new Date(startedAt).toLocaleString("en-US", { timeZone: "Asia/Bangkok", day: "numeric" })),
  });
  const summary = {
    at: startedAt,
    file: name || "",
    mode,
    parsed: matches.length,
    wouldWrite: Object.keys(plan.writes).length,
    written,
    same: plan.same.length,
    conflicts: plan.conflicts.slice(0, 20),
    incomplete: incomplete.slice(0, 30),
    unknown: plan.unknown.slice(0, 20),
    nameMismatch: nameMismatch.slice(0, 20),
    nameMismatches: (nameMismatches || []).slice(0, 20),
    typos: typos.slice(0, 20),
    invalid: plan.invalid.slice(0, 20),
    sheets: report.sheets.slice(0, 80),
    bracket: bracket ? bracketLog : null,
    bracketError,
    skip,
  };
  await fb.put(`sync/log/${startedAt}`, summary);
  return summary;
}
