/**
 * 划词「历年出现」：在 2009—2026 全部真题（正文 + 题目块）里找一个词的每种词形，
 * 纯确定性字符串检索，不调用模型、不引入依赖。
 *
 * 口径：
 *   - 检索面与 explainText() 一致（正文 + 题目块），偏移可直接交给前端恢复高亮；
 *   - 同一位置多个词形命中时取最长的（「食べさせられた」不会被「食べ」抢走）；
 *   - 同一处出现只计一次；展示句按句读切出，过长时以「…」截窗；
 *   - 单假名词（に／で／は……）会把整篇都命中，没有查阅价值，直接不检索。
 */

const MIN_FORM_LENGTH = 2;
const SENTENCE_RADIUS = 60;
const MAX_HITS = 80;
const SENTENCE_END = /[。．！？!?]/;

/** 按句读与换行切出所在句；超长时以命中点为中心截窗并标 clamped。 */
export function sentenceAround(text, start, end) {
  let from = start;
  while (from > 0) {
    const ch = text[from - 1];
    if (ch === "\n" || SENTENCE_END.test(ch)) break;
    from -= 1;
  }
  let to = end;
  while (to < text.length) {
    const ch = text[to];
    to += 1;
    if (ch === "\n" || SENTENCE_END.test(ch)) break;
  }
  let clamped = false;
  if (end - from > SENTENCE_RADIUS) {
    from = Math.max(from, start - SENTENCE_RADIUS);
    clamped = true;
  }
  if (to - start > SENTENCE_RADIUS) {
    to = Math.min(to, end + SENTENCE_RADIUS);
    clamped = true;
  }
  return { text: text.slice(from, to), start: from, end: to, clamped };
}

/**
 * @param {string} text 被检索文本
 * @param {string[]} forms 词形（任意顺序）
 * @returns {Array<{start:number,end:number,form:string}>} 按位置排序、互不重叠、最长优先
 */
export function findFormMatches(text, forms) {
  const unique = [...new Set(forms.map((f) => String(f ?? "").normalize("NFC").trim()))]
    .filter((f) => f.length >= MIN_FORM_LENGTH)
    .sort((a, b) => b.length - a.length || a.localeCompare(b));
  if (unique.length === 0 || !text) return [];

  const matches = [];
  const taken = [];
  const overlaps = (start, end) => taken.some(([s, e]) => start < e && end > s);
  // 长词形先占位：短词形只在没被覆盖的位置生效
  for (const form of unique) {
    let at = text.indexOf(form);
    while (at >= 0) {
      const end = at + form.length;
      if (!overlaps(at, end)) {
        taken.push([at, end]);
        matches.push({ start: at, end, form });
      }
      at = text.indexOf(form, at + 1);
    }
  }
  return matches.sort((a, b) => a.start - b.start);
}

/**
 * @param {Array<{id:string,year:number,section:string,passageIndex:number,title:string,isDemo?:boolean}>} articles
 * @param {string[]} forms
 * @param {{articleId?:string, max?:number}} [options]
 */
export function findOccurrences(articles, forms, options = {}) {
  const limit = options.max ?? MAX_HITS;
  const hits = [];
  for (const article of articles) {
    if (article.isDemo || !Array.isArray(article.paragraphs)) continue;
    const text = options.textOf ? options.textOf(article) : article.paragraphs.join("\n\n");
    for (const match of findFormMatches(text, forms)) {
      const shaped = sentenceAround(text, match.start, match.end);
      hits.push({
        articleId: article.id,
        year: article.year,
        section: article.section,
        passageIndex: article.passageIndex,
        title: article.title,
        start: match.start,
        end: match.end,
        form: match.form,
        current: Boolean(options.articleId) && article.id === options.articleId,
        sentence: shaped.text,
        sentenceStart: shaped.start,
        sentenceEnd: shaped.end,
        sentenceClamped: shaped.clamped,
      });
    }
  }
  // 年份新→旧、篇目、位置；当前文章排最前（正在读的这篇最相关）
  hits.sort(
    (a, b) =>
      Number(b.current) - Number(a.current) ||
      b.year - a.year ||
      String(a.section).localeCompare(String(b.section)) ||
      a.passageIndex - b.passageIndex ||
      a.start - b.start,
  );
  return hits.slice(0, limit);
}

/** 按年份归并，供卡片上写「2019 年 3 处」 */
export function countByYear(hits) {
  const byYear = {};
  for (const hit of hits) byYear[String(hit.year)] = (byYear[String(hit.year)] ?? 0) + 1;
  return byYear;
}
