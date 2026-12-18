// ตัวทำงานหลัก: วนตรวจคำขอจากหน้าเว็บทุก ~5 วินาทีเป็นเวลา RUN_MS (ค่าเริ่มต้น 290 วินาที) แล้วจบ
// GitHub Actions เริ่มรอบใหม่ทุก 5 นาที จึงมีตัวทำงานต่อเนื่องเกือบตลอดเวลา
import fs from "node:fs";
import { createFirebase } from "./firebase.mjs";
import { createHandler } from "./handler.mjs";
import { runSync } from "./run_sync.mjs";

const password = process.env.SYNC_PASSWORD;
if (!password) { console.error("ไม่พบ SYNC_PASSWORD (ตั้งเป็น GitHub Secret)"); process.exit(1); }
const mode = process.env.SYNC_MODE === "write" ? "write" : "dry-run";
const RUN_MS = Number(process.env.RUN_MS || 290_000);
const POLL_MS = Number(process.env.POLL_MS || 5_000);

const matches = JSON.parse(fs.readFileSync(new URL("../data/matches.json", import.meta.url), "utf8"));
const index = new Map(matches.map((m) => [m.key, { h1: m.h1, h2: m.h2 }]));
const fb = createFirebase();
const handler = createHandler({
  fb, password, mode, urlOverride: process.env.URL_OVERRIDE || "",
  runSync: ({ url, mode: m }) => runSync({ fb, url, mode: m, index }),
});

const end = Date.now() + RUN_MS;
await handler.ensureChallenge();
await handler.ensureVerifier();
await handler.heartbeat({ state: "idle" });
console.log(`worker เริ่มแล้ว โหมด ${mode}`);
const auto = await handler.doSync("auto");       // ซิงก์อัตโนมัติ 1 ครั้งต่อรอบ (ทุก ~5 นาที)
console.log("auto sync:", auto.message);
while (Date.now() < end) {
  try {
    await handler.heartbeat();
    await handler.pollOnce();
  } catch (e) {
    console.error("วนตรวจผิดพลาด:", e.message);
  }
  await new Promise((r) => setTimeout(r, POLL_MS));
}
console.log("worker จบรอบ");
