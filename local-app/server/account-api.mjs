import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";

const worker = fileURLToPath(new URL("./accounts.py", import.meta.url));
const attempts = new Map();
let active = 0;

function callPython(payload) {
  const base = process.env.QWENWORK_WRITABLE_DIR || fileURLToPath(new URL("../.private/", import.meta.url));
  const database = resolve(process.env.STUDY_DB_PATH || join(base, "study.sqlite3"));
  const python = process.env.STUDY_PYTHON || (process.platform === "win32" ? "python" : "python3");
  return new Promise((accept, reject) => {
    const child = spawn(python, ["-I", "-B", "-X", "utf8", worker, database], {
      windowsHide: true, timeout: 25000,
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) =>
        /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|LOCALAPPDATA)$/i.test(k))),
    });
    let output = "";
    child.stdout.setEncoding("utf8").on("data", s => output += s);
    child.stderr.resume();
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", code => {
      if (code !== 0) return reject(new Error("Account worker unavailable"));
      try { accept(JSON.parse(output)); } catch (e) { reject(e); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

export async function accountApi(request, response, action, jsonReply, readJsonBody) {
  response.setHeader("Cache-Control", "no-store");
  const reply = (status, body) => jsonReply(response, status, body);
  const error = (status, message) => reply(status, { message });
  if (!["session","login","register","logout","profile","save"].includes(action)) return error(404, "未知操作。");
  const read = action === "session";
  if (request.method !== (read ? "GET" : "POST")) return error(405, "请求方法不匹配。");
  const h = request.headers;
  if (!read && (!/^application\/json(?:;|$)/i.test(h["content-type"] || "") ||
      h["x-study-client"] !== "web" || (h.origin && !["https://" + h.host, "http://" + h.host].includes(h.origin))))
    return error(403, "请从本站提交。");
  const token = /(?:^|;\s*)study_sid=([\w-]{43})(?:;|$)/.exec(h.cookie || "")?.[1] || "";
  if (read && !token) return reply(200, { user: null });
  if (action === "login" || action === "register") {
    const now = Date.now(), address = request.socket.remoteAddress;
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const entry = attempts.get(address) || { count: 0, until: now + 60000 };
    attempts.set(address, entry);
    if (++entry.count > 20) return error(429, "操作频繁，请一分钟后重试。");
  }
  let data = {};
  if (!read) {
    try { data = await readJsonBody(request, action === "save" ? 12 * 1024 * 1024 : 4096); }
    catch (e) { return error(e.tooLarge ? 413 : 400, e.tooLarge ? "单次保存内容过大。" : "数据格式无效。"); }
  }
  if (active >= 6) return error(503, "服务繁忙，请稍后重试。");
  active++;
  try {
    const result = await callPython({ action, data, token, marker: h["x-study-session"] || "" });
    if ("cookie" in result) {
      const secure = request.socket.encrypted || h["x-forwarded-proto"] === "https" || h.origin?.startsWith("https://");
      response.setHeader("Set-Cookie", "study_sid=" + result.cookie +
        "; Path=/; Max-Age=" + result.ttl + "; HttpOnly; SameSite=Lax" + (secure ? "; Secure" : ""));
    }
    reply(result.status || 200, result.body);
  } catch {
    error(503, "账户服务不可用，请检查 Python 运行环境及数据库目录权限。");
  } finally {
    active--;
  }
}
