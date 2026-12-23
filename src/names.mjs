// ชื่อนักกีฬาเทียบกันด้วยแฮชสั้น ๆ (repo เป็นสาธารณะ จึงไม่เก็บชื่อจริงในไฟล์ข้อมูล)
// ต้องตรงกับ tools/export_matches.py ทุกประการ: ตัดช่องว่าง/อักขระความกว้างศูนย์, ำ→า, ตัวพิมพ์เล็ก, SHA-256 8 ตัวแรก
import { createHash } from "node:crypto";

export function normalizeName(s) {
  return String(s ?? "").normalize("NFC").replace(/\u0e4d\u0e32/g, "\u0e33").replace(/[\s\u200b-\u200d\ufeff]+/g, "").replace(/ำ/g, "า").toLowerCase();
}
export function nameHash(s) {
  return createHash("sha256").update(normalizeName(s), "utf8").digest("hex").slice(0, 8);
}
