// ตัวทำงาน: รอบเดียวจบ เริ่มจาก workflow_dispatch
//   REQ_ID  = รหัสคำขอจากปุ่มในหน้าเว็บ (มี → บันทึก URL ที่ส่งมา, ซิงก์, ตอบที่ sync/reply)
//   URL_INPUT = URL หน้าผล (ว่าง = ใช้ค่าที่บันทึกไว้ที่ sync/config); สั่งด้วยมือโดยไม่มี REQ_ID จะไม่แตะ sync/config
import fs from "node:fs";
import { createFirebase, botAccount } from "./firebase.mjs";
import { createHandler } from "./handler.mjs";
import { runSync } from "./run_sync.mjs";
import { buildDblIndex } from "./bracket_sync.mjs";

const mode = process.env.SYNC_MODE === "write" ? "write" : "dry-run";
const matches = JSON.parse(fs.readFileSync(new URL("../data/matches.json", import.meta.url), "utf8"));
const index = new Map(matches.map((m) => [m.key, { h1: m.h1, h2: m.h2 }]));
const ko = JSON.parse(fs.readFileSync(new URL("../data/ko.json", import.meta.url), "utf8"));
const roster = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(new URL("../data/roster.json", import.meta.url), "utf8"))).map(([ev, hs]) => [ev, new Set(hs)]));
const dblIndex = buildDblIndex(JSON.parse(fs.readFileSync(new URL("../data/dbl.json", import.meta.url), "utf8")));
const account = botAccount(process.env);
const fb = createFirebase({ account });
const handler = createHandler({ fb, mode, runSync: ({ url, mode: m }) => runSync({ fb, url, mode: m, index, ko, roster, dblIndex }) });

const id = process.env.REQ_ID || "";
const url = process.env.URL_INPUT || "";
console.log(`worker เริ่มแล้ว โหมด ${mode} · ${account ? "ล็อกอินบัญชีซิงก์" : "ไม่ได้ตั้งบัญชีซิงก์"} · ${id ? "คำขอจากปุ่ม" : "สั่งด้วยมือ"}`);
const r = id ? await handler.runRequested({ id, url }) : await handler.doSync("manual", url || undefined);
console.log(r.message);
process.exitCode = r.ok ? 0 : 1;
