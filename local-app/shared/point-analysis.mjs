/**
 * 判读结果与命中的合并：服务端只读 data/point-analyses.json，不调用模型。
 *
 * 分账口径：
 *   主判读 = 辨析题取 passage 槽位，空位题/正文取 self 槽位。
 *   主判读为 "other" → other 桶；缺判读 → missing 桶；其余按手册用法 key 归桶。
 *   三个特殊桶与手册用法桶之和恒等于命中数。
 */

import { createHash } from "node:crypto";

import { freeItem, keysForHit, slotKey } from "./point-items.mjs";

const sha1 = (text) => createHash("sha1").update(String(text)).digest("hex");

export const OTHER_KEY = "other";
export const MISSING_KEY = "missing";


/** 语料指纹：与导出脚本共用，用于判断判读是否基于旧语料 */
export function corpusFingerprint(articles) {
  const hash = createHash("sha1");
  for (const article of articles) {
    const questions = article.clozeQuestions?.length ?? article.readingQuestions?.length ?? 0;
    hash.update(`${article.id}|${(article.paragraphs ?? []).join("").length}|${questions}\n`);
  }
  return hash.digest("hex").slice(0, 12);
}


/** 考点用法指纹：用法 key 集合变了，旧判读整体失效 */
export function usageFingerprint(keys) {
  return sha1(keys.join(",")).slice(0, 12);
}


export function normalizePointAnalyses(raw) {
  if (!raw || typeof raw !== "object") throw new Error("point-analyses.json 顶层必须是对象");
  if (!raw.points || typeof raw.points !== "object") throw new Error("point-analyses.json 缺少 points");
  return {
    version: Number(raw.version ?? 1),
    promptVersion: Number(raw.promptVersion ?? 1),
    harness: String(raw.harness ?? "external"),
    generatedAt: String(raw.generatedAt ?? ""),
    corpusHash: String(raw.corpusHash ?? ""),
    points: raw.points,
    free: raw.free && typeof raw.free === "object" ? raw.free : {},
  };
}


function emptyJudgment(slot) {
  return { slot, usage: null, label: "", meaning: "", reason: "", confidence: 0, missing: true };
}


/**
 * 把判读并进一个考点的命中，并统计用法分布。
 *
 * @param {Array<object>} hits
 * @param {{id:string, usages:Array<{key:string,label:string}>}} point
 * @param {ReturnType<typeof normalizePointAnalyses>|null} analyses
 */
export function analyzeHits(hits, point, analyses, options = {}) {
  const keys = point.usages.map((u) => String(u.key));
  const fingerprint = usageFingerprint(keys);
  const bundle = analyses?.points?.[point.id];
  // 用法指纹不一致时不猜：整体降级为「未判读」
  const items = bundle && bundle.usageFingerprint === fingerprint ? bundle.items : null;

  let totalSlots = 0;
  let filledSlots = 0;
  const counts = new Map();

  const enriched = hits.map((hit) => {
    const hitKeys = keysForHit(hit, point);
    totalSlots += hitKeys.length;
    const judgments = hitKeys.map((entry) => {
      const found = items?.[entry.key];
      if (!found) return emptyJudgment(entry.slot);
      filledSlots += 1;
      return {
        slot: entry.slot,
        usage: found.usage ?? null,
        label: String(found.label ?? ""),
        meaning: String(found.meaning ?? ""),
        reason: String(found.reason ?? ""),
        confidence: Number(found.confidence ?? 0),
        missing: false,
      };
    });

    const primarySlot = hit.kind === "usage" ? "passage" : "self";
    const primary = judgments.find((j) => j.slot === primarySlot) ?? judgments[0];
    const bucket = !primary || primary.missing ? MISSING_KEY : primary.usage === OTHER_KEY ? OTHER_KEY : primary.usage;
    counts.set(bucket, (counts.get(bucket) ?? 0) + 1);

    return { ...hit, analyses: judgments };
  });

  const usageStats = point.usages.map((u) => ({
    key: String(u.key),
    label: u.label,
    count: counts.get(String(u.key)) ?? 0,
  }));
  usageStats.push({ key: OTHER_KEY, label: "非本考点用法", count: counts.get(OTHER_KEY) ?? 0, special: true });
  usageStats.push({ key: MISSING_KEY, label: "未判读", count: counts.get(MISSING_KEY) ?? 0, special: true });

  return {
    hits: enriched,
    usageStats,
    analysis: {
      available: Boolean(items),
      coverage: totalSlots === 0 ? 0 : Math.round((filledSlots / totalSlots) * 1000) / 1000,
      analysedSlots: filledSlots,
      totalSlots,
      harness: analyses?.harness ?? "",
      generatedAt: analyses?.generatedAt ?? "",
      corpusStale: Boolean(
        analyses?.corpusHash && options.corpusHash && analyses.corpusHash !== options.corpusHash,
      ),
    },
  };
}


/** 手册外辨析题：条目由 freeItem 生成，判读来自 analyses.free */
export function analyzeFreeQuestions(refs, analyses) {
  return refs.map((ref) => {
    const item = freeItem(ref);
    const judgments = item.slots.map((slot) => {
      const found = analyses?.free?.[slotKey(item, slot)];
      if (!found) return emptyJudgment(slot.id);
      return {
        slot: slot.id,
        usage: null,
        label: String(found.label ?? ""),
        meaning: String(found.meaning ?? ""),
        reason: String(found.reason ?? ""),
        confidence: Number(found.confidence ?? 0),
        missing: false,
      };
    });
    return {
      articleId: ref.articleId,
      year: ref.year,
      section: ref.section,
      passageIndex: ref.passageIndex,
      number: ref.number,
      start: ref.start,
      end: ref.end,
      stem: ref.stem,
      target: ref.target,
      relation: ref.relation,
      passage: ref.passage,
      options: ref.options,
      analyses: judgments,
    };
  });
}
