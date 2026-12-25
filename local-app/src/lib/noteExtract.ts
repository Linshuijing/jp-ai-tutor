/**
 * 笔记「AI 识图整理」的前端调用。
 *
 * 图片在浏览器里已压到最长边 1280 的 JPEG，这里转成 data URL 发给服务端；
 * 服务端用视觉模型读图并按语法点拆成多条笔记，返回值由 `shared/note-extract.mjs` 校验。
 */

import type { BookKey } from "./notebook";

export interface ExtractedNote {
  book: BookKey;
  title: string;
  body: string;
}

interface ExtractResponse {
  notes?: unknown;
  code?: string;
  message?: string;
}

export class ExtractError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ExtractError";
    this.code = code;
  }
}

/** 把接口错误码翻成人话，模型未配置时给出配置指引 */
function friendlyMessage(code: string, message: string): string {
  if (code === "MODEL_NOT_CONFIGURED") {
    return "服务端还没有配置支持图片的模型，暂时无法识图。";
  }
  if (code === "UPSTREAM_TIMEOUT") {
    return "识图超时了，图片多或比较大时容易超时，可以少传几张再试。";
  }
  if (code === "INVALID_MODEL_OUTPUT") {
    return "AI 这次没有按格式给出笔记，可以重试一次，或在提示词里说明「每条一个语法点」。";
  }
  if (code === "INVALID_REQUEST") return message || "图片格式不被支持。";
  return message || "识图失败，请稍后重试。";
}

/** 请求服务端识图整理；返回可直接编辑的草稿数组 */
export async function extractNotes(
  input: { images: string[]; instruction?: string },
  signal?: AbortSignal,
): Promise<ExtractedNote[]> {
  const res = await fetch("/api/note-extract", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  let payload: ExtractResponse | null = null;
  try {
    payload = (await res.json()) as ExtractResponse;
  } catch {
    // 非 JSON 响应按 HTTP 状态处理
  }
  if (!res.ok) {
    throw new ExtractError(payload?.code ?? `HTTP_${res.status}`, friendlyMessage(payload?.code ?? "", payload?.message ?? ""));
  }
  const notes = Array.isArray(payload?.notes) ? payload.notes : [];
  const books: BookKey[] = ["vocab", "grammar", "collocation"];
  return notes
    .map((raw: unknown): ExtractedNote => {
      const item = raw as { book?: string; title?: string; body?: string };
      const book = books.includes(item.book as BookKey) ? (item.book as BookKey) : "grammar";
      return { book, title: String(item.title ?? "").trim(), body: String(item.body ?? "").trim() };
    })
    .filter((note: ExtractedNote) => note.title && note.body);
}
