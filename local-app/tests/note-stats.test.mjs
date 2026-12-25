import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// 与线上产物同源：发布目录里的统计逻辑、文章与词表
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { allOccurrences, summarizeHits, occurStat, pointStat, noteDataStamp, noteFrequency, sortNotesByFrequency } = await import(
  new URL("shared/note-stats.mjs", publishRoot)
);
const { explainText } = await import(new URL("shared/explain-text.mjs", publishRoot));

const readJson = async (path) => JSON.parse(await readFile(new URL(path, publishRoot), "utf8"));
const articles = await readJson("data/articles.json");
const lexicon = await readJson("data/lexicon.json");

const article = (id, year, paragraphs, extra = {}) => ({
  id,
  year,
  section: "reading",
  passageIndex: 1,
  title: `${year} 年 · 阅读 · 第 1 篇`,
  paragraphs,
  ...extra,
});


test("note-stats: 计数包含全部命中，不受 80 条展示上限影响", () => {
  // 120 处命中：若统计层误用默认 MAX_HITS=80，total 会被压到 80
  const text = Array.from({ length: 120 }, () => "ねこがいる。").join("");
  const hits = allOccurrences([article("a1", 2019, [text])], ["ねこ"]);
  assert.equal(hits.length, 120);

  const stat = summarizeHits(hits);
  assert.equal(stat.total, 120);
  assert.equal(stat.articleCount, 1, "同一篇里出现 120 次只算 1 篇");
  assert.deepEqual(stat.byYear, { "2019": 120 });
});


test("note-stats: articleCount 按篇去重、byYear 求和等于 total", () => {
  const list = [
    article("a1", 2018, ["ねこがいる。ねこがいる。"]),
    article("a2", 2019, ["ねこがいる。"]),
    article("a3", 2020, ["いぬがいる。"]),
  ];
  const stat = occurStat(list, ["ねこ"]);
  assert.equal(stat.total, 3);
  assert.equal(stat.articleCount, 2);
  assert.deepEqual(stat.byYear, { "2018": 2, "2019": 1 });
  const sum = Object.values(stat.byYear).reduce((a, b) => a + b, 0);
  assert.equal(sum, stat.total, "分年计数之和必须等于总处数");
});


test("note-stats: 单假名不检索、演示文章不计入、同位置同形不重复计数", () => {
  const demo = article("demo", 2026, ["ねこがいる。"], { isDemo: true });
  const real = article("a1", 2026, ["ねこがいる。"]);
  assert.equal(occurStat([demo], ["ねこ"]).total, 0, "演示文章不进统计");
  assert.equal(occurStat([real], ["に"]).total, 0, "单假名没有检索价值，直接不统计");
  // 同一词形重复传入不应把同一处算两次
  const hits = allOccurrences([real], ["ねこ", "ねこ"]);
  assert.equal(hits.length, 1);
});


test("note-stats: 最长词形优先，短词形不抢占重叠区间", () => {
  const real = article("a1", 2021, ["食べさせられた。"]);
  const hits = allOccurrences([real], ["食べ", "食べさせられた"]);
  assert.deepEqual(
    hits.map((h) => h.form),
    ["食べさせられた"],
    "重叠时只保留最长形式，统计处数不应被放大",
  );
});


test("note-stats: 真实语料上按词表词形统计「食べる」可得非零处数", () => {
  const entry = lexicon.entries["食べる"];
  assert.ok(entry, "词表应收录 食べる");
  const forms = ["食べる", ...(entry.f ?? [])];
  const stat = occurStat(articles, forms, { textOf: explainText });
  assert.ok(stat.total > 0, "真题语料里应能找到 食べる 的活用形");
  assert.ok(stat.articleCount > 0 && stat.articleCount <= stat.total);
  assert.equal(
    Object.values(stat.byYear).reduce((a, b) => a + b, 0),
    stat.total,
  );
});


test("note-stats: 考点考频只做取值拷贝，不重算", () => {
  const side = pointStat({ count: 5, articleCount: 3, byYear: { "2019": 2, "2020": 3 } });
  assert.deepEqual(side, { total: 5, articleCount: 3, byYear: { "2019": 2, "2020": 3 } });
  assert.deepEqual(pointStat(undefined), { total: 0, articleCount: 0, byYear: {} });
});


test("note-stats: 语料指纹随文章数、词表、考点版本变化", () => {
  const base = { articleCount: 106, yearRange: [2009, 2026], lexiconSize: 8563, lexiconRange: [2009, 2026], pointsVersion: 1 };
  const a = noteDataStamp(base);
  assert.equal(a, noteDataStamp({ ...base }));
  assert.notEqual(a, noteDataStamp({ ...base, articleCount: 107 }));
  assert.notEqual(a, noteDataStamp({ ...base, pointsVersion: 2 }));
});


test("note-stats: 常考次数优先取考点考查处数，其次字面出现处数", () => {
  assert.equal(noteFrequency(null), -1);
  assert.equal(noteFrequency(undefined), -1);
  assert.equal(noteFrequency({ occur: { total: 12 } }), 12);
  // 语法笔记：考点考查优先于字面出现
  assert.equal(noteFrequency({ point: { total: 5 }, occur: { total: 40 } }), 5);
  // 考点为 0 也是有效统计（确实没考过），不能退回字面出现
  assert.equal(noteFrequency({ point: { total: 0 }, occur: { total: 40 } }), 0);
});


test("note-stats: 按常考次数降序，无统计的沉到最后、同分按更新时间", () => {
  const notes = [
    { id: "a", updatedAt: 1, stats: { occur: { total: 3 } } },
    { id: "b", updatedAt: 2, stats: null },
    { id: "c", updatedAt: 3, stats: { point: { total: 9 } } },
    { id: "d", updatedAt: 9, stats: { occur: { total: 3 } } },
    { id: "e", updatedAt: 5 },
  ];
  assert.deepEqual(
    sortNotesByFrequency(notes).map((n) => n.id),
    ["c", "d", "a", "e", "b"],
    "9 → 3（新的在前）→ 3 → 无统计（按更新时间的旧→新）",
  );
  // 不改入参
  assert.deepEqual(notes.map((n) => n.id), ["a", "b", "c", "d", "e"]);
});
