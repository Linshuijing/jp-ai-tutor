import type { QuestionLike } from "./explain-text.mjs";

export interface QuizBlankAnchor {
  found: boolean;
  paragraphIndex: number;
  paragraph: string;
  before: string;
  after: string;
}

export interface QuizHit {
  paragraphIndex: number;
  snippet: string;
}

export interface OptionEvidence {
  label: string;
  text: string;
  literal: boolean;
  hits: QuizHit[];
  stem: string | null;
}

export interface QuizContext {
  section: string;
  question: QuestionLike;
  blank: QuizBlankAnchor | null;
  evidence: OptionEvidence[];
  total: number;
}

export interface QuizGuardResult {
  ok: boolean;
  problems: string[];
}

export function cnToNumber(raw: unknown): number | null;
export function normalizeJa(text: unknown): string;
export function parseQuestionRef(message: string, questions: Array<Pick<QuestionLike, "number">>): number | null;
export function questionAt(article: unknown, offset: number): QuestionLike | null;
export function blankAnchor(article: unknown, number: number): QuizBlankAnchor;
export function optionEvidence(article: unknown, option: string): Omit<OptionEvidence, "label" | "text">;
export function buildQuizContext(
  article: unknown,
  options?: {
    focus?: { start: number; end: number } | null;
    message?: string;
    history?: string;
  },
): QuizContext | null;
export function splitChatMessages(messages: Array<{ role: string; content: string }>): {
  current: string;
  history: string;
};
export function formatQuizContext(context: QuizContext | null): string;
export function checkReplyAgainstOptions(
  reply: string | null | undefined,
  question: Pick<QuestionLike, "options"> | null | undefined,
): QuizGuardResult;
