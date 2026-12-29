# ttat-newway-sync

ตัวทำงานซิงก์ผลแข่ง KING CUP 2026 จากไฟล์ Excel ของสมาคม เข้า Firebase ของหน้าเว็บ NEWWAY SPORT (repo สาธารณะ: ไม่เก็บชื่อนักกีฬา มีแต่ hash ของชื่อใน `data/matches.json`)

- **ไม่มี schedule และไม่มีตัวทำงานเปิดค้าง** workflow `sync.yml` เป็น `workflow_dispatch` อย่างเดียว ทำงานรอบเดียวจบ (~1 นาที)
- คนกดปุ่ม Sync ในหน้าเว็บ (เฟือง ⚙️) → เกตเวย์ **Netlify Function** (repo `ttat-newway-app`, `netlify/functions/sync.mjs`) ตรวจรหัสผ่านและจำกัด 1 ครั้งต่อ 5 นาที
  แล้วสั่ง workflow นี้ด้วยโทเค็นที่อยู่ใน environment variable ของ Netlify (โทเค็น/รหัสผ่านไม่อยู่ใน Firebase หรือในเบราว์เซอร์)
- inputs: `url` (URL หน้าผลของสมาคม ว่าง = ใช้ค่าที่บันทึกไว้ที่ Firebase `sync/config`), `req_id` (รหัสคำขอ หน้าเว็บรอผลที่ `sync/reply` ตามรหัสนี้)
- ผู้ที่สั่ง workflow ได้มีแค่ผู้ถือโทเค็นของ repo นี้ จึงไม่ต้องตรวจรหัสผ่านซ้ำในตัวทำงาน; URL ต้องผ่านรายการอนุญาต (https, `ttatregister.github.io`)
- โหมดเริ่มต้นคือ **dry-run** (ยังไม่เขียนผลลง `scores/`) ตั้งตัวแปร repo `SYNC_MODE=write` เพื่อเปิดเขียนจริง (เขียนเฉพาะนัดที่ว่าง ผลที่ขัดกันไม่ถูกเขียนทับ)

## ตั้งค่า
1. โทเค็น GitHub (fine-grained, Actions: Read and write เฉพาะ repo นี้) และรหัสผ่านเฟือง ตั้งเป็น environment variable `GITHUB_TOKEN` และ `SYNC_PASSWORD` ใน Netlify (Site configuration → Environment variables, scope: Functions, ติ๊ก "contains secret values")
2. ทดลองสั่งด้วยมือ: `gh workflow run sync.yml --repo tanakornnote/ttat-newway-sync -f url=https://ttatregister.github.io/result/Ambassador-Cup-2026.html`
3. เปิดโหมดเขียนจริงภายหลัง: `gh variable set SYNC_MODE --body write --repo tanakornnote/ttat-newway-sync`

## บัญชีของตัวซิงก์ (จำเป็นเมื่อใช้กฎล็อกการเขียน)
1. Firebase console → Authentication → Users → Add user (อีเมลและรหัสผ่านใช้เฉพาะตัวซิงก์) แล้วคัดลอก User UID
2. Realtime Database → Data: เพิ่ม `people/bots/{UID}` = `true` (ชนิด boolean)
3. ตั้ง GitHub Secrets (พิมพ์ค่าตอนคำสั่งถาม อย่าใส่ในคำสั่ง)
   - `gh secret set FIREBASE_BOT_EMAIL --repo tanakornnote/ttat-newway-sync`
   - `gh secret set FIREBASE_BOT_PASSWORD --repo tanakornnote/ttat-newway-sync`

ไม่ตั้งสองค่านี้ ตัวซิงก์จะทำงานแบบไม่ล็อกอิน ซึ่งกฎล็อกจะปฏิเสธการเขียน

## ทดสอบ
`npm test` (ไม่ต้องติดตั้ง puppeteer/xlsx)

## ข้อมูลนัด
`data/matches.json` สร้างจาก `project_files/kingcup/tools/export_matches.py`
