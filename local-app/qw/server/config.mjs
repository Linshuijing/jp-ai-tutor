import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

export const APP_NAME = "知読 Chidoku";
export const APP_VERSION = "1.3";
export const DEV_MODE = env.CHIDOKU_DEV === "1";

const secretsFile = env.CHIDOKU_SECRETS_FILE || path.join(here, "..", "server-secrets.json");
let secrets = {};
try {
  if (existsSync(secretsFile)) secrets = JSON.parse(readFileSync(secretsFile, "utf8"));
} catch {
  secrets = {};
}

export const secretsLoaded = Boolean(secrets && typeof secrets === "object" && secrets.encKey && secrets.setupTokenSha256);
export const encKeyBase64 = String(secrets.encKey || "");
export const setupTokenSha256 = String(secrets.setupTokenSha256 || "").toLowerCase();
export const schemaName = env.SUPABASE_SCHEMA || String(secrets.schemaName || env.SUPABASE_INSTANCE_ID || "");
export const pageId = String(secrets.pageId || "");
export const schemaFallback = String(secrets.schemaName || "");

export const publicOrigin = String(env.CHIDOKU_ORIGIN || secrets.publicOrigin || "https://yynxqtsq.qwenwork.host").replace(/\/+$/, "");

let siteUrl;
try {
  siteUrl = new URL(publicOrigin);
} catch {
  throw new Error("站点地址配置无效，请检查 CHIDOKU_ORIGIN 或 server-secrets.json 的 publicOrigin。");
}
const localHost = siteUrl.hostname === "127.0.0.1" || siteUrl.hostname === "localhost";
if (
  siteUrl.origin !== publicOrigin ||
  !(siteUrl.protocol === "https:" || (DEV_MODE && siteUrl.protocol === "http:" && localHost))
) {
  throw new Error("站点地址必须是无尾斜杠的 HTTPS 网址（本地开发模式可使用 http://127.0.0.1:端口）。");
}
export const site = siteUrl;
export const allowLoopbackHttp = DEV_MODE;
export const cookieSecure = siteUrl.protocol === "https:";

export const localDataFile = env.CHIDOKU_LOCAL_DATA || path.join(here, "..", ".local", "state.json");
