/**
 * 学习记录汇总：把「讲解」与「用户提问」按时间拉平成一条跨文章的记录流。
 *
 * 数据仍由 chatStore / explainStore 各自持有，这里只在打开面板时读取并合并，
 * 不额外落盘，避免第三份数据与源数据不同步。
 */

import { listChatSummaries, loadMessages } from "./chatStore";
import { listExplainSummaries, loadExplains, type ExplainRecord } from "./explainStore";


export interface HistoryEntry {
  key: string;
  kind: "explain" | "ask";
  at: number;
  articleId: string;
  /** 引用/讲解的原文 */
  quote?: string;
  /** 讲解为译文，提问为用户问题 */
  text: string;
  /** 仅讲解条目携带完整数据，用于跳回原文并展开面板 */
  record?: ExplainRecord;
}


/** 记录流上限：再多也只看最近这些，避免一次渲染上千节点 */
const MAX_ENTRIES = 300;


export function buildHistoryEntries(): HistoryEntry[] {
  const articleIds = new Set<string>();
  for (const summary of listChatSummaries()) articleIds.add(summary.articleId);
  for (const summary of listExplainSummaries()) articleIds.add(summary.articleId);

  const entries: HistoryEntry[] = [];
  for (const articleId of articleIds) {
    for (const message of loadMessages(articleId)) {
      if (message.role !== "user") continue;
      const text = message.content.trim();
      if (!text) continue;
      entries.push({
        key: `m-${articleId}-${message.id}`,
        kind: "ask",
        at: message.at,
        articleId,
        quote: message.quote,
        text,
      });
    }
    for (const record of loadExplains(articleId)) {
      entries.push({
        key: `x-${articleId}-${record.id}`,
        kind: "explain",
        at: record.at,
        articleId,
        quote: record.selection.text,
        text: record.analysis.translationZh,
        record,
      });
    }
  }

  return entries.sort((a, b) => b.at - a.at).slice(0, MAX_ENTRIES);
}


export function countHistoryEntries(): number {
  return buildHistoryEntries().length;
}


export interface HistoryGroup {
  key: string;
  label: string;
  items: HistoryEntry[];
}


/** 按自然日分组：今天 / 昨天 / 前天 / 具体日期 */
export function groupByDay(entries: HistoryEntry[]): HistoryGroup[] {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups = new Map<string, HistoryGroup>();

  for (const entry of entries) {
    const date = new Date(entry.at);
    const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const daysAgo = Math.round((todayStart - dayStart) / 86_400_000);
    const label =
      daysAgo === 0
        ? "今天"
        : daysAgo === 1
          ? "昨天"
          : daysAgo === 2
            ? "前天"
            : `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    const key = String(dayStart);
    const group = groups.get(key) ?? { key, label, items: [] };
    group.items.push(entry);
    groups.set(key, group);
  }

  return [...groups.values()];
}


export function formatClock(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
