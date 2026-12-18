// ขั้นตอนซิงก์หนึ่งรอบ: โหลดไฟล์ → อ่าน → วางแผน → (โหมด write เท่านั้น) เขียนผล → บันทึก log
import { downloadWorkbookBuffer } from "./fetch_xlsx.mjs";
import { parseWorkbook } from "./parse.mjs";
import { planWrites } from "./plan.mjs";

export async function runSync({ fb, url, mode, validKeys, now = () => Date.now(), download = downloadWorkbookBuffer, readWorkbook, parse = parseWorkbook }) {
  const startedAt = now();
  const { buffer, name } = await download(url);
  const XLSX = readWorkbook ? null : (await import("xlsx")).default;
  const workbook = readWorkbook ? readWorkbook(buffer) : XLSX.read(buffer, { type: "buffer", cellDates: true });
  const { matches, report } = parse(workbook);
  const scores = (await fb.get("scores")) || {};
  const plan = planWrites(matches, scores, validKeys);
  const written = mode === "write" ? Object.keys(plan.writes).length : 0;
  if (written > 0) {
    await fb.patch("scores", plan.writes);
    await fb.put("last_audit", `ซิงก์ผลจากไฟล์ผู้จัด ${written} นัด (${new Date(now()).toISOString().slice(11, 16)} UTC)`);
  }
  const summary = {
    at: startedAt,
    file: name || "",
    mode,
    parsed: matches.length,
    wouldWrite: Object.keys(plan.writes).length,
    written,
    same: plan.same.length,
    conflicts: plan.conflicts.slice(0, 20),
    unknown: plan.unknown.slice(0, 20),
    invalid: plan.invalid.slice(0, 20),
    sheets: report.sheets.slice(0, 80),
  };
  await fb.put(`sync/log/${startedAt}`, summary);
  return summary;
}
