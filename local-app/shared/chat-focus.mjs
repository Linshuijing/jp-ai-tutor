/**
 * 对话选区的确定性定位：把 UTF-16 偏移转换成人能读、模型也不会误解的片段。
 *
 * 问题来源：用户只选了一个「に」时，原文节选里往往还有多个同形假名。
 * 如果提示词只给「当前关注：に」，模型无法知道是哪一个，只能反问用户。
 * 这里用 ⟦ ⟧ 标出确切位置，并附上所在句，位置信息不依赖模型自行检索。
 */

const SENTENCE_END = /[。．！？!?]/;
const MARK_OPEN = "⟦";
const MARK_CLOSE = "⟧";

/**
 * @param {string} text 可讲解文本（explainText 的输出）
 * @param {number} start 选区起点（UTF-16，左闭）
 * @param {number} end 选区终点（UTF-16，右开）
 * @param {{radius?:number}} [options] 定位片段在选区前后各保留多少字符
 * @returns {{marked:string,sentence:string,sentenceStart:number,sentenceEnd:number}|null}
 */
export function focusContext(text, start, end, options = {}) {
  const source = String(text ?? "");
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > source.length ||
    start >= end
  ) {
    return null;
  }

  const radius = Number.isInteger(options.radius) && options.radius >= 0 ? options.radius : 36;

  let sentenceStart = start;
  while (sentenceStart > 0) {
    const previous = source[sentenceStart - 1];
    if (previous === "\n" || SENTENCE_END.test(previous)) break;
    sentenceStart -= 1;
  }

  let sentenceEnd = end;
  while (sentenceEnd < source.length) {
    const current = source[sentenceEnd];
    sentenceEnd += 1;
    if (current === "\n" || SENTENCE_END.test(current)) break;
  }

  const from = Math.max(sentenceStart, start - radius);
  const to = Math.min(sentenceEnd, end + radius);
  const marked = `${source.slice(from, start)}${MARK_OPEN}${source.slice(start, end)}${MARK_CLOSE}${source.slice(end, to)}`;
  const sentence = source.slice(sentenceStart, sentenceEnd).replace(/\n+$/, "");

  return { marked, sentence, sentenceStart, sentenceEnd };
}
