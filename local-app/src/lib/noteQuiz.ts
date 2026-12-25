import { studyStore } from "../account/store";
/**
 * AI 笔记测试题：把笔记本里新增的条目交给模型拆成四选一选择题。
 *
 * 游客模式下：生成结果与「哪条笔记已经出过题」存在 localStorage，
 * 作答记录复用 quizStore（jp203.quiz.v1），所以错题本与错题重练天然覆盖这一类题。
 * 登录后笔记和生成的练习随账号保存。
 */

import {
  activeNoteMastery,
  batchNoteQuizInputs,
  mergeNoteQuestions,
  noteKey,
  pendingNotes,
  questionContentKey,
  sanitizeNoteQuizBank,
  type NoteMastery,
} from "../../shared/note-quiz.mjs";
import { QUIZ_BATCH, type QuizItem, type QuizRecord } from "./qbank";
import { bookLabel, type BookKey, type Note } from "./notebook";

const KEY = "jp203.notequiz.v1";

/** 服务端 /api/note-quiz 返回的单题（已通过选项与答案校验） */
export interface NoteQuizQuestion {
  id: string;
  noteId: string;
  noteTitle: string;
  book: string;
  kind?: "ja-zh" | "zh-ja" | "cloze";
  /** 新题作答时可见的原句；旧题沿用 jp */
  source?: string;
  stem: string;
  jp: string;
  cn: string;
  options: string[];
  ans: number;
  ansText: string;
  explain: string;
  explanationVersion?: number;
  focusTags?: string[];
  sourceRef?: {
    articleId: string;
    year: number;
    section: string;
    title: string;
    text: string;
    relation: "quoted" | "adapted";
  };
  /** 生成时间 */
  at: number;
}

export interface NoteQuizBank {
  used: Record<string, number>;
  questions: NoteQuizQuestion[];
  /** 高分题：题目 id → 1（不打分/未评的题不记录） */
  ratings: Record<string, number>;
  mastery: NoteMastery;
}

export type NoteQuizMode = "notesfresh" | "notesdone" | "noteswrong";

const empty = (): NoteQuizBank => ({ used: {}, questions: [], ratings: {}, mastery: {} });
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

let memory: NoteQuizBank = empty();
/** localStorage 不可用时退回内存态：本次会话内仍可刷 */
export let noteQuizStorageOk = true;
const listeners = new Set<() => void>();

function normalize(raw: unknown): NoteQuizBank {
  if (!isObject(raw)) return empty();
  return sanitizeNoteQuizBank({
    used: raw.used,
    questions: raw.questions,
    ratings: raw.ratings,
    mastery: raw.mastery,
  });
}

export function loadNoteQuiz(): NoteQuizBank {
  if (!noteQuizStorageOk) return memory;
  try {
    const raw = studyStore.getItem(KEY);
    if (!raw) return empty();
    const parsed = normalize(JSON.parse(raw));
    memory = parsed;
    return parsed;
  } catch {
    return empty();
  }
}

function write(bank: NoteQuizBank): void {
  memory = bank;
  try {
    studyStore.setItem(KEY, JSON.stringify({ v: 1, ...bank }));
    noteQuizStorageOk = true;
  } catch {
    noteQuizStorageOk = false;
  }
  for (const listener of listeners) listener();
}

export function subscribeNoteQuiz(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setNoteMastered(noteId: string, mastered: boolean): void {
  const bank = loadNoteQuiz();
  write({ ...bank, mastery: { ...bank.mastery, [noteId]: { at: Date.now(), mastered } } });
}

/** 按来源笔记保存合格的新题；没有替代题时保留原题。 */
function saveGeneratedQuestions(notes: Note[], incoming: NoteQuizQuestion[], allowUsed = false) {
  const bank = loadNoteQuiz();
  const now = Date.now();
  const paused = activeNoteMastery(bank.mastery, now);
  const used = { ...bank.used };
  let questions = bank.questions;
  let added = 0;
  let covered = 0;
  for (const note of notes) {
    const key = noteKey(note);
    if (paused.has(note.id) || (!allowUsed && used[key])) continue;
    const oldKeys = new Set(questions.filter((item) => item.noteId === note.id).map(questionContentKey));
    const candidates = incoming.filter((item) => item.noteId === note.id && !oldKeys.has(questionContentKey(item)));
    if (!candidates.length) continue;
    const merged = mergeNoteQuestions(questions, candidates);
    if (!merged.added) continue;
    questions = merged.questions;
    used[key] = now;
    added += merged.added;
    covered += 1;
  }
  if (covered) {
    const ids = new Set(questions.map((question) => question.id));
    const ratings = Object.fromEntries(Object.entries(bank.ratings).filter(([id]) => ids.has(id)));
    write({ ...bank, used, questions, ratings });
  }
  return { added, covered };
}

/** 为某条笔记补充新题，保留已有题目与作答记录。 */
export function appendNoteQuestions(note: Note, questions: NoteQuizQuestion[]) {
  return saveGeneratedQuestions([note], questions, true);
}

/** 只更新解析字段，题目内容、ID、评分与作答记录都沿用原值。 */
export function saveNoteQuizExplanations(explanations: Array<{ id: string; explain: string }>): number {
  const bank = loadNoteQuiz();
  const byId = new Map(explanations.map(({ id, explain }) => [id, explain]));
  let updated = 0;
  const questions = bank.questions.map((question) => {
    const explain = byId.get(question.id);
    if (!explain) return question;
    updated += 1;
    return { ...question, explain, explanationVersion: 2 };
  });
  if (updated) write({ ...bank, questions });
  return updated;
}

/** 删除单道题（题本身出得太差、又不想再生成时用） */
export function removeNoteQuestion(id: string): void {
  const bank = loadNoteQuiz();
  const ratings = { ...bank.ratings };
  delete ratings[id];
  write({ ...bank, questions: bank.questions.filter((question) => question.id !== id), ratings });
}

/** 给一道笔记题打分：1 = 高分；0 = 取消评分（不打分不写记录） */
export function rateQuestion(id: string, score: 0 | 1): void {
  const bank = loadNoteQuiz();
  const ratings = { ...bank.ratings };
  if (score === 1) ratings[id] = 1;
  else delete ratings[id];
  write({ ...bank, ratings });
}

/** 服务端返回的题 → 刷题视图直接可用的 QuizItem（章节/题型字段只用于展示） */
export function toQuizItem(question: NoteQuizQuestion): QuizItem {
  const typeName = { "ja-zh": "日译汉", "zh-ja": "汉译日", cloze: "基础填空" };
  const ansText = question.options[question.ans] || question.ansText || "";
  return {
    id: question.id,
    sec: 0,
    type: "note",
    point: "",
    stem: question.stem,
    jp: question.jp ?? "",
    cn: question.cn ?? "",
    sourceZh: question.kind === "zh-ja" ? question.source : undefined,
    optionLang: question.kind === "ja-zh" ? "zh-CN" : undefined,
    options: question.options,
    ans: question.ans,
    ansText,
    explain: question.explain ?? "",
    full: question.kind === "cloze" ? (question.source ?? "").replace("＿＿", () => ansText) : "",
    secName: bookLabel(question.book as BookKey) || "笔记",
    typeName: question.kind ? (typeName[question.kind] ?? "笔记测试") : "笔记测试",
    noteTitle: question.noteTitle,
    noteId: question.noteId,
  };
}

/** 一批笔记请求模型出题；失败时抛出可直接展示的中文原因 */
interface NoteQuizResponse {
  questions?: NoteQuizQuestion[];
  error?: { code?: string; message?: string };
}

export async function requestNoteQuestions(
  notes: Note[],
  avoid: string[] = [],
  focus: "general" | "difficult" = "general",
): Promise<NoteQuizQuestion[]> {
  const response = await fetch("/api/note-quiz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      notes: notes.map((note) => ({
        id: note.id,
        title: note.title,
        body: note.body,
        book: note.book,
        updatedAt: note.updatedAt,
      })),
      avoid: avoid.slice(0, 10),
      focus,
    }),
  });
  let payload: NoteQuizResponse | null = null;
  try {
    payload = (await response.json()) as NoteQuizResponse;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `出题失败（HTTP ${response.status}）`, { cause: payload?.error?.code });
  }
  return Array.isArray(payload?.questions) ? payload.questions : [];
}

export async function requestNoteQuizExplanations(
  questions: NoteQuizQuestion[],
  notesById: Map<string, Note>,
): Promise<Array<{ id: string; explain: string }>> {
  const response = await fetch("/api/note-quiz/explanations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      questions: questions.map((question) => ({
        id: question.id,
        kind: question.kind,
        stem: question.stem,
        source: question.source || question.jp,
        options: question.options,
        ans: question.ans,
        noteTitle: notesById.get(question.noteId)?.title ?? question.noteTitle,
        noteBody: notesById.get(question.noteId)?.body || notesById.get(question.noteId)?.source?.text || "",
        focusTags: question.focusTags,
      })),
    }),
  });
  let payload: { explanations?: Array<{ id: string; explain: string }>; error?: { message?: string } } | null = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    throw new Error(payload?.error?.message ?? `完善解析失败（HTTP ${response.status}）`);
  }
  return Array.isArray(payload?.explanations) ? payload.explanations : [];
}

interface GenerationState {
  running: boolean;
  total: number;
  processed: number;
  covered: number;
  added: number;
  message: string;
}

let generation: GenerationState = { running: false, total: 0, processed: 0, covered: 0, added: 0, message: "" };
const generationListeners = new Set<() => void>();

export function getNoteGeneration(): GenerationState {
  return generation;
}

export function subscribeNoteGeneration(listener: () => void): () => void {
  generationListeners.add(listener);
  return () => generationListeners.delete(listener);
}

function updateGeneration(changes: Partial<GenerationState>): void {
  generation = { ...generation, ...changes };
  for (const listener of generationListeners) listener();
}

/** 一次处理所有待出题笔记。逐批保存，切换应用视图后仍可继续。 */
export async function generatePendingNoteQuestions(notes: Note[]): Promise<void> {
  return generateNoteQuestions(notes, "general");
}

/** 为未处于掌握暂停期的笔记补充符合真题难点要求的新题。 */
export async function generateDifficultNoteQuestions(notes: Note[]): Promise<void> {
  return generateNoteQuestions(notes, "difficult");
}

async function generateNoteQuestions(notes: Note[], focus: "general" | "difficult"): Promise<void> {
  if (generation.running) return;
  const bank = loadNoteQuiz();
  const paused = activeNoteMastery(bank.mastery);
  const todo = focus === "difficult"
    ? notes.filter((note) => !paused.has(note.id))
    : pendingNotes(notes, bank.used).filter((note) => !paused.has(note.id));
  if (!todo.length) return;
  const batches = batchNoteQuizInputs(todo);
  updateGeneration({ running: true, total: todo.length, processed: 0, covered: 0, added: 0, message: "" });

  let lastError = "";
  let configurationError = false;
  const unresolved: Note[] = [];
  async function generateBatch(batch: Note[]): Promise<Note[]> {
    const latest = loadNoteQuiz();
    const active = activeNoteMastery(latest.mastery);
    const remaining = focus === "difficult"
      ? batch.filter((note) => !active.has(note.id))
      : pendingNotes(batch, latest.used).filter((note) => !active.has(note.id));
    if (!remaining.length) return [];
    const noteIds = new Set(remaining.map((note) => note.id));
    const avoid = focus === "difficult"
      ? latest.questions
          .filter((question) => noteIds.has(question.noteId))
          .map((question) => [question.stem, question.source || question.jp].filter(Boolean).join("｜"))
      : [];
    try {
      const questions = await requestNoteQuestions(remaining, avoid, focus);
      const missing: Note[] = [];
      for (const note of remaining) {
        const result = saveGeneratedQuestions([note], questions, focus === "difficult");
        updateGeneration({ covered: generation.covered + result.covered, added: generation.added + result.added });
        if (!result.covered) missing.push(note);
      }
      return missing;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      configurationError = error instanceof Error && error.cause === "MODEL_NOT_CONFIGURED";
      return remaining;
    }
  }
  try {
    for (const [index, batch] of batches.entries()) {
      updateGeneration({ message: `正在${focus === "difficult" ? "补充难点题" : "出题"}并复核 · 第 ${index + 1} / ${batches.length} 批` });
      unresolved.push(...await generateBatch(batch));
      updateGeneration({ processed: generation.processed + batch.length });
      if (configurationError) break;
    }
    if (!configurationError) {
      for (const [index, note] of unresolved.entries()) {
        updateGeneration({ message: `正在逐条重试未生成的笔记 · ${index + 1} / ${unresolved.length}` });
        await generateBatch([note]);
        if (configurationError) break;
      }
    }
  } finally {
    const { added, covered, total } = generation;
    const pending = total - covered;
    const result = focus === "difficult"
      ? `已补充 ${added} 道难点题，覆盖 ${covered} 条笔记`
      : `已生成 ${added} 道题，覆盖 ${covered} 条笔记`;
    const retry = pending ? `。本次有 ${pending} 条未生成${focus === "difficult" ? "，可再次补充难点题" : "，可重试待出题笔记"}` : "";
    updateGeneration({ running: false, message: `${result}${retry}。${lastError ? `出题遇到问题（${lastError}）` : ""}` });
  }
}

/** 普通练习优先未做题，其次练最久没复习的题；错题重刷优先最近的错题。 */
export function buildNoteQueue(
  mode: NoteQuizMode,
  questions: NoteQuizQuestion[],
  records: Record<string, QuizRecord>,
): string[] {
  const ids = questions.map((question) => question.id);
  if (mode === "noteswrong") {
    return ids
      .filter((id) => records[id]?.w)
      .sort((a, b) => (records[b]?.u ?? 0) - (records[a]?.u ?? 0))
      .slice(0, QUIZ_BATCH);
  }
  if (mode === "notesfresh") {
    return ids.filter((id) => !records[id]).slice(0, QUIZ_BATCH);
  }
  return ids
    .filter((id) => Boolean(records[id]) && !records[id].w)
    .sort((a, b) => records[a].u - records[b].u)
    .slice(0, QUIZ_BATCH);
}
