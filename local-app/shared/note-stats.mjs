/**
 * 笔记本「历年出现」统计：把划词检索（occurrences.mjs）的结果压成可存入笔记的计数快照。
 *
 * 为什么单独一层：
 *   - `findOccurrences` 默认只留 80 条（MAX_HITS），那是给卡片列表用的展示上限，
 *     直接拿它统计会把高频词的次数压到 80 以下。统计必须显式 `max: Infinity`。
 *   - 快照只存 `{total, articleCount, byYear}` 三个数字，不存命中明细：
 *     明细（原句、年份、篇目）在展开时按需现算，避免笔记库被几十万字符撑爆。
 */

import { countByYear, findOccurrences } from "./occurrences.mjs";

/**
 * 全量命中（不截断）。参数与 `findOccurrences` 一致，但忽略 `max`。
 * @param {import("./occurrences.d.mts").OccurrenceArticleLike[]} articles
 * @param {string[]} forms
 * @param {{articleId?:string, textOf?:(article:any)=>string}} [options]
 * @returns {import("./occurrences.d.mts").Occurrence[]}
 */
export function allOccurrences(articles, forms, options = {}) {
  return findOccurrences(articles, forms, { ...options, max: Number.POSITIVE_INFINITY });
}

/**
 * 命中列表 → 计数快照。
 * `articleCount` 按文章 id 去重：同一篇里出现 5 次只算 1 篇。
 * @param {import("./occurrences.d.mts").Occurrence[]} hits
 * @returns {{total:number, articleCount:number, byYear:Record<string,number>}}
 */
export function summarizeHits(hits) {
  const list = Array.isArray(hits) ? hits : [];
  const articleIds = new Set();
  for (const hit of list) articleIds.add(hit.articleId);
  return {
    total: list.length,
    articleCount: articleIds.size,
    byYear: countByYear(list),
  };
}

/**
 * 直接算出某个词（一组词形）的计数快照。
 * @param {import("./occurrences.d.mts").OccurrenceArticleLike[]} articles
 * @param {string[]} forms
 * @param {{articleId?:string, textOf?:(article:any)=>string}} [options]
 */
export function occurStat(articles, forms, options = {}) {
  return summarizeHits(allOccurrences(articles, forms, options));
}

/**
 * 考点侧考频：数据来自服务端考点索引（同句/同题只计一次），这里只做取整与拷贝，
 * 不重算 —— 前端没有 point-analysis 判读所需的全部输入，重算必然与服务端不一致。
 * @param {{count?:number, articleCount?:number, byYear?:Record<string,number>}} point
 */
export function pointStat(point) {
  return {
    total: Number(point?.count ?? 0),
    articleCount: Number(point?.articleCount ?? 0),
    byYear: { ...(point?.byYear ?? {}) },
  };
}

/**
 * 语料指纹：文章篇数 / 年份范围 / 词表条数与范围 / 考点数据版本。
 * 用来判断笔记里的快照是否过期（数据更新后不自动改写用户笔记，只提示「可重算」）。
 * @param {{articleCount?:number, yearRange?:number[], lexiconSize?:number, lexiconRange?:number[], pointsVersion?:number}} meta
 */
export function noteDataStamp(meta = {}) {
  const articleCount = Number(meta.articleCount ?? 0);
  const years = Array.isArray(meta.yearRange) ? meta.yearRange.map(Number) : [];
  const lexiconSize = Number(meta.lexiconSize ?? 0);
  const lexRange = Array.isArray(meta.lexiconRange) ? meta.lexiconRange.map(Number) : [];
  const pointsVersion = Number(meta.pointsVersion ?? 0);
  return [articleCount, years.join("-"), lexiconSize, lexRange.join("-"), pointsVersion].join("|");
}

/**
 * 一条笔记的「常考次数」：语法点优先取考点考查处数（同句/同题只计一次），
 * 其余（单词、固定搭配）取字面出现处数；没有统计快照返回 -1，排序时沉到最后。
 * @param {{point?:{total:number}|null, occur?:{total:number}|null}|null|undefined} stats
 */
export function noteFrequency(stats) {
  if (!stats) return -1;
  if (stats.point && Number.isFinite(Number(stats.point.total))) return Number(stats.point.total);
  if (stats.occur && Number.isFinite(Number(stats.occur.total))) return Number(stats.occur.total);
  return -1;
}

/**
 * 按「常考次数」降序排；次数相同按更新时间，便于同分时仍看到新内容在前。
 * @template {{updatedAt:number, stats?:any}} T
 * @param {T[]} notes
 * @returns {T[]}
 */
export function sortNotesByFrequency(notes) {
  return [...(notes ?? [])].sort(
    (a, b) => noteFrequency(b.stats) - noteFrequency(a.stats) || Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0),
  );
}
