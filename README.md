# ttat-newway-sync

ตัวทำงานซิงก์ผลแข่ง KING CUP 2026 จากไฟล์ Excel ของสมาคม เข้า Firebase ของ NEWWAY SPORT Tracker

- ทำงานบน GitHub Actions (`.github/workflows/sync.yml`) ทุก 5 นาที แต่ละรอบวนตรวจคำขอจากหน้าเว็บทุก ~5 วินาที
- หน้าเว็บ (ปุ่มเฟือง ⚙️) ส่งคำขอผ่าน Firebase `ambassador2026/sync/*` พร้อม proof ของรหัสผ่านที่ใช้ได้ครั้งเดียว
- โหมดเริ่มต้นคือ **dry-run** (ยังไม่เขียนผลลง `scores/`) ตั้งตัวแปร repo `SYNC_MODE=write` เมื่อ parser พร้อม

## ตั้งค่า
1. ตั้งรหัสผ่านเป็น secret (พิมพ์รหัสเองที่คำสั่ง ไม่ต้องใส่ในแชตหรือไฟล์):
   `gh secret set SYNC_PASSWORD --repo tanakornnote/ttat-newway-sync`
2. สั่งรันครั้งแรก: `gh workflow run sync.yml --repo tanakornnote/ttat-newway-sync`
3. เปิดโหมดเขียนจริงภายหลัง: `gh variable set SYNC_MODE --body write --repo tanakornnote/ttat-newway-sync`

## ทดสอบ
`npm test` (ไม่ต้องติดตั้ง puppeteer/xlsx)

## ข้อมูลนัด
`data/matches.json` สร้างจาก `project_files/kingcup/tools/export_matches.py`
