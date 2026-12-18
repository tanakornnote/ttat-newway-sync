// ตั้ง/เปลี่ยนโทเค็น GitHub ที่หน้าเว็บใช้สั่งรัน workflow — รันในเครื่องของเจ้าของระบบ
//   node tools/set-token.mjs
// ถามโทเค็นและรหัสผ่านแบบซ่อนตัวอักษร (ไม่แสดง ไม่เก็บใน history) เข้ารหัสด้วยรหัสผ่านก่อนส่งขึ้น Firebase
// รหัสผ่านต้องตรงกับ GitHub Secret SYNC_PASSWORD (สคริปต์เทียบกับ sync/verifier ให้) และต้องรันใหม่ทุกครั้งที่เปลี่ยนรหัสผ่าน
import { createFirebase } from "../src/firebase.mjs";
import { verifyProof } from "../src/auth.mjs";
import { encryptToken } from "../src/tokenbox.mjs";

function askHidden(label) {
  return new Promise((resolve) => {
    process.stdout.write(label);
    const stdin = process.stdin;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let buf = "";
    const onData = (ch) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n" || c === "\u0004") { stdin.setRawMode?.(false); stdin.pause(); stdin.off("data", onData); process.stdout.write("\n"); return resolve(buf); }
        if (c === "\u0003") { process.stdout.write("\n"); process.exit(130); }
        if (c === "\u007f" || c === "\b") buf = buf.slice(0, -1); else buf += c;
      }
    };
    stdin.on("data", onData);
  });
}

const fb = createFirebase();
const verifier = await fb.get("sync/verifier");
if (!verifier?.salt) { console.error("ยังไม่มี sync/verifier — ให้ตัวทำงานรันอย่างน้อย 1 รอบก่อน (gh workflow run sync.yml)"); process.exit(1); }
const token = (await askHidden("โทเค็น GitHub (fine-grained, สิทธิ์ Actions: write เฉพาะ repo นี้): ")).trim();
const password = await askHidden("รหัสผ่าน (เหมือน SYNC_PASSWORD): ");
if (!token || !password) { console.error("ต้องใส่ทั้งสองอย่าง"); process.exit(1); }
if (!verifyProof(password, verifier.salt, verifier.hash)) { console.error("รหัสผ่านไม่ตรงกับ SYNC_PASSWORD — ยกเลิก"); process.exit(1); }
await fb.put("sync/token", await encryptToken(password, token));
console.log("บันทึกโทเค็นที่เข้ารหัสแล้ว ✓ (หน้าเว็บจะถอดรหัสได้ก็ต่อเมื่อใส่รหัสผ่านเฟืองถูกต้อง)");
