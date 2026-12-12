import crypto from "node:crypto";

const COOKIE = "inno_admin";
const MAX_AGE_S = 60 * 60 * 12; // 12 hours

export const adminCookieName = COOKIE;
export const adminMaxAge = MAX_AGE_S;

function password(): string | null {
  return process.env.ADMIN_PASSWORD?.trim() || null;
}
export function adminConfigured(): boolean {
  return password() !== null;
}

/** HMAC key derived from the password, so changing the password logs everyone out. */
function key(): string {
  return crypto.createHash("sha256").update(`inno-admin:${password() ?? ""}`).digest("hex");
}
function sign(payload: string): string {
  return crypto.createHmac("sha256", key()).update(payload).digest("hex");
}

const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function checkPassword(input: string): boolean {
  const p = password();
  return p !== null && safeEqual(crypto.createHash("sha256").update(input).digest("hex"), crypto.createHash("sha256").update(p).digest("hex"));
}

export function makeToken(): string {
  const exp = Date.now() + MAX_AGE_S * 1000;
  return `${exp}.${sign(String(exp))}`;
}

export function isAdmin(req: Request): boolean {
  if (!adminConfigured()) return false;
  const raw = req.headers.get("cookie") ?? "";
  const token = raw.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return safeEqual(sig, sign(exp));
}
