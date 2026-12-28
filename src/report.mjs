// รายงาน "ไฟล์มี แต่แอปไม่ได้รับ" + สายที่ผู้จัดเปลี่ยน — เก็บเฉพาะกุญแจนัด แฮชชื่อ และสกอร์ (repo/ฐานข้อมูลสาธารณะ ไม่มีชื่อ)
import { orientMatches } from "./orient.mjs";
import { incompleteLabel, normalizeScore } from "./parse.mjs";
import { pairHash, foldHash } from "./bracket.mjs";

const MAX_ITEMS = 300;
const DRAW = new Set(["group-draw", "dbl-draw", "ko-draw", "ko-unrecognized"]);   // เหตุที่แปลว่าสายในไฟล์ต่างจากแอป
const splitPair = (label) => String(label || "").split(":").map((s) => s.trim()).filter(Boolean);

// draw/typos/unknownGroup = รอบแบ่งกลุ่ม ; dblDraw = ประเภทคู่รอบแรกทุกช่องที่มีชื่อ ; ko* = จากสายตัดเชือก ; today = วันที่ของเดือน (เวลาไทย)
export function buildSkipReport({ draw = [], typos = [], unknownGroup = [], index, dblDraw = [], dblIndex = new Map(), koDraw = [], koUnrecognized = [], koUnknown = [], skippedSheets = [], today }) {
  const items = [];
  const changed = new Set(orientMatches(draw.map((d) => ({ key: d.key, score: "0-0", p1: d.p1, p2: d.p2 })), index).nameMismatch);
  for (const d of draw) if (changed.delete(d.key)) items.push({ reason: "group-draw", key: d.key, h: [foldHash(d.p1), foldHash(d.p2)] });
  for (const key of typos) items.push({ reason: "group-typo", key });
  for (const u of unknownGroup) items.push({ reason: "group-unknown", key: u.key, file: u.score });

  for (const m of dblDraw) {
    const up = splitPair(m.upper), lo = splitPair(m.lower);
    const at = { event: m.event, no: m.no, day: m.day };
    const score = normalizeScore(m.a, m.b);
    if (up.length !== 2 || lo.length !== 2) {                         // บาย / ยังไม่รู้คู่
      const stray = !/^BYE$/i.test(m.upper) && !/^BYE$/i.test(m.lower) && (incompleteLabel(m.a, m.b) || (score && `${score[0]}-${score[1]}`));
      if (stray) items.push({ reason: "dbl-unfinished", ...at, file: stray });   // ไฟล์ลงสกอร์ทั้งที่คู่ยังว่าง
      continue;
    }
    const cands = dblIndex.get(`${m.event}|${m.no}|${m.day}`);
    if (!cands) { if (score) items.push({ reason: "dbl-unknown", ...at, file: `${score[0]}-${score[1]}` }); continue; }
    if (![up, lo].every((p) => cands.some((c) => c.h === pairHash(p)))) { items.push({ reason: "dbl-draw", ...at, h: [up.map(foldHash), lo.map(foldHash)] }); continue; }
    if (score) continue;
    const partial = incompleteLabel(m.a, m.b);
    if (partial) items.push({ reason: "dbl-unfinished", ...at, file: partial });
    else if (today > m.day) items.push({ reason: "dbl-noscore", ...at });
  }

  for (const key of koDraw) items.push({ reason: "ko-draw", key });
  for (const key of koUnrecognized) items.push({ reason: "ko-unrecognized", key });
  for (const u of koUnknown) if (u.score) items.push({ reason: "ko-unknown", key: u.key, file: u.score });
  for (const name of skippedSheets) items.push({ reason: "sheet", key: name });
  return { items: items.slice(0, MAX_ITEMS), total: items.length, draw: items.filter((x) => DRAW.has(x.reason)).length };
}
