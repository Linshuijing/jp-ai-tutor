#!/usr/bin/env node
/**
 * 把阅读题（Ⅱ.読解 A，21–40 题）幂等合并进 data/articles.json。
 *
 * - 按 id 命中已有阅读文章，写入 readingQuestions（覆盖式，幂等）
 * - 不新增文章、不改变顺序、不动正文与其它字段
 * - 维护一条自动生成的 notes，重复执行不会堆积
 *
 * 用法：node scripts/reading/apply.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, "..", "..");
const ARTICLE_FILE = join(APP_ROOT, "data", "articles.json");
const OUT_DIR = join(HERE, "out");

const NOTE_PREFIX = "题干与四选项由 PDF 文字层自动提取";

const entries = readdirSync(OUT_DIR)
  .filter((f) => /^reading-\d{4}\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(OUT_DIR, f), "utf8")))
  .sort((a, b) => a.year - b.year);

const EXPECTED_YEARS = 15;
if (entries.length !== EXPECTED_YEARS) {
  console.error(`期望 ${EXPECTED_YEARS} 个年份的阅读题数据，实际 ${entries.length} 个`);
  process.exit(1);
}

const flat = entries.flatMap((e) =>
  e.passages.map((p) => ({
    year: e.year,
    id: p.id,
    passageIndex: p.passageIndex,
    questions: p.questions,
    source: e.sources?.[0]?.locator ?? "",
  })),
);

if (flat.length !== 60) {
  console.error(`期望 60 篇阅读题目，实际 ${flat.length} 篇`);
  process.exit(1);
}

const seen = new Set();
for (const item of flat) {
  if (seen.has(item.id)) throw new Error(`重复 id：${item.id}`);
  seen.add(item.id);
  if (item.questions.length !== 5) throw new Error(`${item.id} 题数不是 5`);
  for (const q of item.questions) {
    if (q.options.length !== 4) throw new Error(`${item.id} q${q.number} 选项数不是 4`);
  }
}

const articles = JSON.parse(readFileSync(ARTICLE_FILE, "utf8"));
if (!Array.isArray(articles)) throw new Error("articles.json 顶层必须是数组");

const byId = new Map(articles.map((a) => [a.id, a]));
let applied = 0;
for (const item of flat) {
  const article = byId.get(item.id);
  if (!article) throw new Error(`文章不存在：${item.id}`);
  if (article.section !== "reading") throw new Error(`${item.id} 的 section 不是 reading`);
  if (article.passageIndex !== item.passageIndex) {
    throw new Error(`${item.id} passageIndex 不一致：数据 ${item.passageIndex} / 文章 ${article.passageIndex}`);
  }
  article.readingQuestions = item.questions;
  const notes = (Array.isArray(article.notes) ? article.notes : []).filter(
    (n) => !(typeof n === "string" && n.startsWith(NOTE_PREFIX)),
  );
  notes.push(`${NOTE_PREFIX}（${item.source || "用户提供 PDF"}），仅收题干与选项，不含答案。`);
  article.notes = notes;
  applied += 1;
}

const counts = articles.reduce((acc, a) => {
  acc[a.section] = (acc[a.section] ?? 0) + 1;
  return acc;
}, {});
const withQuestions = articles.filter((a) => a.section === "reading" && Array.isArray(a.readingQuestions) && a.readingQuestions.length > 0);

if (articles.length !== 106) throw new Error(`文章总数变为 ${articles.length}，应为 106`);
if (counts.reading !== 72 || counts.translation !== 18 || counts.cloze !== 16) {
  throw new Error(`文章分布异常：${JSON.stringify(counts)}`);
}
if (withQuestions.length !== 60) throw new Error(`带题目的阅读文章 ${withQuestions.length} 篇，应为 60`);

writeFileSync(ARTICLE_FILE, `${JSON.stringify(articles, null, 2)}\n`, "utf8");

console.log(`已写入 ${applied} 篇阅读题目（${entries[0].year}–${entries.at(-1).year}）`);
console.log("分布：", counts);
console.log(`带题目的阅读文章：${withQuestions.length} 篇`);
