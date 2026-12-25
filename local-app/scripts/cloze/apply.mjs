#!/usr/bin/env node
/**
 * 把完型填空条目幂等合并进 data/articles.json。
 * - 已存在的 section === "cloze" 条目按 id 覆盖
 * - 新年份插入到该年份现有条目之后，保持年份整体有序
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = join(HERE, "..", "..");
const ARTICLE_FILE = join(APP_ROOT, "data", "articles.json");
const OUT_DIR = join(HERE, "out");
const DATA_DIR = join(HERE, "data");

const entries = [
  ...readdirSync(OUT_DIR)
    .filter((f) => /^cloze-\d{4}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(OUT_DIR, f), "utf8"))),
  ...readdirSync(DATA_DIR)
    .filter((f) => /^\d{4}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(DATA_DIR, f), "utf8"))),
].sort((a, b) => a.year - b.year);

if (entries.length !== 16) {
  console.error(`期望 16 个年份的完型数据，实际 ${entries.length} 个`);
  process.exit(1);
}

const seen = new Set();
for (const e of entries) {
  if (seen.has(e.id)) throw new Error(`重复 id：${e.id}`);
  seen.add(e.id);
  if (e.section !== "cloze") throw new Error(`${e.id} 的 section 不是 cloze`);
  if (e.clozeQuestions.length !== 20) throw new Error(`${e.id} 题数不是 20`);
}

const articles = JSON.parse(readFileSync(ARTICLE_FILE, "utf8"));
if (!Array.isArray(articles)) throw new Error("articles.json 顶层必须是数组");

const before = articles.length;
const kept = articles.filter((a) => a.section !== "cloze");

const byYear = new Map(entries.map((e) => [e.year, e]));
const merged = [];
const inserted = new Set();

for (const article of kept) {
  merged.push(article);
  const next = kept[merged.length];
  // 该年份最后一条之后插入完型
  if (byYear.has(article.year) && !inserted.has(article.year) && (!next || next.year !== article.year)) {
    merged.push(byYear.get(article.year));
    inserted.add(article.year);
  }
}
for (const e of entries) {
  if (!inserted.has(e.year)) merged.push(e);
}

writeFileSync(ARTICLE_FILE, `${JSON.stringify(merged, null, 2)}\n`, "utf8");

const counts = merged.reduce((acc, a) => {
  acc[a.section] = (acc[a.section] ?? 0) + 1;
  return acc;
}, {});
const years = [...new Set(merged.filter((a) => !a.isDemo).map((a) => a.year))].sort();

console.log(`原 ${before} 篇 → 现 ${merged.length} 篇`);
console.log("分布：", counts);
console.log(`年份：${years[0]}–${years.at(-1)}（${years.length} 年）`);
console.log(`完型年份：${entries.map((e) => e.year).join(", ")}`);
