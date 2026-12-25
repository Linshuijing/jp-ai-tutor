/**
 * 选择题题库（原「词汇带背」站点的刷题模块迁入）。
 *
 * 数据源：`GET /api/qbank`（题目 + 章节题型 + 考点→题目映射），一次拉取后全部本地筛选与判分，
 * 作答记录只存浏览器（quizStore），服务端不保存任何用户数据。
 */

import { optionOrder, spreadByGroup } from "../../shared/qbank-shuffle.mjs";

export type QuizType = "blank" | "c2j" | "usage" | "word" | "j2c" | "same" | "part" | "form" | "note";

export interface QuizItem {
  id: string;
  sec: number;
  type: QuizType;
  /** 题库自带的考点标签（自由文本，如「助词「に」」「必背副词」） */
  point: string;
  stem: string;
  jp: string;
  cn: string;
  /** AI 汉译日题作答时可见的中文原句 */
  sourceZh?: string;
  optionLang?: "zh-CN";
  options: string[];
  ans: number;
  ansText: string;
  explain: string;
  /** 补全后的完整原句 */
  full: string;
  secName: string;
  typeName: string;
  /** 同用法题的包含性校验片段（四个选项应都含它；空串表示按题干里的目标词校验） */
  target?: string;
  /** 笔记测试题才有：题目来源的笔记标题（展示用，不参与判分） */
  noteTitle?: string;
  /** 笔记测试题才有：来源笔记 id（重出这道题时用） */
  noteId?: string;
}

export interface QuizFacet<T> {
  key: T;
  name: string;
  count: number;
}

export interface QbankPayload {
  version: number;
  count: number;
  sections: QuizFacet<number>[];
  types: QuizFacet<QuizType>[];
  byPoint: Record<string, string[]>;
  quizCount: Record<string, number>;
  items: QuizItem[];
}

export interface Qbank {
  items: QuizItem[];
  byId: Map<string, QuizItem>;
  sections: QuizFacet<number>[];
  types: QuizFacet<QuizType>[];
  /** 考点 id → 题目 id（题库顺序） */
  byPoint: Record<string, string[]>;
  /** 题目 id → 考点 id（反查：刷题时可以跳回考点地图） */
  pointsOf: Map<string, string[]>;
}

export const LETTERS = ["A", "B", "C", "D"];

export type QuizMode = "seq" | "rand" | "wrong";

/** 每批题数：与原站点一致 */
export const QUIZ_BATCH = 20;

function build(raw: QbankPayload): Qbank {
  const byId = new Map<string, QuizItem>();
  for (const item of raw.items) byId.set(item.id, item);
  const pointsOf = new Map<string, string[]>();
  for (const [pointId, ids] of Object.entries(raw.byPoint ?? {})) {
    for (const id of ids) {
      const list = pointsOf.get(id) ?? [];
      list.push(pointId);
      pointsOf.set(id, list);
    }
  }
  return {
    items: raw.items,
    byId,
    sections: raw.sections,
    types: raw.types,
    byPoint: raw.byPoint,
    pointsOf,
  };
}

let pending: Promise<Qbank | null> | null = null;

/** 题库只加载一次；失败时返回 null（刷题视图给出提示，其余功能不受影响） */
export function loadQbank(): Promise<Qbank | null> {
  if (!pending) {
    pending = fetch("/api/qbank")
      .then(async (res) => (res.ok ? build((await res.json()) as QbankPayload) : null))
      .catch(() => null);
  }
  return pending;
}

export interface QuizFilter {
  mode: QuizMode;
  /** all 或某一题型 */
  type: string;
  /** all 或某一章节 */
  section: number | "all";
  /** 只刷某个考点的题 */
  pointId?: string | null;
}

/** 一批题的出队顺序：顺序（没做过的优先）／随机／错题重练。纯函数，便于核对。 */
export function buildQueue(filter: QuizFilter, bank: Qbank, records: Record<string, QuizRecord>): string[] {
  let pool: string[];
  if (filter.mode === "wrong") {
    pool = Object.keys(records).filter((id) => records[id]?.w && bank.byId.has(id));
  } else {
    pool = filter.pointId
      ? [...(bank.byPoint[filter.pointId] ?? [])]
      : bank.items.map((q) => q.id);
    if (!filter.pointId) {
      if (filter.section !== "all") pool = pool.filter((id) => bank.byId.get(id)?.sec === filter.section);
    }
    if (filter.type !== "all") pool = pool.filter((id) => bank.byId.get(id)?.type === filter.type);
  }
  if (filter.mode === "rand") {
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  } else if (filter.mode === "seq") {
    // 没做过的按题库顺序排前面，全做完了再从做过的题里循环
    const fresh = pool.filter((id) => !records[id]);
    const done = pool.filter((id) => Boolean(records[id]));
    // 同用法题目按「考点 + 题型 + 答案」打散：题库原序是按用法分块的，
    // 连续十几题都是「被动」等于把答案告诉了学生
    // 每轮另给一个随机种子：同一用法不连续，且「先考哪种用法」也不固定
    const seed = Math.floor(Math.random() * 0x7fffffff) + 1;
    pool = [
      ...spreadByGroup(fresh, bank.byId, undefined, seed),
      ...spreadByGroup(done, bank.byId, undefined, seed),
    ];
  } else {
    pool.sort((a, b) => (records[b]?.u ?? 0) - (records[a]?.u ?? 0));
  }
  return pool.slice(0, QUIZ_BATCH);
}

/** 一道题在当前会话里的展示顺序：选项重排 + 正确项的新位置 */
export interface QuizOptionView {
  /** 展示位 → 原始下标 */
  order: number[];
  options: string[];
  /** 正确项在展示位里的下标 */
  correct: number;
}

export function optionView(item: QuizItem, seed: number): QuizOptionView {
  const order = optionOrder(item.id, item.options.length, seed);
  return {
    order,
    options: order.map((i) => item.options[i]),
    correct: order.indexOf(item.ans),
  };
}

export interface QuizRecord {
  /** 作答次数 */
  n: number;
  /** 答对次数 */
  ok: number;
  /** 最近一次是否答错（1 = 在错题本里） */
  w: number;
  t: number;
  /** 最后修改时间 */
  u: number;
}

export interface QuizStats {
  covered: number;
  answered: number;
  ok: number;
  wrong: number;
  total: number;
  rate: number;
}

export function quizStats(bank: Qbank, records: Record<string, QuizRecord>): QuizStats {
  let covered = 0;
  let answered = 0;
  let ok = 0;
  let wrong = 0;
  for (const [id, record] of Object.entries(records)) {
    if (!bank.byId.has(id) || !record) continue;
    covered += 1;
    answered += record.n | 0;
    ok += record.ok | 0;
    if (record.w) wrong += 1;
  }
  return { covered, answered, ok, wrong, total: bank.items.length, rate: answered ? Math.round((ok / answered) * 100) : 0 };
}

/**
 * 最近的错题：默认只看题库，传入 extra（如 AI 笔记题）时一并纳入。
 * 错题本里点一行就能单题重练，所以这里必须同时覆盖两类题。
 */
export function wrongIds(
  bank: Qbank,
  records: Record<string, QuizRecord>,
  extra?: Map<string, QuizItem>,
): string[] {
  return Object.keys(records)
    .filter((id) => records[id]?.w && (bank.byId.has(id) || Boolean(extra?.has(id))))
    .sort((a, b) => (records[b]?.u ?? 0) - (records[a]?.u ?? 0));
}

/** 题目预览：去掉挖空占位并截断，供错题本列表使用 */
export function quizPreview(q: QuizItem): string {
  const text = (q.jp || q.stem || q.full || "").replace(/＿{2,}/g, "（　）");
  return text.length > 46 ? `${text.slice(0, 46)}…` : text;
}
