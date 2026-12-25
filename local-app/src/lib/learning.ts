import { studyStore } from "../account/store";
/**
 * 学习记录的导入导出（刷题 / 讲解 / 对话）。
 *
 * 游客数据存在 localStorage，按域名隔离；换域名或换设备后需要能一并带走，
 * 所以并入笔记本备份：导出时原样带上，导入时按 id 合并（见 shared/learning-merge.mjs）。
 */

import { mergeChat, mergeExplain, mergeQuiz, parseJsonOrNull } from "../../shared/learning-merge.mjs";
import { mergeNoteQuiz, sanitizeNoteQuizBank } from "../../shared/note-quiz.mjs";

export const LEARNING_KEYS = {
  quiz: "jp203.quiz.v1",
  explain: "jp203.explain.v1",
  chat: "jp203.chat.v1",
  noteQuiz: "jp203.notequiz.v1",
} as const;

export interface LearningBundle {
  quiz?: string;
  explain?: string;
  chat?: string;
  /** AI 笔记测试题（题目 + 已出题笔记） */
  noteQuiz?: string;
}

export interface LearningCounts {
  /** 覆盖的题目数 */
  quiz: number;
  /** 讲解记录条数 */
  explain: number;
  /** 对话消息条数 */
  chat: number;
  /** 已生成的笔记测试题数 */
  noteQuiz: number;
}

const emptyCounts = (): LearningCounts => ({ quiz: 0, explain: 0, chat: 0, noteQuiz: 0 });

function read(key: string): string {
  try {
    return studyStore.getItem(key) ?? "";
  } catch {
    return "";
  }
}

/** 导出用：把几份原始 JSON 字符串原样带出（没有就是空串） */
export function readLearning(): LearningBundle {
  return {
    quiz: read(LEARNING_KEYS.quiz),
    explain: read(LEARNING_KEYS.explain),
    chat: read(LEARNING_KEYS.chat),
    noteQuiz: read(LEARNING_KEYS.noteQuiz),
  };
}

/**
 * 导入用：与本机数据合并后写回。
 * 单项写失败（例如配额满）不影响其他项；返回实际合并后的规模。
 */
export function importLearning(bundle: unknown): LearningCounts {
  const counts = emptyCounts();
  if (!bundle || typeof bundle !== "object") return counts;
  const source = bundle as LearningBundle;

  try {
    const merged = mergeQuiz(parseJsonOrNull(read(LEARNING_KEYS.quiz)), parseJsonOrNull(source.quiz));
    studyStore.setItem(LEARNING_KEYS.quiz, JSON.stringify(merged));
    counts.quiz = Object.keys(merged.records ?? {}).length;
  } catch {
    /* 配额不足或存储被禁用：跳过刷题记录 */
  }

  try {
    const merged = mergeExplain(parseJsonOrNull(read(LEARNING_KEYS.explain)), parseJsonOrNull(source.explain));
    studyStore.setItem(LEARNING_KEYS.explain, JSON.stringify(merged));
    counts.explain = Object.values(merged.byArticle ?? {}).reduce(
      (sum, record) => sum + (Array.isArray((record as { records?: unknown[] })?.records) ? (record as { records: unknown[] }).records.length : 0),
      0,
    );
  } catch {
    /* 同上 */
  }

  try {
    const merged = mergeChat(parseJsonOrNull(read(LEARNING_KEYS.chat)), parseJsonOrNull(source.chat));
    studyStore.setItem(LEARNING_KEYS.chat, JSON.stringify(merged));
    counts.chat = Object.values(merged.byArticle ?? {}).reduce(
      (sum, record) => sum + (Array.isArray((record as { messages?: unknown[] })?.messages) ? (record as { messages: unknown[] }).messages.length : 0),
      0,
    );
  } catch {
    /* 同上 */
  }

  try {
    const merged = mergeNoteQuiz(
      parseJsonOrNull(read(LEARNING_KEYS.noteQuiz)),
      parseJsonOrNull(source.noteQuiz),
    );
    const clean = sanitizeNoteQuizBank(merged);
    studyStore.setItem(LEARNING_KEYS.noteQuiz, JSON.stringify({ v: merged.v, ...clean }));
    counts.noteQuiz = clean.questions.length;
  } catch {
    /* 同上 */
  }

  return counts;
}
