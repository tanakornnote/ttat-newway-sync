// ตัวอ่านแผ่นงาน — เฟส 1: ยังไม่รู้รูปแบบไฟล์ KING CUP จึงรายงานโครงสร้างแผ่นงานอย่างเดียว (matches = [])
// เฟส 2: เมื่อมีไฟล์จริง ให้เติม parseGroupScores(...) แล้วคืน matches: [{ key, score }]
export function parseWorkbook(workbook) {
  const sheets = workbook.SheetNames.map((name) => {
    const ref = workbook.Sheets[name]?.["!ref"] || "";
    return { name, range: ref };
  });
  return { matches: [], report: { sheets } };
}
