/**
 * 题目「选项 ↔ 原文」关联检索层。确定性文本处理，不调用模型、不引入依赖。
 *
 * 为什么需要这一层：
 *   答疑模型若只拿到「一小段字符窗口 + 用户口头转述的题目」，就会凭语感作答，
 *   出现「答案根本不在 A—D 四个选项里」的幻觉。典型例子：2013 完型第 4 题的
 *   选项是 であると／であっても／であろうと／であるのに，回答却给出「なら」。
 *   所以答案必须由服务端先检索出封闭选项集与原文证据，再交给模型判断。
 *
 * 本模块提供四件事：
 *   1. 定位用户问的是哪一题：当前消息里的显式题号优先，其次是当前选区，
 *      再次是更早消息里的题号（用于延续追问），最后按消息里抄录的选项全文反查
 *   2. 在正文里定位该题的空位锚点与所在段落（完型题）
 *   3. 逐项检索每个选项在正文中的字面出现 / 词干出现，形成证据表
 *   4. 校验模型回答是否引用了选项集之外的形式
 *
 * 术语与边界：
 *   - 正文 = paragraphs.join（shared/explain-text.mjs 的 canonicalText）
 *   - 题目块 = 题干与选项，位于可讲解文本末尾
 *   - 正文与题目块都含「（4）」这类标记，因此空位检索只扫 paragraphs，
 *     绝不扫 explainText，否则会定位到题目块里的题干。
 */

import { questionLayout, questionsOf } from "./explain-text.mjs";

const ASCII_LABELS = "ABCD";
const CN_DIGIT = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 单题最多保留的字面命中数，避免长选项在多段反复出现时证据膨胀。 */
const MAX_HITS = 4;

/** 空位前后各保留的原文长度（字符）。 */
const BLANK_WINDOW = 100;

/**
 * 中文数字或阿拉伯数字转整数，支持「四」「十」「十四」「二十」「4」。
 * 无法识别时返回 null，调用方需自行忽略。
 */
export function cnToNumber(raw) {
  const s = String(raw ?? "").trim();
  if (/^[0-9]{1,2}$/.test(s)) return Number(s);
  if (s === "十") return 10;
  const m = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
  if (m) return (m[1] ? CN_DIGIT[m[1]] : 1) * 10 + (m[2] ? CN_DIGIT[m[2]] : 0);
  return CN_DIGIT[s] ?? null;
}

/**
 * 日文文本归一化：NFKC 统一全半角（「（」→「(」「．」→「.」），并去掉所有空白。
 *
 * 注意：归一化会改变字符串长度，因此**不能**用归一化后的索引去切原文。
 * 需要展示原文片段时，由 snippetOf 按长度比例折算，且只用于展示、不参与校验。
 */
export function normalizeJa(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, "");
}

/**
 * 从用户消息里识别题号。按「第N题 → （N） → N题」的优先级匹配，
 * 同一优先级内取**最后一个**命中，保证多轮对话中新题号覆盖旧题号。
 *
 * @param {string} message
 * @param {Array<{number:number}>} questions 当前文章的题目，用于过滤非法题号
 * @returns {number|null}
 */
export function parseQuestionRef(message, questions) {
  const text = String(message ?? "");
  const list = Array.isArray(questions) ? questions : [];
  if (!text || list.length === 0) return null;

  const valid = new Set(list.map((q) => q.number));
  const patterns = [
    /第\s*([0-9]{1,2}|[一二三四五六七八九十]{1,3})\s*(?:题|題|問|问|空|小题)/g,
    /[（(]\s*([0-9]{1,2}|[一二三四五六七八九十]{1,3})\s*[)）]/g,
    /(?:空|题|題|問)\s*([0-9]{1,2})\s*(?:的)?\s*(?:选项|選項|答案)/g,
    /([0-9]{1,2})\s*(?:题|題|問)/g,
  ];

  for (const pattern of patterns) {
    const hits = [];
    for (const m of text.matchAll(pattern)) {
      const n = cnToNumber(m[1]);
      if (n !== null && valid.has(n)) hits.push(n);
    }
    if (hits.length > 0) return hits[hits.length - 1];
  }
  return null;
}

/**
 * 选区落在哪一题上。用 questionLayout 的绝对偏移判断，与前端 data-base 同源。
 * 选区在正文里返回 null。
 *
 * @returns {{number:number, stem:string, options:string[]}|null}
 */
export function questionAt(article, offset) {
  if (!Number.isInteger(offset)) return null;
  const layout = questionLayout(article);
  if (layout.questions.length === 0 || offset < layout.start) return null;
  const source = questionsOf(article);

  for (const item of layout.questions) {
    const last = item.options[item.options.length - 1];
    const end = last ? last.textBase + last.text.length : item.stemBase + item.stem.length;
    if (offset >= item.numberBase && offset <= end) {
      return source.find((q) => q.number === item.number) ?? null;
    }
  }
  return null;
}

/**
 * 题干里的空位标记：「（4）」「(ア)」「( イ )」。
 * 只识别 1—2 位的数字、片假名或字母，避免把普通括号内容当空位。
 */
export function blankMarkerOf(stem) {
  const m = /[（(]\s*([アイウエオかカA-Da-d0-9]{1,2})\s*[)）]/.exec(String(stem ?? ""));
  return m ? m[1] : null;
}

/** 空位标记是否真实存在于正文（NFKC 去空白后比较，兼容全半角与空格）。 */
export function hasBlankInBody(article, marker) {
  if (!marker) return false;
  const needle = `(${normalizeJa(marker)})`;
  const paragraphs = Array.isArray(article?.paragraphs) ? article.paragraphs : [];
  return paragraphs.some((p) => normalizeJa(p).includes(needle));
}

/**
 * 在正文中定位空位标记（完型是「（4）」，阅读填空是「（ア）」），返回所在段落与空位前后原文。
 * 找不到时 found 为 false —— 这本身就是有效信息（可能是无空位的词汇题或理解题）。
 *
 * @param {object} article
 * @param {number|string} marker 题号或片假名标记
 */
export function blankAnchor(article, marker) {
  const paragraphs = Array.isArray(article?.paragraphs) ? article.paragraphs : [];
  const target = String(marker ?? "").trim();
  const empty = { found: false, paragraphIndex: -1, paragraph: "", before: "", after: "" };
  if (!target) return empty;

  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`[（(]\\s*${escaped}\\s*[)）]`);
  for (let i = 0; i < paragraphs.length; i += 1) {
    const paragraph = paragraphs[i];
    const m = re.exec(paragraph);
    if (!m) continue;
    return {
      found: true,
      paragraphIndex: i,
      paragraph,
      before: paragraph.slice(Math.max(0, m.index - BLANK_WINDOW), m.index),
      after: paragraph.slice(m.index + m[0].length, m.index + m[0].length + BLANK_WINDOW),
    };
  }
  return empty;
}

/**
 * 归一化索引折算回原文位置，用于截取证据片段。
 * 只作展示，不参与任何一致性校验，因此允许近似。
 */
function snippetOf(raw, normalized, index, length) {
  const ratio = normalized.length === 0 ? 0 : raw.length / normalized.length;
  const start = Math.max(0, Math.round(index * ratio) - 20);
  const end = Math.min(raw.length, Math.round((index + length) * ratio) + 20);
  return raw.slice(start, end);
}

/**
 * 单个选项在正文中的检索结果。
 *
 * literal 为真表示选项文本在正文有完整字面出现（多见于词汇题、阅读题）。
 * 完型语法题通常 literal 为假 —— 空位本身被挖掉，选项自然不出现。此时回退到
 * 词干检索（であっても → であっ），命中与否都是接续判断的线索。
 *
 * @returns {{literal:boolean, hits:Array<{paragraphIndex:number, snippet:string}>, stem:string|null}}
 */
export function optionEvidence(article, option) {
  const needle = normalizeJa(option);
  const paragraphs = Array.isArray(article?.paragraphs) ? article.paragraphs : [];
  const hits = [];

  if (needle.length > 0) {
    for (let i = 0; i < paragraphs.length && hits.length < MAX_HITS; i += 1) {
      const normalized = normalizeJa(paragraphs[i]);
      let from = 0;
      while (hits.length < MAX_HITS) {
        const index = normalized.indexOf(needle, from);
        if (index < 0) break;
        hits.push({
          paragraphIndex: i,
          snippet: snippetOf(paragraphs[i], normalized, index, needle.length),
        });
        from = index + needle.length;
      }
    }
  }

  let stem = null;
  if (hits.length === 0 && needle.length >= 3) {
    for (const candidate of [needle.slice(0, -1), needle.slice(1)]) {
      if (candidate.length < 2) continue;
      if (paragraphs.some((p) => normalizeJa(p).includes(candidate))) {
        stem = candidate;
        break;
      }
    }
  }

  return { literal: hits.length > 0, hits, stem };
}

/** 消息里直接抄了某个选项全文时，反查它属于哪一题。 */
function matchByOptionText(message, questions) {
  const text = normalizeJa(message);
  if (text.length < 3) return null;
  for (const question of questions) {
    for (const option of question.options) {
      const needle = normalizeJa(option);
      if (needle.length >= 3 && text.includes(needle)) return question;
    }
  }
  return null;
}

/**
 * 从对话消息里拆出「当前消息」与「更早的 user 消息」。
 *
 * 为什么必须拆：题号解析若直接吃整段历史拼接串，历史里的「第四题」会压过
 * 用户刚划选的新位置 —— 用户切到第 6 题，上下文却仍停在第 4 题。
 * 历史题号只应在「没有新选区、也没有新题号」时用于延续追问。
 *
 * @param {Array<{role:string, content:string}>} messages
 * @returns {{current:string, history:string}}
 */
export function splitChatMessages(messages) {
  const userTexts = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.role === "user" && typeof m.content === "string")
    .map((m) => m.content);
  return {
    current: userTexts[userTexts.length - 1] ?? "",
    history: userTexts.slice(0, -1).join("\n"),
  };
}

/**
 * 汇总一道题的检索上下文。未触发题目模式（文章无题目、未定位到题号）时返回 null，
 * 调用方应保持原有答疑行为，不要强行注入。
 *
 * 题目定位是四层优先级，越靠前越能代表用户此刻的意图：
 *   1. 当前消息里明确写出的题号（「第四题」）
 *   2. 当前选区落在哪一题（用户刚划选的位置，说明关注点已转移）
 *   3. 更早消息里的题号（延续追问「那 C 呢」，但不得覆盖新选区）
 *   4. 当前消息里抄录的选项全文反查
 *
 * @param {object} article
 * @param {{focus?:{start:number,end:number}|null, message?:string, history?:string}} [options]
 * @returns {null|{section:string, question:object, blank:object|null, evidence:Array<object>, total:number}}
 */
export function buildQuizContext(article, options = {}) {
  const questions = questionsOf(article);
  if (questions.length === 0) return null;

  const { focus = null, message = "", history = "" } = options;

  let question = null;

  const currentNumber = parseQuestionRef(message, questions);
  if (currentNumber !== null) {
    question = questions.find((q) => q.number === currentNumber) ?? null;
  }

  // 选区先于历史：用户划选了第 6 题的选项，就不该再被上一轮的第 4 题带走
  if (!question && focus && Number.isInteger(focus.start)) {
    question = questionAt(article, focus.start);
  }

  if (!question && history) {
    const historyNumber = parseQuestionRef(history, questions);
    if (historyNumber !== null) {
      question = questions.find((q) => q.number === historyNumber) ?? null;
    }
  }

  if (!question) question = matchByOptionText(message, questions);
  if (!question) return null;

  const isCloze = Array.isArray(article.clozeQuestions) && article.clozeQuestions.length > 0;
  const blank = isCloze ? blankAnchor(article, question.number) : null;
  const evidence = question.options.map((text, i) => ({
    label: ASCII_LABELS[i],
    text,
    ...optionEvidence(article, text),
  }));

  return { section: article.section, question, blank, evidence, total: questions.length };
}

/**
 * 把检索结果格式化成提示词片段。字段名与措辞固定，便于模型稳定理解，
 * 也便于测试对结构做断言。
 */
export function formatQuizContext(context) {
  if (!context) return "";
  const { question, blank, evidence } = context;
  const lines = [];

  lines.push("【本题范围：封闭选项集】");
  lines.push(`第 ${question.number} 题：${question.stem}`);
  question.options.forEach((option, i) => lines.push(`${ASCII_LABELS[i]}. ${option}`));
  lines.push("");

  if (blank && blank.found) {
    lines.push(`【空位原文】正文第 ${blank.paragraphIndex + 1} 段（服务端定位，原文未改写）`);
    lines.push(`"""${blank.paragraph}"""`);
    lines.push("");
  }

  lines.push("【选项—原文关联检索】服务端逐项在正文中检索的结果，不是模型推断：");
  for (const item of evidence) {
    if (item.literal) {
      const where = item.hits
        .map((h) => `第 ${h.paragraphIndex + 1} 段「…${h.snippet}…」`)
        .join("；");
      lines.push(`${item.label}. ${item.text} → 正文有字面出现：${where}`);
    } else if (item.stem) {
      lines.push(
        `${item.label}. ${item.text} → 正文无完整字面出现；共同词干「${item.stem}」在正文出现，可作接续线索`,
      );
    } else {
      lines.push(
        `${item.label}. ${item.text} → 正文无字面出现、无共同词干；只能依据空位前后接续与句意判断`,
      );
    }
  }
  lines.push("");

  lines.push("【作答约束】");
  lines.push("1. 用户问的是某个选项的词义、用法或接续时，按语法问题解释即可，不必给出答案选择；可以引用表外的近义或相关形式作对比，不受第 2 条限制。");
  lines.push("2. 用户问「选哪个」「为什么选某项」「某题答案」时，结论只能取自上表 A—D 的字面文本，逐字一致；不得给出表中没有的形式，也不得自造第五个选项。");
  lines.push("3. 引用原文时必须逐字复制【空位原文】或全文中的片段，不得改写、拼接或凭记忆复述。");
  lines.push("4. 四项都不理想时，明确说明并指出最接近的一项，仍不得引入选项外的形式。");
  return lines.join("\n");
}

/** 引号内容是否与某个选项等价（允许「A．であると」这类带标号、带前后缀的写法）。 */
function matchesAnyOption(quoted, normalizedOptions) {
  if (!quoted) return false;
  return normalizedOptions.some((option) => {
    if (!option) return false;
    if (quoted === option) return true;
    if (quoted.length < 2 || option.length < 2) return false;
    return quoted.includes(option) || option.includes(quoted);
  });
}

/**
 * 校验回答是否落在封闭选项集内。
 *
 * 只覆盖三类高置信表述，宁可漏报也不误报（误报会给正常回答加噪音）：
 *   a.「なら」（即选项B）     —— 文本与字母并列，可精确对照
 *   b. 选项B（なら）／选项B：なら
 *   c. 应选B「であっても」
 *   d. 选「なら」            —— 无字母，只校验文本是否属于选项集
 *
 * 否定语境（「不能选」「不要选」）会被跳过，避免把排除性表述当成答案声明。
 *
 * @returns {{ok:boolean, problems:string[]}}
 */
export function checkReplyAgainstOptions(reply, question) {
  const options = Array.isArray(question?.options) ? question.options : [];
  if (options.length === 0) return { ok: true, problems: [] };

  const text = String(reply ?? "");
  const normalizedOptions = options.map(normalizeJa);
  const problems = [];

  const claimPatterns = [
    {
      re: /[「『]([^」』]{1,30})[」』]\s*[（(]\s*(?:即|就是|也就是)?\s*(?:选项|選項)?\s*([A-D])\s*[）)]/g,
      labelIndex: 2,
      textIndex: 1,
    },
    {
      re: /(?:选项|選項)\s*([A-D])\s*(?:是|为|為|即|：|:|，|,)?\s*[「『]([^」』]{1,30})[」』]/g,
      labelIndex: 1,
      textIndex: 2,
    },
    {
      re: /(?:应选|应当选|应该选|倾向(?:性判断)?(?:选|是)|答案是|答案为|故选)\s*([A-D])\s*(?:项|选项)?\s*[「『]([^」』]{1,30})[」』]/g,
      labelIndex: 1,
      textIndex: 2,
    },
  ];

  for (const { re, labelIndex, textIndex } of claimPatterns) {
    for (const m of text.matchAll(re)) {
      const index = ASCII_LABELS.indexOf(m[labelIndex]);
      if (index < 0 || index >= options.length) continue;
      const quoted = m[textIndex].trim();
      if (!matchesAnyOption(normalizeJa(quoted), [normalizedOptions[index]])) {
        problems.push(
          `回答把「${quoted}」标为选项 ${m[labelIndex]}，但本题选项 ${m[labelIndex]} 实际是「${options[index]}」`,
        );
      }
    }
  }

  for (const m of text.matchAll(
    /(?:应选|应当选|应该选|倾向(?:性判断)?(?:选|是)|答案是|答案为|故选|选)\s*[「『]([^」』]{1,30})[」』]/g,
  )) {
    const quoted = normalizeJa(m[1]);
    if (quoted.length === 0) continue;
    if (matchesAnyOption(quoted, normalizedOptions)) continue;
    // 否定语境下的「选」不是答案声明
    const before = text.slice(Math.max(0, m.index - 6), m.index);
    if (/[不未别非勿没]/.test(before)) continue;
    problems.push(`回答把「${m[1].trim()}」当作答案，但本题四个选项里没有这个形式`);
  }

  const unique = [...new Set(problems)];
  return { ok: unique.length === 0, problems: unique };
}
