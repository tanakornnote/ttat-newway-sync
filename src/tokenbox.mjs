// กล่องเก็บโทเค็น GitHub ที่เข้ารหัสด้วยรหัสผ่าน (AES-GCM, กุญแจจาก PBKDF2-SHA256 100000 รอบ)
// เก็บที่ Firebase sync/token = { v, salt, iv, ct } (base64) — หน้าเว็บถอดรหัสในเครื่องหลังผู้ใช้ใส่รหัสผ่านเฟือง
// รูปแบบต้องตรงกับ syncDecryptToken ใน index.html
import { webcrypto as crypto } from "node:crypto";

const b64 = (u8) => Buffer.from(u8).toString("base64");
const unb64 = (s) => new Uint8Array(Buffer.from(String(s), "base64"));

async function deriveKey(password, salt) {
  const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(password)), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, km, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function encryptToken(password, token) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(String(token)));
  return { v: 1, salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}

export async function decryptToken(password, box) {
  const key = await deriveKey(password, unb64(box.salt));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, key, unb64(box.ct));
  return new TextDecoder().decode(pt);
}
