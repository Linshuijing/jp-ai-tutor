import { studyStore } from "../account/store";
/**
 * 刷题记录的浏览器本地存储（登录后按账号同步）。
 *
 * 与原「词汇带背」站点里的记录同形（n 作答次数 / ok 答对次数 / w 最近一次是否答错 / u 最后修改时间），
 * 但两个站点网址不同、浏览器数据互不相通，记录从空白开始。
 */

import type { QuizRecord } from "./qbank";

const KEY = "jp203.quiz.v1";

let memory: Record<string, QuizRecord> = {};
/** localStorage 不可用（隐私模式/配额）时为 false：记录只在本次会话内有效 */
export let quizStorageOk = true;

const listeners = new Set<() => void>();

function readAll(): Record<string, QuizRecord> {
  try {
    const raw = studyStore.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { v?: number; records?: Record<string, QuizRecord> };
    if (!parsed || parsed.v !== 1 || !parsed.records || typeof parsed.records !== "object") return {};
    return parsed.records;
  } catch {
    return {};
  }
}

function writeAll(records: Record<string, QuizRecord>): void {
  memory = records;
  try {
    studyStore.setItem(KEY, JSON.stringify({ v: 1, records }));
    quizStorageOk = true;
  } catch {
    // 写不进去时退回内存态：本次会话仍可继续刷，刷新后丢失
    quizStorageOk = false;
  }
  for (const listener of listeners) listener();
}

export function loadQuizRecords(): Record<string, QuizRecord> {
  return quizStorageOk ? readAll() : { ...memory };
}

/** 记一次作答：答对即从错题本移出（只记「最近一次」）。 */
export function recordAnswer(id: string, ok: boolean): void {
  const records = loadQuizRecords();
  const now = Date.now();
  const record = records[id] ?? { n: 0, ok: 0, w: 0, t: now, u: 0 };
  record.n = (record.n | 0) + 1;
  if (ok) record.ok = (record.ok | 0) + 1;
  record.w = ok ? 0 : 1;
  record.u = now;
  if (!record.t) record.t = now;
  records[id] = record;
  writeAll(records);
}

/** 清空错题本：保留作答统计，只把题目移出错题本。 */
export function clearWrongRecords(): void {
  const records = loadQuizRecords();
  for (const record of Object.values(records)) record.w = 0;
  writeAll(records);
}

export function resetQuizRecords(): void {
  writeAll({});
}

export function subscribeQuiz(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
