import { availableStorage } from "../account/store";
/**
 * 对话记录的浏览器本地存储。
 *
 * 设计取舍：按账号和文章 id 隔离，游客使用 localStorage；
 * 容量受浏览器配额限制，因此按「单篇条数/字节」与「总量字节」两级裁剪，
 * 隐私模式或配额异常时降级为内存态（本次会话可用，刷新丢失）。
 */

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
  /** 用户消息引用的原文（划选的词或句子），仅用于展示与随消息回传 */
  quote?: string;
  /** 发送中的占位消息，不落盘 */
  pending?: boolean;
  /** 发送失败的用户消息标记 */
  failed?: boolean;
}

interface ChatRecord {
  updatedAt: number;
  messages: ChatMessage[];
}

interface ChatEnvelope {
  v: 1;
  byArticle: Record<string, ChatRecord>;
}

const KEY = "jp203.chat.v1";
const MAX_MSG_PER_ARTICLE = 40;
const MAX_BYTES_PER_ARTICLE = 32 * 1024;
const MAX_BYTES_TOTAL = 200 * 1024;

const encoder = new TextEncoder();
const byteSize = (value: string) => encoder.encode(value).length;

const storage = availableStorage();
let memory: ChatEnvelope = { v: 1, byArticle: {} };

export function isChatStorageAvailable(): boolean {
  return storage !== null;
}

function readAll(): ChatEnvelope {
  if (!storage) return memory;
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return { v: 1, byArticle: {} };
    const parsed = JSON.parse(raw) as ChatEnvelope;
    if (!parsed || parsed.v !== 1 || typeof parsed.byArticle !== "object" || parsed.byArticle === null) {
      return { v: 1, byArticle: {} };
    }
    return parsed;
  } catch {
    // JSON 损坏：重置，避免整个面板无法使用
    try {
      storage.removeItem(KEY);
    } catch {
      // 忽略
    }
    return { v: 1, byArticle: {} };
  }
}

function writeAll(envelope: ChatEnvelope): boolean {
  memory = envelope;
  if (!storage) return false;
  try {
    storage.setItem(KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

/** 读取某篇文章的对话记录（丢弃异常结构，保留可识别的消息） */
export function loadMessages(articleId: string): ChatMessage[] {
  const record = readAll().byArticle[articleId];
  if (!record || !Array.isArray(record.messages)) return [];
  return record.messages
    .filter(
      (message): message is ChatMessage =>
        Boolean(message) &&
        typeof message.id === "string" &&
        (message.role === "user" || message.role === "assistant") &&
        typeof message.content === "string",
    )
    .map((message) => ({ ...message, pending: false }))
    .slice(-MAX_MSG_PER_ARTICLE);
}


export interface ChatSummary {
  articleId: string;
  updatedAt: number;
  count: number;
}


/** 所有存过对话的文章（供跨文章的学习记录汇总） */
export function listChatSummaries(): ChatSummary[] {
  return Object.entries(readAll().byArticle)
    .map(([articleId, record]) => ({
      articleId,
      updatedAt: record.updatedAt,
      count: Array.isArray(record.messages) ? record.messages.length : 0,
    }))
    .filter((summary) => summary.count > 0);
}

export interface SaveResult {
  ok: boolean;
  pruned: boolean;
  storageAvailable: boolean;
}

/** 保存某篇文章的对话记录：裁剪 + 配额降级 */
export function saveMessages(articleId: string, messages: ChatMessage[]): SaveResult {
  const clean = messages.filter((message) => !message.pending).slice(-MAX_MSG_PER_ARTICLE);
  let pruned = messages.filter((message) => !message.pending).length > clean.length;

  const envelope = readAll();
  let record: ChatRecord = { updatedAt: Date.now(), messages: clean };

  while (record.messages.length > 10 && byteSize(JSON.stringify(record)) > MAX_BYTES_PER_ARTICLE) {
    record = { updatedAt: record.updatedAt, messages: record.messages.slice(1) };
    pruned = true;
  }
  envelope.byArticle[articleId] = record;

  // 总量超限：按更新时间从旧到新整篇删除（至少保留当前这篇）
  let guard = 0;
  while (
    byteSize(JSON.stringify(envelope)) > MAX_BYTES_TOTAL &&
    Object.keys(envelope.byArticle).length > 1 &&
    guard < 100
  ) {
    guard += 1;
    const oldest = Object.entries(envelope.byArticle)
      .filter(([key]) => key !== articleId)
      .sort((a, b) => a[1].updatedAt - b[1].updatedAt)[0];
    if (!oldest) break;
    delete envelope.byArticle[oldest[0]];
    pruned = true;
  }

  if (writeAll(envelope)) {
    return { ok: true, pruned, storageAvailable: storage !== null };
  }

  // 配额异常：激进裁剪后重试一次
  const aggressive: ChatEnvelope = {
    v: 1,
    byArticle: Object.fromEntries(
      Object.entries(envelope.byArticle)
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, 8)
        .map(([key, value]) => [key, { updatedAt: value.updatedAt, messages: value.messages.slice(-10) }]),
    ),
  };
  if (writeAll(aggressive)) {
    return { ok: true, pruned: true, storageAvailable: storage !== null };
  }
  return { ok: false, pruned: true, storageAvailable: false };
}

export function clearMessages(articleId: string): SaveResult {
  const envelope = readAll();
  delete envelope.byArticle[articleId];
  const ok = writeAll(envelope);
  return { ok, pruned: false, storageAvailable: storage !== null };
}

/** 新建消息 id（无需全局唯一，仅用于 React key 与去重） */
export function newMessageId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
