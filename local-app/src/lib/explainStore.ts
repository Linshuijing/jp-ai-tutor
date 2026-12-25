import { availableStorage } from "../account/store";
/**
 * 讲解记录的浏览器本地存储。
 *
 * 与对话记录分开保存（两种数据形状差异大，各自的裁剪策略也不同），
 * 读取时由对话面板按时间合并成一条「学习记录」时间线。
 *
 * 容量策略与 chatStore 一致：单篇按条数/字节裁剪，超总量按更新时间整篇淘汰，
 * 隐私模式或配额异常时降级为内存态（本次会话可用，刷新丢失）。
 */

import type { Analysis, Selection } from "../types";


export interface ExplainRecord {
  id: string;
  at: number;
  selection: Selection;
  mode: "live" | "demo";
  analysis: Analysis;
}


interface ArticleRecord {
  updatedAt: number;
  records: ExplainRecord[];
}


interface Envelope {
  v: 1;
  byArticle: Record<string, ArticleRecord>;
}


const KEY = "jp203.explain.v1";
const MAX_RECORDS = 12;
const MAX_BYTES_PER_ARTICLE = 64 * 1024;
const MAX_BYTES_TOTAL = 256 * 1024;

const encoder = new TextEncoder();
const byteSize = (value: string) => encoder.encode(value).length;


const storage = availableStorage();
let memory: Envelope = { v: 1, byArticle: {} };


function readAll(): Envelope {
  if (!storage) return memory;
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return { v: 1, byArticle: {} };
    const parsed = JSON.parse(raw) as Envelope;
    if (!parsed || parsed.v !== 1 || typeof parsed.byArticle !== "object" || parsed.byArticle === null) {
      return { v: 1, byArticle: {} };
    }
    return parsed;
  } catch {
    try {
      storage.removeItem(KEY);
    } catch {
      // 忽略
    }
    return { v: 1, byArticle: {} };
  }
}


function writeAll(envelope: Envelope): boolean {
  memory = envelope;
  if (!storage) return false;
  try {
    storage.setItem(KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}


/** 结构校验：只保留可渲染的记录，避免历史坏数据把面板打挂 */
function isValidRecord(value: unknown): value is ExplainRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as ExplainRecord;
  if (typeof record.id !== "string" || typeof record.at !== "number") return false;
  if (record.mode !== "live" && record.mode !== "demo") return false;
  const s = record.selection;
  if (!s || typeof s.text !== "string" || typeof s.start !== "number" || typeof s.end !== "number") return false;
  const a = record.analysis;
  if (!a || typeof a.translationZh !== "string") return false;
  return Array.isArray(a.tokens) && Array.isArray(a.structure) && Array.isArray(a.grammarPoints) && Array.isArray(a.notes);
}


/** 读取某篇文章的讲解记录（新→旧） */
export function loadExplains(articleId: string): ExplainRecord[] {
  const record = readAll().byArticle[articleId];
  if (!record || !Array.isArray(record.records)) return [];
  return record.records.filter(isValidRecord);
}


export interface ExplainSummary {
  articleId: string;
  updatedAt: number;
  count: number;
}


/** 所有存过讲解的文章（供跨文章的学习记录汇总） */
export function listExplainSummaries(): ExplainSummary[] {
  return Object.entries(readAll().byArticle)
    .map(([articleId, record]) => ({
      articleId,
      updatedAt: record.updatedAt,
      count: Array.isArray(record.records) ? record.records.length : 0,
    }))
    .filter((summary) => summary.count > 0);
}


export function saveExplain(articleId: string, record: ExplainRecord): void {
  if (!articleId) return;
  const envelope = readAll();
  const previous = (envelope.byArticle[articleId]?.records ?? []).filter(isValidRecord);
  let records = [...previous, record].slice(-MAX_RECORDS);

  // 单篇超限：从最旧的开始丢，至少保留最新一条
  while (records.length > 1 && byteSize(JSON.stringify({ updatedAt: Date.now(), records })) > MAX_BYTES_PER_ARTICLE) {
    records = records.slice(1);
  }
  envelope.byArticle[articleId] = { updatedAt: Date.now(), records };

  // 总量超限：按更新时间整篇淘汰（不动当前这篇）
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
  }

  writeAll(envelope);
}


export function clearExplains(articleId: string): void {
  const envelope = readAll();
  delete envelope.byArticle[articleId];
  writeAll(envelope);
}


/** 记录 id：仅用于 React key 与合并排序 */
export function newExplainId(): string {
  return `e-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
