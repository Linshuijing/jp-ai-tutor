import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  blankAnchor,
  buildQuizContext,
  checkReplyAgainstOptions,
  cnToNumber,
  formatQuizContext,
  normalizeJa,
  optionEvidence,
  parseQuestionRef,
  questionAt,
  splitChatMessages,
} from "../shared/quiz-context.mjs";
import { questionLayout, quizStart } from "../shared/explain-text.mjs";


const articles = JSON.parse(
  await readFile(new URL("../data/articles.json", import.meta.url), "utf8"),
);

/** 2013 完型：第 4 题选项全部为语法形式，是「选项不在正文出现」的典型样本。 */
const cloze = articles.find((a) => a.year === 2013 && a.section === "cloze");
/** 有阅读题的文章，用于验证字面命中与空位缺失两条分支。 */
const reading = articles.find(
  (a) => a.section === "reading" && Array.isArray(a.readingQuestions) && a.readingQuestions.length > 0,
);


test("中文数字与阿拉伯数字都能转成题号", () => {
  assert.equal(cnToNumber("四"), 4);
  assert.equal(cnToNumber("十"), 10);
  assert.equal(cnToNumber("十四"), 14);
  assert.equal(cnToNumber("二十"), 20);
  assert.equal(cnToNumber("7"), 7);
  assert.equal(cnToNumber("甲"), null);
});


test("能从「第四题为什么选B」这类口语提问里识别题号", () => {
  const questions = cloze.clozeQuestions;
  assert.equal(parseQuestionRef("第四题为什么选B", questions), 4);
  assert.equal(parseQuestionRef("第4题为什么选B", questions), 4);
  assert.equal(parseQuestionRef("（4）に入れるのはどれか", questions), 4);
  assert.equal(parseQuestionRef("14题怎么判断", questions), 14);
  // 题号越界或与题目无关时不误判
  assert.equal(parseQuestionRef("这篇文章主旨是什么", questions), null);
  assert.equal(parseQuestionRef("第99题", questions), null);
});


test("多轮对话里后出现的题号优先", () => {
  const questions = cloze.clozeQuestions;
  const message = "第三题选什么\n那第四题呢";
  assert.equal(parseQuestionRef(message, questions), 4);
});


test("选区偏移落在题目块时能定位到具体题目", () => {
  const layout = questionLayout(cloze);
  assert.equal(questionAt(cloze, quizStart(cloze) + 1)?.number, 1);

  // 第 4 题题干的起始偏移（与前端 data-base 同源）
  const fourth = layout.questions[3];
  assert.equal(questionAt(cloze, fourth.stemBase + 1)?.number, 4);
  // 第 4 题选项 D 的文本区
  const optionD = fourth.options[3];
  assert.equal(questionAt(cloze, optionD.textBase)?.number, 4);

  // 正文偏移不应被当成题目
  assert.equal(questionAt(cloze, 0), null);
  // 末题之后的偏移（题目块结束）仍归属末题，不越界报错
  const last = layout.questions[layout.questions.length - 1];
  const lastOption = last.options[last.options.length - 1];
  assert.equal(questionAt(cloze, lastOption.textBase + 1)?.number, last.number);
});


test("空位检索只在正文里做，能定位到第 4 空所在段落", () => {
  const anchor = blankAnchor(cloze, 4);
  assert.equal(anchor.found, true);
  assert.equal(anchor.paragraphIndex, 2);
  assert.match(anchor.paragraph, /同じ体積の体（4）/);
  // 空位前后窗口是原文的连续片段
  assert.ok(anchor.paragraph.includes(anchor.before));
  assert.ok(anchor.after.startsWith("、体の出っ張り部分"));

  // 不存在的题号
  assert.equal(blankAnchor(cloze, 99).found, false);
});


test("四个语法形式选项在正文均无字面出现，且不误报词干", () => {
  for (const option of cloze.clozeQuestions[3].options) {
    const evidence = optionEvidence(cloze, option);
    assert.equal(evidence.literal, false, `${option} 不应在正文出现`);
    assert.equal(evidence.hits.length, 0);
  }
});


test("词汇或短语类选项能在正文检索到字面位置", () => {
  const paragraph = "彼は毎朝その下を歩いて駅へ向かうのだが、つぼみが開いた。";
  const article = { paragraphs: [paragraph] };
  const evidence = optionEvidence(article, "つぼみ");
  assert.equal(evidence.literal, true);
  assert.equal(evidence.hits[0].paragraphIndex, 0);
  assert.match(evidence.hits[0].snippet, /つぼみ/);

  // 归一化后仍能命中全半角差异
  assert.equal(optionEvidence(article, "つほみ").literal, false);
  assert.equal(optionEvidence({ paragraphs: ["ＡＢＣです"] }, "ABC").literal, true);
});


test("buildQuizContext 可从消息题号触发，并给出封闭选项集", () => {
  const context = buildQuizContext(cloze, { message: "第四题为什么选B" });
  assert.ok(context);
  assert.equal(context.question.number, 4);
  assert.deepEqual(context.question.options, [
    "であると",
    "であっても",
    "であろうと",
    "であるのに",
  ]);
  assert.equal(context.blank.found, true);
  assert.equal(context.evidence.length, 4);
  assert.ok(context.evidence.every((item) => item.literal === false));
});


test("显式题号优先于界面残留的选区", () => {
  const layout = questionLayout(cloze);
  // 引用框还停在第 1 题的题干上，但用户明确问第 4 题
  const firstStem = layout.questions[0].stemBase + 1;

  const context = buildQuizContext(cloze, {
    focus: { start: firstStem, end: firstStem + 5 },
    message: "第四题为什么选B",
  });
  assert.equal(context.question.number, 4);

  // 没有题号时回落到选区位置
  const byFocus = buildQuizContext(cloze, {
    focus: { start: firstStem, end: firstStem + 5 },
    message: "这个选项什么意思",
  });
  assert.equal(byFocus.question.number, 1);
});


test("splitChatMessages 把当前消息与历史分开", () => {
  const { current, history } = splitChatMessages([
    { role: "user", content: "第四题为什么选B" },
    { role: "assistant", content: "结论：选 B…" },
    { role: "user", content: "为什么不选这个" },
    { role: "assistant", content: "…" },
    { role: "user", content: "在这里的用法是什么？" },
  ]);
  assert.equal(current, "在这里的用法是什么？");
  assert.match(history, /第四题为什么选B/);
  assert.match(history, /为什么不选这个/);
  assert.doesNotMatch(current, /第四题/);
});


test("换到新题划选后，历史题号不得覆盖当前选区", () => {
  const layout = questionLayout(cloze);
  const optionB = layout.questions[5].options[1]; // 第 6 题 B「わけは」

  // 线上真实序列：先问第 4 题，再划选第 6 题的「わけは」问用法
  const messages = [
    { role: "user", content: "第四题为什么选B" },
    { role: "assistant", content: "结论：选 B…" },
    { role: "user", content: "为什么不选这个" },
    { role: "assistant", content: "…" },
    { role: "user", content: "在这里的用法是什么？" },
  ];

  const { current, history } = splitChatMessages(messages);
  const context = buildQuizContext(cloze, {
    focus: { start: optionB.textBase, end: optionB.textBase + 3 },
    message: current,
    history,
  });
  assert.equal(context.question.number, 6);
  assert.deepEqual(context.question.options, ["ままは", "わけは", "ゆえは", "のは"]);
});


test("若把历史拼进当前消息，就会退回旧题号（这正是上一版的缺陷）", () => {
  const layout = questionLayout(cloze);
  const optionB = layout.questions[5].options[1];
  const context = buildQuizContext(cloze, {
    focus: { start: optionB.textBase, end: optionB.textBase + 3 },
    message: "第四题为什么选B\n为什么不选这个\n在这里的用法是什么？",
  });
  // 记录成因：历史题号被当成当前题号，覆盖了新选区
  assert.equal(context.question.number, 4);
});


test("没有新划选时，历史题号用于延续追问", () => {
  const context = buildQuizContext(cloze, {
    focus: null,
    message: "那C呢",
    history: "第四题为什么选B",
  });
  assert.equal(context.question.number, 4);
});


test("当前消息的题号仍高于历史与选区", () => {
  const layout = questionLayout(cloze);
  const optionB = layout.questions[5].options[1];
  const context = buildQuizContext(cloze, {
    focus: { start: optionB.textBase, end: optionB.textBase + 3 },
    message: "第四题怎么选",
    history: "第六题的わけは是什么",
  });
  assert.equal(context.question.number, 4);
});


test("buildQuizContext 在无题目或不相关提问时保持静默", () => {
  const noQuestions = articles.find(
    (a) => !a.clozeQuestions?.length && !a.readingQuestions?.length,
  );
  assert.equal(buildQuizContext(noQuestions, { message: "第四题" }), null);
  assert.equal(buildQuizContext(cloze, { message: "这篇文章主旨是什么" }), null);
});


test("阅读题的检索上下文不带空位，但保留选项字面证据", () => {
  const q = reading.readingQuestions[0];
  const context = buildQuizContext(reading, { message: `第${q.number}题` });
  assert.ok(context);
  assert.equal(context.blank, null);
  assert.equal(context.evidence.length, q.options.length);
});


test("格式化后的提示词包含封闭选项集、空位原文与作答约束", () => {
  const text = formatQuizContext(buildQuizContext(cloze, { message: "第四题" }));
  assert.match(text, /【本题范围：封闭选项集】/);
  assert.match(text, /B\. であっても/);
  assert.match(text, /【空位原文】正文第 3 段/);
  assert.match(text, /同じ体積の体（4）/);
  assert.match(text, /【选项—原文关联检索】/);
  assert.match(text, /正文无字面出现/);
  assert.match(text, /不得给出表中没有的形式/);
});


test("校验能抓出截图里的错误：答「なら」并标为选项 B", () => {
  const question = cloze.clozeQuestions[3];
  const reply =
    "结论：第（4）空选「なら」（即选项B），是 AI 根据上下文语义与语法的推断，不是官方答案。";
  const result = checkReplyAgainstOptions(reply, question);
  assert.equal(result.ok, false);
  // 「なら」既不在选项集，也不等于选项 B 的「であっても」
  assert.ok(result.problems.some((p) => p.includes("なら")));
  assert.ok(result.problems.some((p) => p.includes("であっても")));
});


test("校验能抓出「选「なら」」这种不带字母的越界答案", () => {
  const question = cloze.clozeQuestions[3];
  const result = checkReplyAgainstOptions("应选「なら」更自然。", question);
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((p) => p.includes("四个选项里没有")));
});


test("合法回答（字母与文本一致）通过校验", () => {
  const question = cloze.clozeQuestions[3];
  const good = [
    "结论：选 C「であろうと」。",
    "第（4）空应选 C. であろうと，因为「体（4）」承接的是让步条件。",
    "A「であると」表顺接，B「であっても」表逆接让步，C「であろうと」与后续「体の出っ張り部分が少なく」构成「无论…都…」的让步，D「であるのに」表转折，故选 C「であろうと」。",
  ];
  for (const reply of good) {
    const result = checkReplyAgainstOptions(reply, question);
    assert.equal(result.ok, true, `误报：${reply}\n${result.problems.join("；")}`);
  }
});


test("排除性表述不被误判为答案声明", () => {
  const question = cloze.clozeQuestions[3];
  const reply = "不能选「なら」，因为本题没有这个形式；应选 C「であろうと」。";
  const result = checkReplyAgainstOptions(reply, question);
  assert.equal(result.ok, true, result.problems.join("；"));
});


test("无选项或空回答时不报错", () => {
  assert.equal(checkReplyAgainstOptions("随便说点什么", null).ok, true);
  assert.equal(checkReplyAgainstOptions("随便说点什么", { options: [] }).ok, true);
  assert.equal(checkReplyAgainstOptions("", cloze.clozeQuestions[3]).ok, true);
});


test("normalizeJa 统一全半角并去掉空白", () => {
  assert.equal(normalizeJa("（４） 体 の"), "(4)体の");
  assert.equal(normalizeJa("ＡＢＣ"), "ABC");
});
