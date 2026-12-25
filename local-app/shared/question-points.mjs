/**
 * 题目 → 考点反查：划到某道完型/阅读题时，回答「这道题考的是哪个考点，同考点还考过哪里」。
 *
 * 数据全部来自 buildPointIndex 的命中表（与考点地图同源），这里只做反查与归并，
 * 不调用模型。判读（第几种用法）沿用 analyzeHits，与考点地图里的口径一致。
 */

import { analyzeHits } from "./point-analysis.mjs";

/** 每个考点最多列出多少处「同考点还考过」 */
const MAX_RELATED = 12;

const KIND_RANK = { usage: 0, blank: 1, body: 2 };

function primaryAnalysis(hit) {
  const slot = hit.kind === "usage" ? "passage" : "self";
  return hit.analyses?.find((a) => a.slot === slot) ?? hit.analyses?.[0];
}

/**
 * @param {ReturnType<typeof normalizePointData>} data
 * @param {ReturnType<typeof buildPointIndex>} index
 * @param {ReturnType<typeof normalizePointAnalyses>|null} analyses
 * @param {{corpusHash?:string}} options
 * @returns {{points:Array<object>}}
 */
export function questionPoints(data, index, analyses, articleId, number, options = {}) {
  const found = [];

  for (const point of data.points) {
    const hits = index.byId[point.id]?.hits ?? [];
    const quizHits = hits.filter((hit) => hit.quiz && hit.quiz.number === number);
    const own = quizHits.filter((hit) => hit.articleId === articleId);
    if (own.length === 0) continue;

    const section = data.sections.find((s) => s.id === point.section);
    const judged = analyzeHits(own, point, analyses, { corpusHash: options.corpusHash });
    const primary = judged.hits.map((hit) => ({
      kind: hit.kind,
      usage: primaryAnalysis(hit) ?? null,
      start: hit.start,
      end: hit.end,
    }));

    // 同考点在别的题目里还考过哪里（按题目去重，不含本题）
    const related = [];
    const seen = new Set();
    for (const hit of quizHits) {
      const key = `${hit.articleId}#${hit.quiz.number}`;
      if (hit.articleId === articleId && hit.quiz.number === number) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      related.push({
        articleId: hit.articleId,
        year: hit.year,
        section: hit.section,
        passageIndex: hit.passageIndex,
        number: hit.quiz.number,
        kind: hit.kind,
        start: hit.start,
        end: hit.end,
      });
    }

    const byYear = {};
    for (const item of related) byYear[String(item.year)] = (byYear[String(item.year)] ?? 0) + 1;

    found.push({
      point: {
        id: point.id,
        name: point.name,
        group: point.group,
        sectionNo: section?.no ?? "",
        sectionTitle: section?.title ?? "",
      },
      here: primary,
      relatedCount: related.length,
      relatedByYear: byYear,
      related: related.slice(0, MAX_RELATED),
    });
  }

  // 辨析题优先（考法最直接），其次按同考点考过的题目数从多到少
  found.sort(
    (a, b) =>
      Math.min(...a.here.map((h) => KIND_RANK[h.kind] ?? 9)) - Math.min(...b.here.map((h) => KIND_RANK[h.kind] ?? 9)) ||
      b.relatedCount - a.relatedCount,
  );

  return { points: found };
}
