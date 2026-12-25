export const NOTE_QUIZ_MAX_NOTES: number;
export const NOTE_QUIZ_MAX_QUESTIONS: number;
export const NOTE_QUIZ_MAX_PER_NOTE: number;
export const NOTE_QUIZ_MAX_PER_GROUP_NOTE: number;
export const NOTE_QUIZ_TITLE_CHARS: number;
export const NOTE_QUIZ_BODY_CHARS: number;
export const NOTE_QUIZ_MAX_INPUT_CHARS: number;
export const NOTE_QUIZ_MASTERY_MS: number;
export const NOTE_QUIZ_SYSTEM_PROMPT: string;

export type NoteMastery = Record<string, { at: number; mastered: boolean }>;

export interface NoteQuizMergeResult {
  v: 1;
  used: Record<string, number>;
  questions: any[];
  ratings: Record<string, number>;
  mastery: NoteMastery;
}

/** 笔记版本键：`id@updatedAt` */
export function noteKey(note: any): string;

/** 还没出过题的笔记 */
export function pendingNotes<T>(notes: T[], used: unknown): T[];

/** 清单类笔记：一条笔记里列了 3 条以上「表达：释义」的近义表达 */
export function isGroupNote(note: unknown): boolean;

/** 清单类笔记里的条目（「表达：释义」行） */
export function groupNoteEntries(note: unknown): string[];

/** 清单类笔记出几题：每 2 个表达 1 题，2—4 题 */
export function groupNoteQuestionCount(note: unknown): number;

export function batchNoteQuizInputs<T extends { title: string; body: string }>(notes: T[]): T[][];

export function activeNoteMastery(mastery: NoteMastery, now?: number): Map<string, number>;

/** 服务端：拼模型消息 */
export function buildNoteQuizMessages(notes: any[], avoid?: string[]): { role: string; content: string }[];

export function stripCodeFence(text: unknown): string;

/** 题目 id：笔记 id + 题干决定，重复生成不产生重复题 */
export function noteQuizId(noteId: string, stem: string): string;

/** 题干归一化（NFKC + 去空白标点），用于跨批次去重 */
export function questionStemKey(stem: unknown): string;

/** 题目内容指纹：题干 + 例句 + 选项组合 */
export function questionContentKey(question: unknown): string;

/** 正确项是否复现题干、例句中的答案或独占题干点出的表达 */
export function isSelfAnsweringQuestion(stem: unknown, options: unknown, ans: unknown, jp?: unknown): boolean;

/** 低价值题：问原形/词形，或四个选项只是同一个词的不同活用 */
export function isLowValueQuestion(stem: unknown, options: unknown): boolean;

/** 解析把正确项安在错误字母上（如答案是 D 却写「A项符合」） */
export function hasMisalignedExplanation(ans: unknown, explain: unknown): boolean;

/**
 * 解析与选项内容对不上：strict=true 时解析里出现字母指代即算；
 * 否则要求解析引用正确选项原文，且不得把「符合／正确」安到干扰项上。
 */
export function isExplanationInconsistent(question: unknown, strict?: boolean): boolean;

/** 统一过滤：送分题、考词形的题、解析错位的题、内容重复的题 */
export function sanitizeNoteQuestions(questions: unknown, options?: { strict?: boolean }): any[];

/** 过滤存量题、评分和对应的已出题标记 */
export function sanitizeNoteQuizBank(bank: { used: unknown; questions: unknown; ratings: unknown; mastery?: unknown }): Omit<NoteQuizMergeResult, "v">;

/** 合并生成结果：replaceNoteIds 先清旧题，再按 id/题干去重 */
export function mergeNoteQuestions(
  current: unknown,
  incoming: unknown,
  replaceNoteIds?: string[],
): { questions: any[]; added: number; skipped: number };

/** 服务端：清洗模型输出 */
export function normalizeNoteQuizOutput(
  content: unknown,
  notes: any[],
  onDrop?: (reason: string) => void,
): { questions: any[]; dropped: number };

/** 合并两份笔记题数据（本机 + 备份） */
export function mergeNoteQuiz(current: unknown, incoming: unknown): NoteQuizMergeResult;
