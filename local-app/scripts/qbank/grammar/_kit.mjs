/**
 * 语法题库公共构造器。
 *
 * 题库的四种题型在这里收口，保证：
 *   - 题干模板统一（用法指认 / 同词异用法 / 语境填空 / 成分指认）
 *   - same 题的四个选项全部含目标词（这是「用法相同」题成立的前提）
 *
 * 每道题只写「内容」，id / 完整句 / 章节名由 scripts/qbank/build.mjs 统一生成。
 */

/** 从「助词「に」」这类标签里取出目标词；标签没有引号时返回空串 */
export function targetOf(point) {
  const m = String(point).match(/「([^」]+)」/);
  return m ? m[1] : "";
}

/** 同用法题的目标词：优先取考点标签里的引号，其次取例句里 〖〗 标出的部分 */
function sameTarget(point, jp) {
  const fromPoint = targetOf(point);
  if (fromPoint) return fromPoint;
  const m = String(jp).match(/〖([^〗]+)〗/);
  return m ? m[1] : String(point);
}

/** 用法指认：句中的「X」是什么含义？target 用于考点标签本身不含引号时显式指定 */
export function u(point, jp, cn, options, ans, explain, target) {
  return {
    type: "usage",
    point,
    stem: `句中的「${target || targetOf(point)}」是什么含义？`,
    jp,
    cn,
    options,
    ans,
    explain,
  };
}

/**
 * 同词异用法：四个选项都含目标词，只有一项与例句用法相同。
 *
 * `opts.stem` 可整句改写题干；`opts.target` 是「四个选项都含」的校验片段。
 * れる・られる 这类题的四个选项是不同动词，只能约定一个共同片段（如「れ」），
 * 题干里仍然写完整形式「れる・られる」。
 */
export function s(point, jp, cn, options, ans, explain, opts = {}) {
  const target = opts.target || sameTarget(point, jp);
  return {
    type: "same",
    point,
    stem: opts.stem || `哪句的用法与例句中的「${target}」相同？`,
    jp,
    cn,
    options,
    ans,
    explain,
    target,
  };
}

/** 语境填空：把助词/形式名词/补助动词挖空 */
export function b(point, jp, cn, options, ans, explain) {
  return { type: "blank", point, stem: "选出最恰当的一项填入＿＿＿", jp, cn, options, ans, explain };
}

/** 成分指认：句中的哪个成分表示某种用法 */
export function p(point, label, jp, cn, options, ans, explain) {
  return { type: "part", point, stem: `句中的哪个成分表示「${label}」？`, jp, cn, options, ans, explain };
}
