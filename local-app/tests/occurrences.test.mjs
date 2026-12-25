import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// 与线上产物同源：发布目录里的检索逻辑、文章与词表
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { countByYear, findFormMatches, findOccurrences, sentenceAround } = await import(
  new URL("shared/occurrences.mjs", publishRoot)
);
const { canonicalText, explainText } = await import(new URL("shared/explain-text.mjs", publishRoot));

const readJson = async (path) => JSON.parse(await readFile(new URL(path, publishRoot), "utf8"));
const articles = await readJson("data/articles.json");
const lexicon = await readJson("data/lexicon.json");
const textOf = (article) => explainText(article);


test("occurrences: 多个词形同时检索，最长优先、互不重叠", () => {
  const text = "昨日りんごを食べた。無理やり食べさせられた。食べるのは好きだ。";
  const matches = findFormMatches(text, ["食べ", "食べた", "食べさせられた", "食べる"]);
  assert.deepEqual(
    matches.map((m) => m.form),
    ["食べた", "食べさせられた", "食べる"],
    "短词形「食べ」不得抢在长词形前面",
  );
  for (const m of matches) assert.equal(text.slice(m.start, m.end), m.form);
  // 重叠区间不重复计数
  for (let i = 1; i < matches.length; i += 1) assert.ok(matches[i].start >= matches[i - 1].end);
  // 单假名/单字词形没有查阅价值，不检索；重复词形去重
  assert.deepEqual(findFormMatches("にに行く", ["に", "に", " "]), []);
  assert.deepEqual(findFormMatches("", ["食べる"]), []);
});


test("occurrences: 展示句按句读切出，偏移可在原文里原样还原", () => {
  const text = "私は昨日、友達と一緒に映画を見に行った。とても面白かった。";
  const at = text.indexOf("映画");
  const whole = sentenceAround(text, at, at + 2);
  assert.equal(whole.text, "私は昨日、友達と一緒に映画を見に行った。");
  assert.equal(text.slice(whole.start, whole.end), whole.text);
  assert.equal(whole.clamped, false);
  // 超长句：以命中点为中心截窗并标记
  const long = "あ".repeat(200) + "映画" + "い".repeat(200) + "。";
  const clamped = sentenceAround(long, 200, 202);
  assert.equal(clamped.clamped, true);
  assert.ok(clamped.text.includes("映画"));
  assert.ok(clamped.text.length < long.length);
  assert.equal(long.slice(clamped.start, clamped.end), clamped.text);
});


test("occurrences: 真题语料里按词形检索，偏移与可讲解文本一致", () => {
  const entry = lexicon.entries["食べる"];
  assert.ok(entry && entry.f.length > 0, "词表应包含「食べる」的活用形");
  const forms = ["食べる", ...entry.f];
  const hits = findOccurrences(articles, forms, { textOf });
  assert.ok(hits.length >= 5, `「食べる」在真题里应出现多次，实际 ${hits.length}`);

  const byId = new Map(articles.map((a) => [a.id, a]));
  const years = new Set(hits.map((h) => h.year));
  assert.ok(years.size >= 3, "应跨多个年份出现");
  let withQuestions = 0;
  for (const hit of hits) {
    const article = byId.get(hit.articleId);
    assert.ok(article && !article.isDemo);
    const text = textOf(article);
    // 命中偏移：切片必须正好是命中的词形
    assert.equal(text.slice(hit.start, hit.end), hit.form);
    // 展示句：偏移还原一致，且确实包含命中
    assert.equal(text.slice(hit.sentenceStart, hit.sentenceEnd), hit.sentence);
    assert.ok(hit.sentenceStart <= hit.start && hit.end <= hit.sentenceEnd);
    if (hit.start >= canonicalText(article).length) withQuestions += 1;
  }
  // 题目块也在检索面内（与划选讲解的范围一致）
  assert.ok(withQuestions > 0, "应有命中落在题目区");
  // 同一位置只计一次
  const positions = new Set(hits.map((h) => `${h.articleId}#${h.start}`));
  assert.equal(positions.size, hits.length);
  // 分年统计之和等于命中数
  assert.equal(Object.values(countByYear(hits)).reduce((n, v) => n + v, 0), hits.length);
  // 排序：年份新→旧（未指定当前文章时）
  for (let i = 1; i < hits.length; i += 1) assert.ok(hits[i - 1].year >= hits[i].year);
  // 指定当前文章：本篇命中排最前并被标记
  const focusId = hits[0].articleId;
  const focused = findOccurrences(articles, forms, { textOf, articleId: focusId });
  assert.ok(focused[0].current && focused[0].articleId === focusId);
  assert.ok(focused.filter((h) => h.current).every((h) => h.articleId === focusId));
  const firstOther = focused.findIndex((h) => !h.current);
  assert.ok(focused.slice(0, firstOther).every((h) => h.current), "本篇命中应全部排在其他年份前面");
  // 上限生效
  assert.ok(findOccurrences(articles, forms, { textOf, max: 3 }).length <= 3);
  // 演示文章不是真题，不参与检索；无有效词形时返回空
  assert.deepEqual(findOccurrences([{ ...byId.get(focusId), isDemo: true }], forms, { textOf }), []);
  assert.deepEqual(findOccurrences(articles, ["に"], { textOf }), []);
});
