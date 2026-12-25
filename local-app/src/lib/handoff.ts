/**
 * 笔记「手机扫码上传」的前端调用。
 *
 * 电脑端在编辑器里生成一次性会话并画出二维码；手机扫码打开 `/handoff?token=…`
 * 把图片投递到服务端内存；电脑端轮询取走并立刻删掉 —— 服务端不落盘、不入库，
 * 与「笔记本只存在使用者浏览器里」的约定一致。
 */

import { HANDOFF_MAX_IMAGES, HANDOFF_TTL_MS } from "../../shared/handoff.mjs";

export { HANDOFF_MAX_IMAGES, HANDOFF_TTL_MS };

export interface HandoffSession {
  token: string;
  expiresAt: number;
}

export interface HandoffImage {
  id: string;
  name: string;
  dataUrl: string;
}

export class HandoffError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "HandoffError";
    this.code = code;
  }
}

interface ErrorPayload {
  error?: { code?: string; message?: string };
}

async function failWith(res: Response, fallback: string): Promise<never> {
  let payload: ErrorPayload | null = null;
  try {
    payload = (await res.json()) as ErrorPayload;
  } catch {
    // 非 JSON 响应按 HTTP 状态处理
  }
  throw new HandoffError(payload?.error?.code ?? `HTTP_${res.status}`, payload?.error?.message || fallback);
}

/** 新建一次性会话（token 由服务端随机生成） */
export async function createHandoff(): Promise<HandoffSession> {
  const res = await fetch("/api/handoff", { method: "POST" });
  if (!res.ok) return failWith(res, "二维码生成失败，请稍后再试");
  const payload = (await res.json()) as { token?: unknown; expiresAt?: unknown };
  if (typeof payload.token !== "string" || typeof payload.expiresAt !== "number") {
    throw new HandoffError("INVALID_RESPONSE", "二维码生成失败，请稍后再试");
  }
  return { token: payload.token, expiresAt: payload.expiresAt };
}

/** 取走手机端排队的图片（取走即从服务端删除） */
export async function drainHandoff(
  token: string,
  signal?: AbortSignal,
): Promise<{ expiresAt: number; images: HandoffImage[] }> {
  const res = await fetch(`/api/handoff/${token}`, { cache: "no-store", signal });
  if (!res.ok) return failWith(res, "取图失败");
  const payload = (await res.json()) as { expiresAt?: unknown; images?: unknown };
  const images = Array.isArray(payload.images) ? payload.images : [];
  return {
    expiresAt: typeof payload.expiresAt === "number" ? payload.expiresAt : Date.now(),
    images: images
      .map((raw): HandoffImage | null => {
        const item = raw as { id?: unknown; name?: unknown; dataUrl?: unknown };
        if (typeof item?.dataUrl !== "string") return null;
        return {
          id: typeof item.id === "string" ? item.id : item.dataUrl.slice(0, 24),
          name: typeof item.name === "string" && item.name ? item.name : "手机图片",
          dataUrl: item.dataUrl,
        };
      })
      .filter((image): image is HandoffImage => image !== null),
  };
}

/** 关闭会话（面板收起 / 编辑器关掉时调用）；失败也没关系，会话会自己过期 */
export async function closeHandoff(token: string): Promise<void> {
  try {
    await fetch(`/api/handoff/${token}`, { method: "DELETE", keepalive: true });
  } catch {
    // 网络断了就交给 TTL 清理
  }
}

/** 手机端要扫的地址 */
export function handoffUrl(token: string): string {
  return `${window.location.origin}/handoff?token=${token}`;
}

/** 服务端回传的 data URL 转成 File，交给编辑器的 addImage 压缩入库 */
export function handoffImageToFile(image: { name: string; dataUrl: string }): File {
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(image.dataUrl);
  const type = match?.[1] ?? "image/jpeg";
  const binary = atob(match?.[2] ?? "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], image.name || "手机图片", { type });
}
