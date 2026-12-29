import type { Article, QuestionItem } from "../types";
import type { Progress, Attempt } from "./review.mjs";
export function questionId(a: Article, q: QuestionItem): string;
export function grade(
  a: Article,
  choices: Record<number, number>,
  progress: Progress,
  at: number,
): { next: Progress; score: number; total: number };
export type ReviewItem = { article: Article; q: QuestionItem; last: Attempt };
export function diagnosis(
  a: Article[],
  progress: Progress,
  now: number,
): {
  wrong: ReviewItem[];
  due: ReviewItem[];
  stats: { kind: string; correct: number; count: number }[];
};
export function evidence(
  a: Article,
  q: QuestionItem,
): { text: string; start: number; end: number; source: string } | undefined;
