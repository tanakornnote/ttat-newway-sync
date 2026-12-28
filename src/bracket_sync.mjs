// ซิงก์สายตัดเชือกเดี่ยวและประเภทคู่จากไฟล์ผู้จัด (ต่อจากรอบแบ่งกลุ่มใน run_sync.mjs)
//   เดี่ยว: อ่านแผ่น "<รุ่น> F" / "<รุ่น> 1 ST" / "<รุ่น> QF n ST" → ทุกนัดที่รู้คู่ครบ → กุญแจ {รุ่น}-{วัน}-{เลขคู่} (นัดชิง = {รุ่น}-final)
//          1) ถ้าในระบบยังไม่มีคู่ → ลงคู่ให้ (p1=ผู้เล่นบน, p2=ผู้เล่นล่าง + วัน/เวลา/เลขคู่จากช่องตาราง เหมือนตัวเลือกคู่ในแอป)
//             เฉพาะเมื่อทั้งสองชื่ออยู่ในทะเบียนนักกีฬาของรุ่น (เทียบด้วยแฮช) — ชื่อแปลก/ยังเป็นข้อความแทน = ข้าม
//          2) ถ้ามีคู่อยู่แล้ว (ลงด้วยมือ) → ตรวจว่าตรงกับไฟล์ (สลับฝั่งได้) ไม่ตรง = ไม่แตะ; ลงให้ครบถ้าขาดฝั่งเดียว
//          3) นัดที่จบแล้ว → เขียนคะแนน (กลับด้านตาม p1/p2) เฉพาะที่ยังไม่มีผล
//   คู่:   อ่านแผ่นประเภทคู่ → ชื่อคู่ "ก : ข" → แฮชของคู่ (เรียงชื่อ) → จับกับ data/dbl.json → กุญแจ DBL-{คู่}-{เลขคู่} ของทั้งสองคู่
// ทุกกรณีที่ไม่แน่ใจ = ข้ามและนับรายงาน ไม่เดา; ไม่เขียนทับคู่หรือผลที่มีอยู่แล้ว; รายงานมีแต่ตัวเลขและกุญแจ ไม่มีชื่อ
import { readBlocks, layoutBrackets, bracketMatches, pairHash, foldHash, cleanName } from "./bracket.mjs";
import { normalizeScore } from "./parse.mjs";

const KO_SHEET = /^(B9|G9|B11|G11|B13|G13|B15|G15|B17|G17|B19|G19|MS|WS) (F|1 ST|QF \d ST)$/;
export const DBL_SHEETS = { "BD12-15": "BD1215", "GD12-15": "GD1215", "BD16-19": "BD1619", "GD16-19": "GD1619", MD: "MD", WD: "WD", XD: "XD", BD11: "BD11", GD11: "GD11" };

// คืน { ko: [{key,upper,lower,score}], dbl: [{event,no,day,upper,lower,a,b}], skipped: [ชื่อแผ่น], layoutConflicts }
export function parseBrackets(workbook, sheetToRows) {
  const ko = [], dbl = [], dblDraw = [], skipped = [];
  let layoutConflicts = 0;
  for (const name of workbook.SheetNames) {
    const k = KO_SHEET.exec(name);
    if (k) {
      // เดี่ยวทั่วไป (MS/WS) รอบรองและชิงในแผ่น F เล่นแบบชนะ 4 เกม
      const longFinals = (k[1] === "MS" || k[1] === "WS") && k[2] === "F";
      const r = bracketMatches(readBlocks(sheetToRows(workbook.Sheets[name])), { longFinals });
      if (!r.ok) { skipped.push(name); continue; }
      layoutConflicts += r.conflicts;
      for (const m of r.matches) {
        const key = m.isFinal ? `${k[1]}-final` : (m.no !== null && m.day !== null ? `${k[1]}-${m.day}-${m.no}` : null);
        if (key) ko.push({ key, event: k[1], isFinal: m.isFinal, upper: m.upper, lower: m.lower, score: m.score, incomplete: m.incomplete || null });
      }
      continue;
    }
    const code = DBL_SHEETS[name];
    if (code) {
      const blocks = readBlocks(sheetToRows(workbook.Sheets[name]));
      const lay = layoutBrackets(blocks);
      // ประเภทคู่ 2 รอบ (เช่น BD12-15, MD, XD): รอบแรก (panel ก่อนสุดท้าย) เข้า orientDbl ; รอบสอง (panel สุดท้าย) เข้า planKo
      // ประเภทคู่สายเดี่ยว 1 รอบ (เช่น WD, GD12-15, GD16-19): ทั้งแผ่นเข้า planKo โดยตรง
      const dblBlocks = lay && lay.panels.length >= 2 ? lay.panels.slice(0, -1).flat(2) : (lay && lay.panels.length === 1 ? [] : blocks);
      for (const b of dblBlocks) {
        const sc = normalizeScore(b.a, b.b);
        if (b.no !== null && b.day !== null && (b.n1 || b.n2)) dblDraw.push({ event: code, no: b.no, day: b.day, upper: b.n1, lower: b.n2, a: b.a, b: b.b });
        if (b.no === null || b.day === null || !b.n1 || !b.n2 || /^BYE$/i.test(b.n1) || /^BYE$/i.test(b.n2) || !sc) continue;
        dbl.push({ event: code, no: b.no, day: b.day, upper: b.n1, lower: b.n2, a: sc[0], b: sc[1] });
      }
      if (lay && lay.panels.length >= 1) {
        const mainBlocks = lay.panels.length >= 2 ? lay.panels[lay.panels.length - 1].flat() : blocks;
        const r2 = bracketMatches(mainBlocks);
        if (r2.ok) {
          layoutConflicts += r2.conflicts;
          for (const m of r2.matches) {
            const key = m.isFinal ? `${code}-final` : (m.no !== null && m.day !== null ? `${code}-${m.day}-${m.no}` : null);
            if (key) ko.push({ key, event: code, isFinal: m.isFinal, upper: m.upper, lower: m.lower, score: m.score, incomplete: m.incomplete || null });
          }
        }
      }
    }
  }
  return { ko, dbl, dblDraw, skipped, layoutConflicts };
}

const flip = (score) => score.split("-").reverse().join("-");
// ข้อความแทนชื่อที่ผู้จัดใส่ไว้ก่อนรู้ผู้เล่น (เช่น "ที่ 1 กลุ่ม 1 - 23", "RANK1")
const PLACEHOLDER = /กลุ่ม|RANK|ผู้ชนะ|winner|รอประกาศ|^[-\s]*$/i;
const DBL_CODES = new Set(Object.values(DBL_SHEETS));
// ประเภทคู่สายเดี่ยวที่ยังไม่ได้ลงคู่ล่วงหน้า (roster[ev] ว่าง เช่น WD, GD1215, GD1619):
// ยอมรับเฉพาะข้อความรูปแบบ "ชื่อ1 : ชื่อ2" ที่ไม่ใช่ข้อความแทน/BYE/ตัวเลข เพื่อซิงก์ได้ทันทีเมื่อผู้จัดเติมชื่อลง Excel
const isOpenDoublesPair = (nm) => {
  if (PLACEHOLDER.test(nm)) return false;
  const parts = String(nm || "").split(":").map((s) => cleanName(s)).filter(Boolean);
  return parts.length === 2 && parts.every((p) => p.length >= 2 && !PLACEHOLDER.test(p) && !/^BYE$/i.test(p) && !/^\d+$/.test(p));
};

// วางแผนสายตัดเชือกเดี่ยว: คืน { writes: { กุญแจ: { p1?, p2?, date?, time?, no?, score? } }, counters }
//   ko = { slots, finals } จาก data/ko.json ; roster = { รุ่น: Set(แฮชชื่อ) } ; knockout = ค่าปัจจุบันใน Firebase
export function planKo(parsed, ko, roster, knockout) {
  const writes = {};
  const c = { advanced: 0, halfSame: 0, created: 0, filled: 0, same: 0, conflicts: [], incomplete: [], pairMismatch: 0, pairMismatches: [], waiting: 0, unrecognized: 0, unrecognizedKeys: [], unknown: 0, unknownMatches: [], considered: 0 };
  const pushMismatch = (key, e, fp1, fp2, fscore) => {
    c.pairMismatch++;
    // เก็บเฉพาะแฮชชื่อ + คะแนน (ไม่มีชื่อจริงใน sync/log — หน้าแอปเทียบแฮชกลับเป็นชื่อจากทะเบียนในเครื่องเอง)
    c.pairMismatches.push({
      key,
      fileH1: fp1 ? foldHash(fp1) : "",
      fileH2: fp2 ? foldHash(fp2) : "",
      fileScore: fscore || "",
    });
  };
  const finals = new Set(ko.finals);
  for (const m of parsed) {
    const slot = m.isFinal ? null : ko.slots[m.key];
    if (m.isFinal ? !finals.has(m.event) : !slot) { c.unknown++; c.unknownMatches.push({ key: m.key, score: m.score }); continue; }
    const known = roster[m.event];
    const openDbl = DBL_CODES.has(m.event) && (!known || known.size === 0);
    const isKnown = (nm) => openDbl ? isOpenDoublesPair(nm) : !!(known && known.has(foldHash(nm)));
    if (m.upper === null || m.lower === null) {   // รู้ผู้เล่นฝั่งเดียว (มือวางที่ได้ BYE / ผู้ชนะรอบก่อนที่จบแล้ว) → ลงชื่อเข้ารอบนี้
      const nm = m.upper ?? m.lower, side = m.upper !== null ? "p1" : "p2";
      const hn = foldHash(nm);
      if (!isKnown(nm)) { if (PLACEHOLDER.test(nm)) c.waiting++; else { c.unrecognized++; c.unrecognizedKeys.push(m.key); } continue; }
      const e = knockout?.[m.key] || {};
      const e1 = e.p1 ? foldHash(e.p1) : null, e2 = e.p2 ? foldHash(e.p2) : null;
      if (e1 === hn || e2 === hn) { c.halfSame++; continue; }
      const patch = {};
      if (!e1 && !e2) { patch[side] = cleanName(nm); if (slot) Object.assign(patch, { date: slot.date, time: slot.time, no: slot.no }); }
      else if (e1 && e2) { pushMismatch(m.key, e, m.upper, m.lower, null); continue; }          // ช่องเต็มด้วยคนอื่น — ไม่แตะ
      else patch[e1 ? "p2" : "p1"] = cleanName(nm);              // อีกฝั่งมีคนลงไว้แล้ว → ใส่ฝั่งที่ว่าง
      c.advanced++;
      writes[m.key] = patch;
      continue;
    }
    const hu = foldHash(m.upper), hl = foldHash(m.lower);
    if (!isKnown(m.upper) || !isKnown(m.lower)) {
      if (PLACEHOLDER.test(m.upper) || PLACEHOLDER.test(m.lower)) c.waiting++; else { c.unrecognized++; c.unrecognizedKeys.push(m.key); }
      continue;
    }
    c.considered++;
    const e = knockout?.[m.key] || {};
    const patch = {};
    let swapped = false;     // true = ผู้เล่นบนของไฟล์คือ p2 ของระบบ
    const e1 = e.p1 ? foldHash(e.p1) : null, e2 = e.p2 ? foldHash(e.p2) : null;
    if (!e1 && !e2) {
      patch.p1 = cleanName(m.upper); patch.p2 = cleanName(m.lower);
      if (slot) Object.assign(patch, { date: slot.date, time: slot.time, no: slot.no });
      c.created++;
    } else if (e1 && e2) {
      if (e1 === hu && e2 === hl) swapped = false;
      else if (e1 === hl && e2 === hu) swapped = true;
      else { pushMismatch(m.key, e, m.upper, m.lower, m.score); continue; }
    } else if (e1) {
      if (e1 === hu) patch.p2 = cleanName(m.lower); else if (e1 === hl) { patch.p2 = cleanName(m.upper); swapped = true; } else { pushMismatch(m.key, e, m.upper, m.lower, m.score); continue; }
      c.filled++;
    } else {
      if (e2 === hl) patch.p1 = cleanName(m.upper); else if (e2 === hu) { patch.p1 = cleanName(m.lower); swapped = true; } else { pushMismatch(m.key, e, m.upper, m.lower, m.score); continue; }
      c.filled++;
    }
    if (m.score) {
      const score = swapped ? flip(m.score) : m.score;
      if (e.score === undefined || e.score === null || e.score === "") patch.score = score;
      else if (e.score === score) c.same++;
      else c.conflicts.push({ key: m.key, system: e.score, file: score });
    } else if (m.incomplete && (e.score === undefined || e.score === null || e.score === "")) {
      const file = swapped && /^\d+-\d+$/.test(m.incomplete) ? flip(m.incomplete) : m.incomplete;
      c.incomplete.push({ key: m.key, file });
    }
    if (Object.keys(patch).length) writes[m.key] = patch;
  }
  return { writes, counters: c };
}

// คู่: dblIndex = Map "{รหัสรุ่น}|{เลขคู่}|{วัน}" -> [{ key, h }]
export function buildDblIndex(entries) {
  const idx = new Map();
  for (const e of entries) {
    const k = `${e.event}|${e.no}|${e.day}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push({ key: e.key, h: e.h });
  }
  return idx;
}
const splitPair = (label) => String(label).split(":").map((s) => s.trim()).filter(Boolean);

export function orientDbl(parsed, dblIndex) {
  const out = [], c = { unknown: 0, pairMismatch: 0 };
  for (const m of parsed) {
    const cands = dblIndex.get(`${m.event}|${m.no}|${m.day}`);
    if (!cands) { c.unknown++; continue; }
    const up = splitPair(m.upper), lo = splitPair(m.lower);
    if (up.length !== 2 || lo.length !== 2) { c.pairMismatch++; continue; }
    const eu = cands.find((x) => x.h === pairHash(up)), el = cands.find((x) => x.h === pairHash(lo));
    if (!eu || !el || eu.key === el.key) { c.pairMismatch++; continue; }
    out.push({ key: eu.key, score: `${m.a}-${m.b}` }, { key: el.key, score: `${m.b}-${m.a}` });
  }
  return { matches: out, ...c };
}

// วางแผน+เขียน: คืนตัวเลขสรุป (ไม่มีชื่อ). write=true จะ PATCH knockout/{กุญแจ} ทีละนัด (คู่/ผลที่ยังไม่มี)
export async function syncBrackets({ fb, parsed, ko = { slots: {}, finals: [] }, roster = {}, dblIndex = new Map(), write }) {
  const knockout = (await fb.get("knockout")) || {};
  const k = planKo(parsed.ko, ko, roster, knockout);
  const writes = { ...k.writes };
  // ประเภทคู่: คู่อยู่ในแอปครบแล้ว จึงเขียนเฉพาะคะแนน (เฉพาะที่ยังไม่มีผล)
  const o2 = orientDbl(parsed.dbl, dblIndex);
  const dblKeys = new Set([...dblIndex.values()].flat().map((x) => x.key));
  const dc = { same: 0, conflicts: [], wrote: 0 };
  for (const { key, score } of o2.matches) {
    if (!dblKeys.has(key)) continue;
    const cur = knockout[key]?.score;
    if (cur === undefined || cur === null || cur === "") { writes[key] = { ...(writes[key] || {}), score }; dc.wrote++; }
    else if (cur === score) dc.same++;
    else dc.conflicts.push({ key, system: cur, file: score });
  }
  const keys = Object.keys(writes);
  if (write) for (const key of keys) await fb.patch(`knockout/${key}`, writes[key]);
  const isDbl = (x) => x.startsWith("DBL-");
  // นับเป็นนัด: นัดประเภทคู่รอบแรกเขียนสองแถว (คู่ละแถว)
  const matchId = (x) => x.replace(/^DBL-(.+)-S\d+-(\d+)$/, "DBL-$1-$2");
  const kc = k.counters;
  return {
    parsed: kc.considered + o2.matches.length,
    wouldWrite: keys.length, written: write ? keys.length : 0, writtenMatches: write ? new Set(keys.map(matchId)).size : 0,
    writtenKo: write ? keys.filter((x) => !isDbl(x)).length : 0, writtenDbl: write ? keys.filter(isDbl).length : 0,
    pairsCreated: write ? kc.created : 0, pairsWould: kc.created, pairsFilled: kc.filled, advanced: write ? kc.advanced : 0, advancedWould: kc.advanced,
    same: kc.same + kc.halfSame + dc.same, conflicts: [...kc.conflicts, ...dc.conflicts].slice(0, 20),
    incomplete: kc.incomplete.slice(0, 30),
    waiting: kc.waiting, unrecognized: kc.unrecognized, pairMismatch: kc.pairMismatch + o2.pairMismatch, pairMismatches: kc.pairMismatches.slice(0, 20), unknown: kc.unknown + o2.unknown,
    skippedSheets: parsed.skipped.slice(0, 20), layoutConflicts: parsed.layoutConflicts,
    writtenKeys: write ? keys : [],
    koDraw: kc.pairMismatches.map((x) => x.key), koUnrecognized: kc.unrecognizedKeys, koUnknown: kc.unknownMatches,
  };
}
