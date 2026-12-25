/** 笔记本「历年出现」计数快照：只存数字与检索形式，不存命中明细。 */
export interface NoteStatSide {
  /** 处数 */
  total: number;
  /** 覆盖的真题篇数（按文章 id 去重） */
  articleCount: number;
  /** { "2019": 3, … } */
  byYear: Record<string, number>;
}

export interface OccurrenceArticleLike {
  id: string;
  year: number;
  section: string;
  passageIndex: number;
  title: string;
  isDemo?: boolean;
  paragraphs: string[];
}

export interface OccurrenceHit {
  articleId: string;
  year: number;
  section: string;
  passageIndex: number;
  title: string;
  start: number;
  end: number;
  form: string;
  current: boolean;
  sentence: string;
  sentenceStart: number;
  sentenceEnd: number;
  sentenceClamped: boolean;
}

export function allOccurrences(
  articles: OccurrenceArticleLike[],
  forms: string[],
  options?: { articleId?: string; textOf?: (article: OccurrenceArticleLike) => string },
): OccurrenceHit[];

export function summarizeHits(hits: OccurrenceHit[]): NoteStatSide;

export function occurStat(
  articles: OccurrenceArticleLike[],
  forms: string[],
  options?: { articleId?: string; textOf?: (article: OccurrenceArticleLike) => string },
): NoteStatSide;

export function pointStat(point?: {
  count?: number;
  articleCount?: number;
  byYear?: Record<string, number>;
}): NoteStatSide;

export function noteDataStamp(meta?: {
  articleCount?: number;
  yearRange?: number[];
  lexiconSize?: number;
  lexiconRange?: number[];
  pointsVersion?: number;
}): string;

export function noteFrequency(stats?: { point?: { total: number } | null; occur?: { total: number } | null } | null): number;

export function sortNotesByFrequency<T extends { updatedAt: number; stats?: any }>(notes: T[]): T[];
