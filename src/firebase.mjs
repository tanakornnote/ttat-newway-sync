// ตัวเรียก Firebase Realtime Database ผ่าน REST
// กฎหลังจบรายการให้เขียนได้เฉพาะคนที่ล็อกอิน: ตัวซิงก์ล็อกอินด้วยบัญชีของตัวเอง (ค่าอยู่ใน GitHub Secrets)
export const DB_URL = "https://newway-2000e-default-rtdb.asia-southeast1.firebasedatabase.app";
export const DB_ROOT = "ambassador2026";
const API_KEY = "AIzaSyBDJH1-bGXVTFIq4PycxKz8TDZPhLrX_iI";   // ค่าเดียวกับที่หน้าเว็บเปิดเผยอยู่แล้ว ไม่ใช่ความลับ
const SIGN_IN = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword";

// อ่านบัญชีจาก environment แล้วลบออก ไม่ให้โปรเซสลูก (เบราว์เซอร์ที่เปิดหน้าสมาคม) ได้ไป
export function botAccount(env) {
  const { FIREBASE_BOT_EMAIL: email, FIREBASE_BOT_PASSWORD: password } = env;
  delete env.FIREBASE_BOT_EMAIL;
  delete env.FIREBASE_BOT_PASSWORD;
  return email && password ? { email, password, apiKey: API_KEY } : null;
}

export function createFirebase({ base = DB_URL, root = DB_ROOT, fetchImpl = fetch, account = null } = {}) {
  let token = null;
  async function signIn() {
    const res = await fetchImpl(`${SIGN_IN}?key=${account.apiKey}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: account.email, password: account.password, returnSecureToken: true }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.idToken) throw new Error(`Firebase sign-in failed: ${body?.error?.message || `HTTP ${res.status}`}`);
    return body.idToken;
  }
  async function url(path) {
    const plain = `${base}/${root}/${path}.json`;
    if (!account) return plain;
    token ||= signIn();   // ครั้งเดียวต่อรอบ (โทเค็นอยู่ได้ 1 ชั่วโมง รอบหนึ่งไม่เกิน 6 นาที)
    return `${plain}?auth=${encodeURIComponent(await token)}`;
  }
  async function call(method, path, body) {
    const res = await fetchImpl(await url(path), {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Firebase ${method} ${path} -> HTTP ${res.status}`);
    return res.status === 204 ? null : res.json();
  }
  return {
    get: (path) => call("GET", path),
    put: (path, value) => call("PUT", path, value),
    patch: (path, value) => call("PATCH", path, value),
    remove: (path) => call("DELETE", path),
  };
}
