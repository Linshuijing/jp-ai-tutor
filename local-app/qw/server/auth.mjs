import { setupTokenSha256, cookieSecure } from "./config.mjs";
import { hashPassword, verifyPassword, randomToken, sha256Hex, safeEqualHex } from "./crypto.mjs";
import { parseCookies } from "./http.mjs";

export const SESSION_COOKIE = "chidoku_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export class AuthError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

function cookieHeader(value, maxAge) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

export function setSessionCookie(res, token) {
  res.setHeader("Set-Cookie", cookieHeader(token, SESSION_TTL_SECONDS));
}

export function clearSessionCookie(res) {
  res.setHeader("Set-Cookie", cookieHeader("", 0));
}

export async function createSession(store, adminId, req) {
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
  const userAgent = String(req.headers["user-agent"] || "").slice(0, 300) || null;
  await store.createSession({ tokenHash, adminId, expiresAt, userAgent });
  return { token, tokenHash, expiresAt };
}

export async function getAuth(req, store) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token || token.length > 256) return null;
  const tokenHash = sha256Hex(token);
  const row = await store.getSession(tokenHash, new Date().toISOString());
  if (!row) return null;
  return { adminId: row.admin_id, tokenHash };
}

export async function destroySession(req, res, store) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token && token.length <= 256) {
    try {
      await store.deleteSession(sha256Hex(token));
    } catch {
      // 忽略退出时删除会话的瞬时错误，仍清除浏览器 Cookie
    }
  }
  clearSessionCookie(res);
}

export async function initializeAdmin(store, { code, password }) {
  if (await store.hasAdmin()) throw new AuthError(409, "管理员已初始化，请直接登录。");
  if (typeof code !== "string" || !code.trim()) throw new AuthError(400, "请填写一次性初始化凭据。");
  const providedHash = sha256Hex(code.trim());
  if (!setupTokenSha256 || !safeEqualHex(providedHash, setupTokenSha256)) {
    throw new AuthError(403, "初始化凭据无效。");
  }
  if (typeof password !== "string") throw new AuthError(400, "请设置管理员密码。");
  if (password.length < 12) throw new AuthError(400, "管理员密码至少需要 12 位。");
  if (password.length > 200) throw new AuthError(400, "管理员密码过长（最多 200 位）。");
  if (!password.trim()) throw new AuthError(400, "管理员密码不能全为空白。");
  if (password === code.trim()) throw new AuthError(400, "管理员密码不能与初始化凭据相同。");

  const passwordHash = hashPassword(password);
  const created = await store.createAdmin({ id: "admin", username: "admin", passwordHash });
  if (!created) throw new AuthError(409, "管理员已初始化，请直接登录。");
  return { adminId: "admin" };
}

export async function loginAdmin(store, { password }) {
  if (typeof password !== "string" || !password) throw new AuthError(400, "请输入管理员密码。");
  if (password.length > 200) throw new AuthError(401, "密码不正确。");
  const admin = await store.getAdminByUsername("admin");
  if (!admin) throw new AuthError(400, "尚未初始化管理员，请先完成首次初始化。");
  if (!verifyPassword(password, admin.password_hash)) throw new AuthError(401, "密码不正确。");
  return { adminId: admin.id };
}
