// ตัวเรียก Firebase Realtime Database ผ่าน REST (กฎของโปรเจกต์เปิดอ่าน/เขียนสาธารณะภายใต้ ambassador2026)
export const DB_URL = "https://newway-2000e-default-rtdb.asia-southeast1.firebasedatabase.app";
export const DB_ROOT = "ambassador2026";

export function createFirebase({ base = DB_URL, root = DB_ROOT, fetchImpl = fetch } = {}) {
  const url = (path) => `${base}/${root}/${path}.json`;
  async function call(method, path, body) {
    const res = await fetchImpl(url(path), {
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
