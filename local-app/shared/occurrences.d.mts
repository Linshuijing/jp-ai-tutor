/** 划词「历年出现」的检索结果（偏移基准由调用方传入的文本决定，前端用 explainText）。 */
export interface OccurrenceArticleLike {
  id: string;
  year: number;
  section: string;
  passageIndex: number;
  title: string;
  isDemo?: boolean;
  paragraphs: string[];
}

export interface FormMatch {
  start: number;
  end: number;
  form: string;
}

export interface Occurrence extends FormMatch {
  articleId: string;
  year: number;
  section: string;
  passageIndex: number;
  title: string;
  /** 是否在当前正在阅读的文章里 */
  current: boolean;
  /** 展示句；过长时以命中点为中心截窗 */
  sentence: string;
  sentenceStart: number;
  sentenceEnd: number;
  sentenceClamped: boolean;
}

export interface SentenceWindow {
  text: string;
  start: number;
  end: number;
  clamped: boolean;
}

export function sentenceAround(text: string, start: number, end: number): SentenceWindow;
export function findFormMatches(text: string, forms: string[]): FormMatch[];
export function findOccurrences(
  articles: OccurrenceArticleLike[],
  forms: string[],
  options?: { articleId?: string; max?: number; textOf?: (article: OccurrenceArticleLike) => string },
): Occurrence[];
export function countByYear(hits: Occurrence[]): Record<string, number>;
