/**
 * 日语复合动词（複合動詞）候选识别规则。
 *
 * 形态素分析器（kuromoji）不把「書き連ねる」当一个词：会切成
 * 書き（書く・連用形）+ 連ね（連ねる）+ た，划词时就会分别显示「写」和「罗列」。
 * 复合动词的标准构成是「前项动词连用形 + 后项动词」，
 * 因此相邻两个动词 token 满足“前项为連用形”即可作为候选，
 * 再由模型判定是否为固定复合动词并补读音、释义（临时组合、补助动词、可能形等会被否掉）。
 *
 * 纯函数，无依赖：构建脚本与 node --test 共用。
 */

/** 后项为这些动词时属于补助动词/助动词，不构成复合动词 */
export const COMPOUND_AUXILIARY = new Set([
  "いる",
  "ある",
  "しまう",
  "くる",
  "来る",
  "いく",
  "行く",
  "おく",
  "みる",
  "見る",
  "くれる",
  "もらう",
  "やる",
  "いただく",
  "くださる",
  "なさる",
  "いらっしゃる",
]);

/** 前项是「する / 来る」的连用形（し／き）时不算复合动词 */
const SURU_KURU = new Set(["する", "為る", "来る", "くる"]);

/** 口语缩约（〜ちゃう／〜じゃう＝〜てしまう）不是复合动词 */
const CONTRACTED = /(ちゃう|じゃう)$/;

/**
 * 判断相邻两个 token 是否构成复合动词候选。
 * @param {{pos?:string, pos_detail_1?:string, conjugated_form?:string, basic_form?:string, surface_form?:string}} prev
 * @param {{pos?:string, pos_detail_1?:string, basic_form?:string, surface_form?:string}} next
 * @returns {{base:string, surface:string, head:string, tail:string}|null}
 */
export function compoundVerbCandidate(prev, next) {
  if (!prev || !next) return null;
  if (prev.pos !== "動詞" || next.pos !== "動詞") return null;
  if (prev.conjugated_form !== "連用形") return null;
  const prevBase = prev.basic_form && prev.basic_form !== "*" ? prev.basic_form : prev.surface_form;
  const nextBase = next.basic_form && next.basic_form !== "*" ? next.basic_form : next.surface_form;
  if (!prevBase || !nextBase) return null;
  if (SURU_KURU.has(prevBase)) return null;
  if (COMPOUND_AUXILIARY.has(nextBase)) return null;
  if (prevBase === nextBase) return null;
  if (CONTRACTED.test(nextBase)) return null;
  const head = prev.surface_form ?? "";
  const surface = `${head}${next.surface_form ?? ""}`;
  if (surface.length < 3) return null;
  return { base: `${head}${nextBase}`, surface, head, tail: nextBase };
}
