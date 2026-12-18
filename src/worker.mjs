// ตัวทำงาน: รอบเดียวจบ (เริ่มจากการกดปุ่ม Sync ในหน้าเว็บที่สั่ง workflow_dispatch)
// 1) ประกาศ challenge/verifier  2) จัดการคำขอที่ค้างอยู่  3) ถ้าสั่งรันด้วยมือพร้อม URL ทดสอบ → ซิงก์ครั้งเดียว
import fs from "node:fs";
import { createFirebase } from "./firebase.mjs";
import { createHandler } from "./handler.mjs";
import { runSync } from "./run_sync.mjs";

const password = process.env.SYNC_PASSWORD;
if (!password) { console.error("ไม่พบ SYNC_PASSWORD (ตั้งเป็น GitHub Secret)"); process.exit(1); }
const mode = process.env.SYNC_MODE === "write" ? "write" : "dry-run";

const matches = JSON.parse(fs.readFileSync(new URL("../data/matches.json", import.meta.url), "utf8"));
const index = new Map(matches.map((m) => [m.key, { h1: m.h1, h2: m.h2 }]));
const fb = createFirebase();
const urlOverride = process.env.URL_OVERRIDE || "";
const handler = createHandler({ fb, password, mode, urlOverride, runSync: ({ url, mode: m }) => runSync({ fb, url, mode: m, index }) });

await handler.ensureChallenge();
await handler.ensureVerifier();
console.log(`worker เริ่มแล้ว โหมด ${mode}`);
const handled = await handler.pollOnce();
console.log(handled ? "จัดการคำขอจากหน้าเว็บแล้ว" : "ไม่มีคำขอค้างอยู่");
if (!handled && urlOverride) {
  const r = await handler.doSync("manual");
  console.log("ซิงก์ทดสอบ:", r.message);
}
