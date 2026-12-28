import { site } from "./config.mjs";

export function clientIp(req) {
  const forwarded = req.headers["x-real-ip"] || req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim().slice(0, 80);
  }
  return String(req.socket?.remoteAddress || "unknown").slice(0, 80);
}

export function parseCookies(header) {
  const out = {};
  if (typeof header !== "string" || !header) return out;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (typeof origin !== "string" || origin !== site.origin) return false;
  const fetchSite = req.headers["sec-fetch-site"];
  if (typeof fetchSite === "string" && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  return true;
}

export function isJsonRequest(req) {
  const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  return type === "application/json";
}

export function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json;charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(res.req?.method === "HEAD" ? undefined : body);
}

export function sendText(res, status, text, mime = "text/plain", extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": `${mime};charset=utf-8`,
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(res.req?.method === "HEAD" ? undefined : text);
}

export function redirect(res, location, status = 302) {
  res.writeHead(status, {
    Location: location,
    "Cache-Control": "no-store",
  });
  res.end();
}

export async function readJsonBody(req, limit = 16384) {
  const type = String(req.headers["content-type"] || "");
  if (type && !type.toLowerCase().includes("application/json")) {
    const error = new Error("unsupported_media_type");
    error.code = 415;
    throw error;
  }
  if (Number(req.headers["content-length"] || 0) > limit) {
    const error = new Error("payload_too_large");
    error.code = 413;
    throw error;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) {
      const error = new Error("payload_too_large");
      error.code = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (total === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return parsed;
  } catch {
    const error = new Error("invalid_json");
    error.code = 400;
    throw error;
  }
}

export function clientError(res, error) {
  if (error?.code === 415) return sendJson(res, 415, { error: "请求格式不受支持。" });
  if (error?.code === 413) return sendJson(res, 413, { error: "请求内容过长。" });
  if (error?.code === 400) return sendJson(res, 400, { error: "请求内容不是有效的 JSON。" });
  return sendJson(res, 400, { error: "请求内容无效。" });
}

export function createLimiter({ windowMs, max, maxKeys = 2000 }) {
  const buckets = new Map();
  function prune(now) {
    if (buckets.size <= maxKeys) return;
    for (const [key, times] of buckets) {
      const fresh = times.filter((t) => now - t < windowMs);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }
  return {
    blocked(key, now = Date.now()) {
      const times = (buckets.get(key) || []).filter((t) => now - t < windowMs);
      if (times.length === 0) buckets.delete(key);
      else buckets.set(key, times);
      return times.length >= max;
    },
    hit(key, now = Date.now()) {
      prune(now);
      const times = (buckets.get(key) || []).filter((t) => now - t < windowMs);
      times.push(now);
      buckets.set(key, times);
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}
