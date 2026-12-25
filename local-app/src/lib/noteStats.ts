/**
 * 笔记本统计快照的前端适配层。
 *
 * 这里只做两件事：
 *   1. 把「笔记标题 / 考点」解析成检索用的词形（依赖词表与考点清单）；
 *   2. 组装 `NoteStats` 并盖上语料指纹。
 * 真正的计数逻辑在 `shared/note-stats.mjs`（纯函数，有单测），本文件不重复实现。
 */

import { explainText } from "../../shared/explain-text.mjs";
import { allOccurrences, noteDataStamp, occurStat, pointStat } from "../../shared/note-stats.mjs";
import { noteFrequency, sortNotesByFrequency } from "../../shared/note-stats.mjs";
import type { Article } from "../types";
import type { Lexicon, LexiconContext } from "./lexicon";
import type { NoteKind, NoteStatSide, NoteStats } from "./notebook";
import type { PointListItem } from "./points";

/** 单条命中（明细面板用）：偏移基准是 explainText()，可直接交给 onJump */
export type NoteStatHit = {
  articleId: string;
  year: number;
  section: string;
  passageIndex: number;
  title: string;
  start: number;
  end: number;
  form: string;
  sentence: string;
  sentenceStart: number;
  sentenceEnd: number;
  sentenceClamped: boolean;
  /** 命中来自字面出现还是考点考查 */
  origin: "occur" | "point";
};

/** 去掉考点名里的装饰（～、括号补充、引号、空白），得到可字面检索的形式 */
export function plainExpression(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[～~「」『』【】\s]/g, "");
}

/** 值得检索的词形：长度 <2 的（单假名、单字）会把整篇命中，直接剔除 */
function usableForms(forms: string[]): string[] {
  const unique = [...new Set(forms.map((f) => f.normalize("NFC").trim()).filter((f) => f.length >= 2))];
  return unique.sort((a, b) => b.length - a.length || a.localeCompare(b));
}

/** 标题 → 检索词形：词表词条（辞书形 + 活用形）优先，词表未收录则退回标题本身 */
export function formsForTitle(lexicon: Lexicon | null, title: string, context?: LexiconContext): string[] {
  const trimmed = title.trim();
  // 注意：词表可能只给出单字词形（いぬ→犬、気が済む→気），过滤后会变成空数组，
  // 这时必须回退到「按标题字面检索」，否则整条笔记会没有统计
  const fromLexicon = usableForms(lexicon ? lexicon.formsOf(trimmed, context) : []);
  if (fromLexicon.length > 0) return fromLexicon;
  return usableForms([trimmed]);
}

export interface StatContext {
  articles: Article[];
  lexicon: Lexicon | null;
  pointsVersion: number;
  /** 当前正在读的文章：明细里把「本篇」排前面 */
  articleId?: string;
}

export function stampOf(ctx: StatContext): string {
  const real = ctx.articles.filter((article) => !article.isDemo);
  const years = real.map((article) => Number(article.year)).filter((year) => Number.isFinite(year));
  return noteDataStamp({
    articleCount: real.length,
    yearRange: years.length ? [Math.min(...years), Math.max(...years)] : [],
    lexiconSize: ctx.lexicon?.size ?? 0,
    lexiconRange: ctx.lexicon?.range,
    pointsVersion: ctx.pointsVersion,
  });
}

/** 字面出现统计（全量，不受卡片 80 条展示上限影响） */
export function occurSide(ctx: StatContext, forms: string[]): NoteStatSide | null {
  if (forms.length === 0) return null;
  return occurStat(ctx.articles, forms, { textOf: explainText, articleId: ctx.articleId }) as NoteStatSide;
}

/** 单词笔记的统计快照；词形不足 2 字（如单假名）时不产快照 */
export function wordStats(ctx: StatContext, title: string, context?: LexiconContext): NoteStats | null {
  const forms = formsForTitle(ctx.lexicon, title, context);
  const occur = occurSide(ctx, forms);
  if (!occur) return null;
  // 归并键必须是辞书形，否则「食べた」与「食べる」会各占一条；
  // 词表只收了词干，必须走 entryOf（精确 + 扫表）才能拿到
  const lemma = ctx.lexicon?.entryOf(title, context)?.lemma ?? title.trim();
  return {
    v: 1,
    kind: "word",
    key: lemma,
    dataStamp: stampOf(ctx),
    computedAt: Date.now(),
    forms,
    occur,
  };
}

/**
 * 语法笔记的统计快照：考频来自考点索引（`point` 不可空时），
 * 字面出现来自 patterns（考点无字面形式时退回表达式本身）。
 */
export function grammarStats(
  ctx: StatContext,
  input: { expression: string; point?: PointListItem | null },
): NoteStats {
  const expression = input.expression.trim();
  const point = input.point ?? null;
  const forms = usableForms(point?.patterns?.length ? point.patterns : [plainExpression(expression)]);
  const occur = occurSide(ctx, forms);
  const exam = point ? (pointStat(point) as NoteStatSide) : null;
  const key = point ? `point:${point.id}` : plainExpression(expression) || expression;
  return {
    v: 1,
    kind: "grammar",
    key,
    dataStamp: stampOf(ctx),
    computedAt: Date.now(),
    forms,
    ...(point ? { pointId: point.id, patterns: point.patterns ?? [] } : {}),
    occur,
    point: exam,
  };
}

/** 明细：按快照里存下的词形现算（不落库，展开才跑；全量约 1ms 量级） */
export function statHits(ctx: StatContext, stats: NoteStats | null | undefined): NoteStatHit[] | null {
  if (!stats?.forms?.length) return null;
  const hits = allOccurrences(ctx.articles, stats.forms, { textOf: explainText, articleId: ctx.articleId });
  return hits.map((hit) => ({
    articleId: hit.articleId,
    year: hit.year,
    section: hit.section,
    passageIndex: hit.passageIndex,
    title: hit.title,
    start: hit.start,
    end: hit.end,
    form: hit.form,
    sentence: hit.sentence,
    sentenceStart: hit.sentenceStart,
    sentenceEnd: hit.sentenceEnd,
    sentenceClamped: hit.sentenceClamped,
    origin: "occur",
  }));
}

/**
 * 搭配的词形：除了整串字面，还把「最后一个词」换成它的活用形。
 * 例：「気が済む」→ 気が済まない／気が済んだ；「手を貸す」→ 手を貸して。
 * 只按字面检索会大量漏计（句中几乎总是活用形）。
 */
export function phraseForms(lexicon: Lexicon | null, title: string): string[] {
  const literal = usableForms([title]);
  if (!lexicon) return literal;
  const hits = lexicon.scan(title);
  const last = [...hits].reverse().find((hit) => hit.entry && hit.start >= 0);
  if (!last) return literal;
  const prefix = title.slice(0, last.start);
  if (!prefix) return literal;
  const inflected = lexicon.formsOf(last.surface).map((form) => prefix + form);
  return usableForms([...literal, ...inflected]);
}

/**
 * 固定搭配 / 手动条目的统计：只算字面出现处数（考点不适用）。
 * 这样「固定搭配」本子也能按常考次数排序并显示徽标。
 */
export function phraseStats(ctx: StatContext, title: string): NoteStats | null {
  const forms = phraseForms(ctx.lexicon, title);
  const occur = occurSide(ctx, forms);
  if (!occur) return null;
  return {
    v: 1,
    kind: "text",
    key: title.trim(),
    dataStamp: stampOf(ctx),
    computedAt: Date.now(),
    forms,
    occur,
  };
}

export type { NoteKind, NoteStatSide, NoteStats };
export { noteFrequency, sortNotesByFrequency };
