// เปิดหน้าผลของสมาคมด้วย Chrome แล้วจับลิงก์ดาวน์โหลดที่หน้า OneDrive ฝังเองส่งมา (หลักการเดียวกับ export-excel.js)
import { isAllowedUrl } from "./allowlist.mjs";

const METADATA_URL_FRAGMENT = "/driveItem?action=EmbedView";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function downloadWorkbookBuffer(targetUrl) {
  if (!isAllowedUrl(targetUrl)) throw new Error("URL ไม่อยู่ในรายการที่อนุญาต");
  const { default: puppeteer } = await import("puppeteer");
  const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    let metadata;
    page.on("response", async (response) => {
      if (response.status() !== 200 || !response.url().includes(METADATA_URL_FRAGMENT)) return;
      try {
        const candidate = await response.json();
        if (candidate?.file?.mimeType === XLSX_MIME && candidate["@content.downloadUrl"]) metadata = candidate;
      } catch { /* ข้ามคำขอที่ไม่เกี่ยวข้อง */ }
    });
    await page.goto(targetUrl, { waitUntil: "networkidle2", timeout: 120_000 });
    const deadline = Date.now() + 30_000;
    while (!metadata && Date.now() < deadline) await new Promise((r) => setTimeout(r, 250));
    if (!metadata) throw new Error("ไม่พบลิงก์ดาวน์โหลด Excel จากหน้าเว็บ");
    const res = await fetch(metadata["@content.downloadUrl"]);
    if (!res.ok) throw new Error(`ดาวน์โหลด Excel ไม่สำเร็จ (HTTP ${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 4 || buf.subarray(0, 2).toString("hex") !== "504b") throw new Error("ข้อมูลที่ดาวน์โหลดไม่ใช่ไฟล์ Excel");
    return { buffer: buf, name: metadata.name };
  } finally {
    await browser.close();
  }
}
