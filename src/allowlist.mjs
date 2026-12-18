// ตัวทำงานยอมเปิดเฉพาะหน้าของสมาคมเท่านั้น (กันคนใส่ URL แปลก ๆ)
export const ALLOWED_HOSTS = ["ttatregister.github.io"];

export function isAllowedUrl(raw) {
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:" && !u.username && !u.password && ALLOWED_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}
