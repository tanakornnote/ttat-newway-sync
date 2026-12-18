// รหัสผ่านแบบ challenge-response: proof = PBKDF2-SHA256(รหัส, salt=nonce, 100000 รอบ) เป็น hex
// หน้าเว็บ (WebCrypto) ต้องคำนวณให้ตรงกับฟังก์ชันนี้ทุกประการ
import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";

export const PBKDF2_ITERATIONS = 100000;

export function proofFor(password, nonce) {
  return pbkdf2Sync(String(password), String(nonce), PBKDF2_ITERATIONS, 32, "sha256").toString("hex");
}

export function newNonce() {
  return randomBytes(16).toString("hex");
}

export function verifyProof(password, nonce, proof) {
  if (!password || !nonce || typeof proof !== "string" || proof.length !== 64) return false;
  const a = Buffer.from(proofFor(password, nonce), "hex");
  const b = Buffer.from(proof, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
