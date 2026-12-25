import { createContext, useContext } from "react";
import type { BookKey, NoteKind, NoteSource, NoteStats } from "../lib/notebook";
import type { PointTerm } from "../lib/points";
import type { Selection } from "../types";


/** 收藏时一并算出的归并键与统计快照 */
export interface CollectMeta {
  key: string;
  kind: NoteKind;
  stats: NoteStats | null;
}

export interface CollectMetaInput {
  title: string;
  book: BookKey;
  /** 语法点绑定的考点；由调用点用 pointsInText 反查 */
  pointId?: string | null;
  /** 选区（取同句上下文纠正词形切分） */
  selection?: Selection | null;
  /** 选区所在文章：决定上下文取自哪篇正文 */
  sourceArticleId?: string | null;
}


/**
 * 收藏所需的运行环境：当前文章、来源换算、保存后的反馈，以及考点相关的跳转。
 * 讲解面板、对话抽屉、划词卡片里都有「☆ 收藏」，用 context 免得层层透传。
 */
export interface CollectEnv {
  /** 当前文章 id；演示文章不是真题，不提供收藏 */
  articleId: string | null;
  /** 选区 → 笔记来源（可跳回原文）；演示文章返回 null */
  sourceOf: (selection: Selection) => NoteSource | null;
  /** 保存后的反馈（外层弹提示并刷新笔记本计数） */
  onSaved: (book: BookKey, title: string, created: boolean) => void;
  /** 一段文字里出现了哪些考点 */
  pointsInText: (text: string) => PointTerm[];
  onOpenPoint: (id: string) => void;
  onDrill: (point: PointTerm) => void;
  /**
   * 收藏前解析归并键与考频快照（单词按辞书形归并、语法按考点归并）。
   * 任何一步失败都降级为 `{key: 标题, kind: "text", stats: null}`，绝不阻塞收藏。
   */
  resolveCollectMeta: (input: CollectMetaInput) => Promise<CollectMeta>;
}


const noopEnv: CollectEnv = {
  articleId: null,
  sourceOf: () => null,
  onSaved: () => {},
  pointsInText: () => [],
  onOpenPoint: () => {},
  onDrill: () => {},
  resolveCollectMeta: async (input) => ({ key: input.title.trim(), kind: "text", stats: null }),
};


export const CollectEnvContext = createContext<CollectEnv>(noopEnv);

export const useCollectEnv = (): CollectEnv => useContext(CollectEnvContext);
