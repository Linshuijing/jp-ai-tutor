/**
 * 「可讲解文本」的唯一事实来源：客户端算偏移、服务端验偏移、测试造样本都走这里。
 *
 * 约定：
 *   正文          = paragraphs.join("\n\n")
 *   题目块        = 各题 `${number}．${stem}` + 每个选项一行 `${A-D}．${option}`，
 *                   题与题之间空行；无题目时为空串
 *   可讲解文本    = 正文 + "\n\n" + 题目块（无题目时等于正文，正文偏移保持不变）
 *
 * 改动本文件会同时影响前端选区偏移与服务端校验，必须三处（前端 / 服务端 / 测试）
 * 一起回归：npm run typecheck && npm test。
 */

/** @typedef {{number:number, stem:string, options:string[]}} QuestionLike */

/** 正文：段落之间以空行分隔。 */
export function canonicalText(a) {
  return a.paragraphs.join("\n\n");
}

/** 取当前文章的题目列表：完型或阅读，二者不会同时存在。 */
export function questionsOf(a) {
  if (Array.isArray(a.clozeQuestions) && a.clozeQuestions.length > 0) return a.clozeQuestions;
  if (Array.isArray(a.readingQuestions) && a.readingQuestions.length > 0) return a.readingQuestions;
  return [];
}

/** 题目块的规范化文本，不含正文。 */
export function questionBlock(a) {
  const questions = questionsOf(a);
  if (questions.length === 0) return "";
  return questions
    .map((q) =>
      [`${q.number}．${q.stem}`, ...q.options.map((option, i) => `${"ABCD"[i]}．${option}`)].join("\n"),
    )
    .join("\n\n");
}

/** 可讲解文本 = 正文 + 题目块；无题目时与 canonicalText 完全一致。 */
export function explainText(a) {
  const body = canonicalText(a);
  const block = questionBlock(a);
  return block ? `${body}\n\n${block}` : body;
}

/** 正文长度，即题目块的起始偏移（无题目时等于可讲解文本长度）。 */
export function bodyLength(a) {
  return canonicalText(a).length;
}

/**
 * 选区是「词或短语」还是「句子」。
 *
 * 只服务前端交互（默认提问、快捷问题、卡片文案），不参与服务端校验；
 * 判据是长度与句读符号，属于启发式判断，允许边界模糊：
 *   - 去掉首尾引号/括号后不超过 12 字
 *   - 不含句读、空白与换行
 */
export function isWordSelection(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return false;
  const core = trimmed.replace(/^[「『（(“"]+/, "").replace(/[」』）)”"]+$/, "");
  if (core.length === 0 || core.length > 12) return false;
  return !/[。．.！!？?、，,；;：:\s]/.test(core);
}

/** 题目块的绝对起始偏移。 */
export function quizStart(a) {
  const body = canonicalText(a);
  return questionBlock(a) ? body.length + 2 : body.length;
}

/** 偏移是否落在题目块内（用于服务端追加「非官方答案」提示）。 */
export function isQuizOffset(a, offset) {
  return questionsOf(a).length > 0 && offset >= quizStart(a);
}

/**
 * 题目块的排版坐标，供前端给每个可选中片段标注 data-base。
 * 返回值中的偏移与 explainText 完全同源，避免前端自行累加出错。
 *
 * @returns {{start:number, questions:Array<{
 *   number:number, numberText:string, numberBase:number,
 *   stem:string, stemBase:number,
 *   options:Array<{label:string, labelBase:number, text:string, textBase:number}>
 * }>}}
 */
export function questionLayout(a) {
  const body = canonicalText(a);
  const block = questionBlock(a);
  if (!block) return { start: body.length, questions: [] };

  let cursor = body.length + 2;
  const questions = questionsOf(a).map((q, qi) => {
    if (qi > 0) cursor += 2; // 题间空行
    const numberText = `${q.number}．`;
    const numberBase = cursor;
    const stemBase = numberBase + numberText.length;
    cursor = stemBase + q.stem.length;

    const options = q.options.map((opt, i) => {
      cursor += 1; // 换行
      const label = `${"ABCD"[i]}．`;
      const labelBase = cursor;
      const textBase = labelBase + label.length;
      cursor = textBase + opt.length;
      return { label, labelBase, text: opt, textBase };
    });

    return { number: q.number, numberText, numberBase, stem: q.stem, stemBase, options };
  });

  return { start: body.length + 2, questions };
}
