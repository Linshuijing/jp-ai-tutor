import net from "node:net";
import { lookup } from "node:dns/promises";
import { allowLoopbackHttp, encKeyBase64 } from "./config.mjs";
import { decryptSecret, encryptSecret } from "./crypto.mjs";

const SETTING_KEY = "model_config";

export class ModelConfigError extends Error {
  constructor(message, status = 400, upstream = undefined) {
    super(message);
    this.name = "ModelConfigError";
    this.status = status;
    this.upstream = upstream;
  }
}

function ipv4Public(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function ipv6Public(rawIp) {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  if (ip === "::" || ip === "::1") return false;
  if (ip.startsWith("::ffff:")) {
    const rest = ip.slice(7);
    if (net.isIPv4(rest)) return ipv4Public(rest);
    const match = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (match) {
      const hi = parseInt(match[1], 16);
      const lo = parseInt(match[2], 16);
      return ipv4Public([hi >> 8, hi & 255, lo >> 8, lo & 255].join("."));
    }
    return false;
  }
  if (ip.startsWith("64:ff9b:") || ip.startsWith("100:") || ip.startsWith("2001:db8:")) return false;
  const first = parseInt(ip.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return false;
  if ((first & 0xffc0) === 0xfe80) return false;
  if ((first & 0xff00) === 0xff00) return false;
  return true;
}

export function isPublicAddress(ip) {
  const value = String(ip || "").replace(/^\[|\]$/g, "");
  if (net.isIPv4(value)) return ipv4Public(value);
  if (net.isIPv6(value)) return ipv6Public(value);
  return false;
}

function bareHost(url) {
  return url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

function isLoopbackHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "::1") return true;
  if (net.isIPv4(h)) return h.startsWith("127.");
  return false;
}

function isPrivateHostname(host) {
  if (!host) return true;
  if (isLoopbackHost(host)) return true;
  if (host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) {
    return true;
  }
  if (net.isIP(host)) return !isPublicAddress(host);
  if (!host.includes(".")) return true;
  return false;
}

export function normalizeModelUrl(raw, { allowLoopbackHttp: devAllow = allowLoopbackHttp } = {}) {
  if (typeof raw !== "string") throw new ModelConfigError("请填写 API Base URL 或完整聊天接口地址。");
  const input = raw.trim();
  if (!input) throw new ModelConfigError("请填写 API Base URL 或完整聊天接口地址。");
  if (input.length > 500) throw new ModelConfigError("接口地址过长（最多 500 个字符）。");
  if (/[\u0000-\u001f\u007f\s]/.test(input)) throw new ModelConfigError("接口地址中不能包含空白或控制字符。");

  let url;
  try {
    url = new URL(input);
  } catch {
    throw new ModelConfigError("接口地址不是有效的网址。");
  }
  if (url.username || url.password) throw new ModelConfigError("接口地址中不能包含用户名或密码。");
  if (url.hash) throw new ModelConfigError("接口地址中不能包含 # 片段。");
  const host = bareHost(url);
  if (!host) throw new ModelConfigError("接口地址缺少主机名。");

  if (url.protocol === "http:") {
    if (!(devAllow && isLoopbackHost(host))) {
      throw new ModelConfigError("模型服务地址必须使用公网 HTTPS 地址。");
    }
  } else if (url.protocol !== "https:") {
    throw new ModelConfigError("模型服务地址必须使用公网 HTTPS 地址。");
  } else if (isPrivateHostname(host)) {
    throw new ModelConfigError("模型服务地址必须是公网可访问的 HTTPS 地址。");
  }

  let pathname = url.pathname.replace(/\/+$/, "");
  if (!/\/chat\/completions$/i.test(pathname)) {
    pathname = pathname === "" ? "/v1/chat/completions" : `${pathname}/chat/completions`;
  }
  url.pathname = pathname;
  url.hash = "";
  return url;
}

export async function assertPublicEndpoint(url, { allowLoopbackHttp: devAllow = allowLoopbackHttp } = {}) {
  const host = bareHost(url);
  if (url.protocol === "http:") {
    if (devAllow && isLoopbackHost(host)) return;
    throw new ModelConfigError("模型服务地址必须使用公网 HTTPS 地址。");
  }
  if (url.protocol !== "https:") throw new ModelConfigError("模型服务地址必须使用公网 HTTPS 地址。");
  if (isPrivateHostname(host)) throw new ModelConfigError("模型服务地址必须是公网可访问的 HTTPS 地址。");
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new ModelConfigError("模型服务地址指向非公网地址，已拒绝。");
    return;
  }
  let records;
  try {
    records = await Promise.race([
      lookup(host, { all: true, verbatim: true }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("dns_timeout")), 6000)),
    ]);
  } catch {
    throw new ModelConfigError("模型地址无法解析，请检查接口地址与网络。");
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new ModelConfigError("模型地址无法解析，请检查接口地址。");
  }
  for (const record of records) {
    if (!isPublicAddress(record.address)) {
      throw new ModelConfigError("模型地址解析到非公网地址，已拒绝。");
    }
  }
}

function parseStoredConfig(row) {
  if (!row || typeof row.value !== "string") return null;
  try {
    const value = JSON.parse(row.value);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    return {
      apiUrl: typeof value.apiUrl === "string" ? value.apiUrl : "",
      chatEndpoint: typeof value.chatEndpoint === "string" ? value.chatEndpoint : "",
      model: typeof value.model === "string" ? value.model : "",
      keyCipher: typeof value.keyCipher === "string" ? value.keyCipher : "",
      keyOrigin: typeof value.keyOrigin === "string" ? value.keyOrigin : "",
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : row.updated_at || null,
    };
  } catch {
    return null;
  }
}

async function readStoredConfig(store) {
  return parseStoredConfig(await store.getSetting(SETTING_KEY));
}

export async function getPublicModelConfig(store) {
  const cfg = await readStoredConfig(store);
  if (!cfg) {
    return { configured: false, apiUrl: "", chatEndpoint: "", model: "", hasKey: false, updatedAt: null };
  }
  let endpointOk = false;
  try {
    normalizeModelUrl(cfg.chatEndpoint || cfg.apiUrl);
    endpointOk = Boolean(cfg.chatEndpoint);
  } catch {
    endpointOk = false;
  }
  const hasKey = Boolean(cfg.keyCipher);
  return {
    configured: Boolean(cfg.apiUrl && cfg.model && hasKey && endpointOk),
    apiUrl: cfg.apiUrl,
    chatEndpoint: cfg.chatEndpoint,
    model: cfg.model,
    hasKey,
    updatedAt: cfg.updatedAt || null,
  };
}

export async function getRuntimeModelConfig(store) {
  const cfg = await readStoredConfig(store);
  if (!cfg || !cfg.apiUrl || !cfg.model || !cfg.keyCipher) {
    return { configured: false, reason: "请先打开「设置」完成 AI 模型配置。" };
  }
  let endpoint;
  try {
    endpoint = normalizeModelUrl(cfg.chatEndpoint || cfg.apiUrl);
    await assertPublicEndpoint(endpoint);
  } catch (error) {
    return {
      configured: false,
      reason: error instanceof ModelConfigError ? error.message : "模型接口地址未通过公网安全校验，请在「设置」中修改。",
    };
  }
  if (cfg.keyOrigin !== endpoint.origin) return { configured: false, reason: "配置不一致，请重新设置密钥。" };
  let apiKey;
  try {
    apiKey = decryptSecret(cfg.keyCipher, encKeyBase64);
  } catch {
    return { configured: false, reason: "已保存的 API Key 无法解密，请在「设置」中重新填写。" };
  }
  if (!apiKey) return { configured: false, reason: "已保存的 API Key 为空，请在「设置」中重新填写。" };
  return { configured: true, endpoint: endpoint.href, model: cfg.model, apiKey };
}

function cleanText(value, max, label) {
  if (typeof value !== "string") throw new ModelConfigError(`请填写${label}。`);
  const out = value.trim();
  if (!out) throw new ModelConfigError(`请填写${label}。`);
  if (out.length > max) throw new ModelConfigError(`${label}过长（最多 ${max} 个字符）。`);
  if (/[\u0000-\u001f\u007f]/.test(out)) throw new ModelConfigError(`${label}不能包含控制字符。`);
  return out;
}

function cleanApiKey(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new ModelConfigError("API Key 格式无效。");
  const out = value.trim();
  if (!out) return "";
  if (out.length > 500) throw new ModelConfigError("API Key 过长（最多 500 个字符）。");
  if (/[\u0000-\u001f\u007f\s]/.test(out)) throw new ModelConfigError("API Key 格式无效，不能包含空白或控制字符。");
  return out;
}

async function resolveKeyForEndpoint(cfg, endpoint, providedKey) {
  if (providedKey) {
    return { cipher: encryptSecret(providedKey, encKeyBase64), origin: endpoint.origin };
  }
  if (!cfg || !cfg.keyCipher) throw new ModelConfigError("请填写 API Key。");
  if (!cfg.keyOrigin || cfg.keyOrigin !== endpoint.origin) {
    throw new ModelConfigError("已更换服务商或目标域名，请重新填写新地址对应的 API Key。为避免密钥泄露，旧密钥不会发送到新的服务地址。");
  }
  return { cipher: cfg.keyCipher, origin: cfg.keyOrigin };
}

export async function saveModelConfig(store, body) {
  const apiUrl = cleanText(body?.apiUrl, 500, "接口地址（API Base URL 或完整聊天接口地址）");
  const model = cleanText(body?.model, 200, "模型名称");
  const providedKey = cleanApiKey(body?.apiKey);
  const endpoint = normalizeModelUrl(apiUrl);
  await assertPublicEndpoint(endpoint);

  const existing = await readStoredConfig(store);
  const resolved = await resolveKeyForEndpoint(existing, endpoint, providedKey);
  const next = {
    apiUrl,
    chatEndpoint: endpoint.href,
    model,
    keyCipher: resolved.cipher,
    keyOrigin: resolved.origin,
    updatedAt: new Date().toISOString(),
  };
  await store.putSetting(SETTING_KEY, JSON.stringify(next));
  return getPublicModelConfig(store);
}

export function upstreamErrorMessage(status) {
  if (status === 400) return "模型服务返回 400：请检查模型名称与接口地址是否匹配。";
  if (status === 401) return "API Key 无效或未授权（401）。请检查密钥。";
  if (status === 402) return "模型账户余额不足（402）。";
  if (status === 403) return "模型服务拒绝访问（403）。";
  if (status === 404) return "接口地址或模型名称不正确（404）。";
  if (status === 429) return "模型服务限流或额度不足（429）。";
  if (status >= 500) return `模型服务暂时不可用（${status}）。`;
  return `模型服务返回错误（${status}）。`;
}

export async function testModelConfig(store, body) {
  const existing = await readStoredConfig(store);
  const apiUrlInput = body?.apiUrl === undefined ? "" : body.apiUrl;
  const modelInput = body?.model === undefined ? "" : body.model;
  const apiUrl = typeof apiUrlInput === "string" && apiUrlInput.trim() ? cleanText(apiUrlInput, 500, "接口地址（API Base URL 或完整聊天接口地址）") : existing?.apiUrl || "";
  const model = typeof modelInput === "string" && modelInput.trim() ? cleanText(modelInput, 200, "模型名称") : existing?.model || "";
  if (!apiUrl) throw new ModelConfigError("请填写 API Base URL 或完整聊天接口地址。");
  if (!model) throw new ModelConfigError("请填写模型名称。");
  const providedKey = cleanApiKey(body?.apiKey);
  const endpoint = normalizeModelUrl(apiUrl);
  await assertPublicEndpoint(endpoint);

  let apiKey;
  if (providedKey) {
    apiKey = providedKey;
  } else {
    if (!existing || !existing.keyCipher) throw new ModelConfigError("请填写 API Key。");
    if (!existing.keyOrigin || existing.keyOrigin !== endpoint.origin) {
      throw new ModelConfigError("已更换服务商或目标域名，请重新填写新地址对应的 API Key 后再测试。");
    }
    try {
      apiKey = decryptSecret(existing.keyCipher, encKeyBase64);
    } catch {
      throw new ModelConfigError("已保存的 API Key 无法解密，请重新填写。");
    }
  }

  const started = Date.now();
  let response;
  try {
    response = await fetch(endpoint.href, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 8,
        temperature: 0,
        stream: false,
      }),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new ModelConfigError("模型请求超时，请检查接口地址与网络。", 504);
    }
    throw new ModelConfigError("无法连接模型服务，请检查接口地址与网络。", 502);
  }
  const text = await response.text().catch(() => "");
  if (!response.ok) throw new ModelConfigError(upstreamErrorMessage(response.status), 502, response.status);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (!json || !Array.isArray(json.choices)) {
    throw new ModelConfigError("模型服务返回了非 OpenAI Chat Completions 格式的响应，请检查接口地址。", 502);
  }
  return { ok: true, message: "连接成功。", latencyMs: Date.now() - started, chatEndpoint: endpoint.href, model };
}
