/**
 * 判读条目与槽位的构造：导出脚本与运行期读取共用，保证 analysisKey 完全一致。
 *
 * 键 = `${itemId}|${slotId}|${sha1(slotText).slice(0,8)}`
 * 条目 id = `${articleId}|${kind}|q${number}` 或 `${articleId}|body|b${start}`
 */

import { createHash } from "node:crypto";

const sha1 = (text) => createHash("sha1").update(String(text)).digest("hex");


function usageItemFromQuiz(articleId, quiz, target) {
  const slots = [];
  if (quiz.passage?.text) slots.push({ id: "passage", text: quiz.passage.text });
  for (const option of quiz.options) slots.push({ id: option.label, text: option.text });
  return {
    id: `${articleId}|usage|q${quiz.number}`,
    type: "usage",
    target: quiz.quoted ?? target ?? "",
    relation: quiz.sameOrDifferent ?? "same",
    stem: quiz.stem,
    slots,
  };
}


/** 用法辨析题条目（绑定考点） */
export function usageItem(hit, point) {
  return usageItemFromQuiz(hit.articleId, hit.quiz, point?.name);
}


/** 手册外用法辨析题条目（ref 来自 indexUsageQuestions().free） */
export function freeItem(ref) {
  return usageItemFromQuiz(
    ref.articleId,
    {
      number: ref.number,
      stem: ref.stem,
      quoted: ref.target,
      sameOrDifferent: ref.relation,
      passage: ref.passage,
      options: ref.options,
    },
    null,
  );
}


/** 空位题条目 */
export function blankItem(hit, point) {
  const quiz = hit.quiz;
  return {
    id: `${hit.articleId}|blank|q${quiz.number}`,
    type: "blank",
    target: point?.name ?? "",
    stem: quiz.stem,
    blank: { before: quiz.blank?.before ?? "", after: quiz.blank?.after ?? "" },
    options: quiz.options.map((o) => ({ label: o.label, text: o.text })),
    slots: [{ id: "self", text: `（${quiz.marker ?? quiz.number}）` }],
  };
}


/** 正文条目 */
export function bodyItem(hit, point) {
  return {
    id: `${hit.articleId}|body|b${hit.start}`,
    type: "body",
    target: point?.name ?? "",
    sentence: hit.sentence,
    slots: [{ id: "self", text: hit.sentence }],
  };
}


/** 任意命中 → 判读条目 */
export function itemForHit(hit, point) {
  if (hit.kind === "usage") return usageItem(hit, point);
  if (hit.kind === "blank") return blankItem(hit, point);
  return bodyItem(hit, point);
}


/** 条目 + 槽位 → analysisKey */
export function slotKey(item, slot) {
  return `${item.id}|${slot.id}|${sha1(slot.text).slice(0, 8)}`;
}


/** 一个命中涉及的全部 analysisKey（按槽位） */
export function keysForHit(hit, point) {
  const item = itemForHit(hit, point);
  return item.slots.map((slot) => ({ slot: slot.id, key: slotKey(item, slot) }));
}
