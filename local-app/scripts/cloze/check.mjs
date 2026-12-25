#!/usr/bin/env node
/**
 * 完型填空数据校验闸门：对 scripts/cloze/out/cloze-*.json 逐条断言。
 * 任一年失败即非零退出，并打印原文片段便于定位。
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "out");
const DATA_DIR = join(HERE, "data");

const KANA = /[\u3040-\u309f\u30a0-\u30ff]/g;
const KANJI = /[\u4e00-\u9fff]/g;
const FULLWIDTH_DIGIT = /[０-９]/;
const BAD_CHARS = /[\ufffd\uE000-\uF8FF\uFF61-\uFF9F]/;

function dump(entry) {
  return JSON.stringify(entry);
}

const RULES = [
  {
    name: "题数=20 且题号 1..20",
    run: (e) => e.clozeQuestions.length === 20 && e.clozeQuestions.every((q, i) => q.number === i + 1),
  },
  {
    name: "每题恰好 4 个非空选项",
    run: (e) => e.clozeQuestions.every((q) => q.options.length === 4 && q.options.every((o) => o.trim().length > 0)),
  },
  {
    name: "空位编号连续且 ∈ 10..14",
    run: (e) => {
      const nums = [...new Set([...e.paragraphs.join("").matchAll(/（(\d{1,2})）/g)].map((m) => Number(m[1])))].sort(
        (a, b) => a - b,
      );
      const n = nums.length;
      return n >= 10 && n <= 14 && nums.every((v, i) => v === i + 1);
    },
  },
  {
    name: "前 N 题是填空题、其余是语法/用法题",
    run: (e) => {
      const n = new Set([...e.paragraphs.join("").matchAll(/（(\d{1,2})）/g)].map((m) => Number(m[1]))).size;
      const blanksOk = e.clozeQuestions.slice(0, n).every((q) => q.stem.includes("に入れる"));
      const restOk = e.clozeQuestions.slice(n).every((q) => !q.stem.includes("に入れる") && q.stem.length > 4);
      return blanksOk && restOk;
    },
  },
  { name: "无替换符 / PUA / 半角片假名", run: (e) => !BAD_CHARS.test(dump(e)) },
  { name: "无全角数字残留", run: (e) => !FULLWIDTH_DIGIT.test(dump(e)) },
  {
    name: "汉字/假名之间无 ASCII 空格（数字与符号旁的保留）",
    run: (e) => {
      const text = [...e.paragraphs, ...e.clozeQuestions.flatMap((q) => [q.stem, ...q.options])].join("\n");
      for (let i = 0; i < text.length; i++) {
        if (text[i] !== " ") continue;
        const prev = text[i - 1];
        const next = text[i + 1];
        if (prev && next && /[^\x00-\x7F]/.test(prev) && /[^\x00-\x7F]/.test(next)) return false;
      }
      return true;
    },
  },
  {
    name: "假名占比 0.35–0.75、汉字占比 0.10–0.45",
    run: (e) => {
      const text = e.paragraphs.join("");
      const total = [...text.replace(/\s/g, "")].length;
      const kana = (text.match(KANA) ?? []).length / total;
      const kanji = (text.match(KANJI) ?? []).length / total;
      return kana >= 0.35 && kana <= 0.75 && kanji >= 0.1 && kanji <= 0.45;
    },
  },
  { name: "段数 3–15、正文长度 400–1800", run: (e) => {
      const len = e.paragraphs.join("").length;
      return e.paragraphs.length >= 3 && e.paragraphs.length <= 15 && len >= 400 && len <= 1800;
    },
  },
  {
    name: "题干均以「どれか」等问句收尾",
    run: (e) => e.clozeQuestions.every((q) => /どれか。$|なさい。$|ものはどれか。$/.test(q.stem.trim())),
  },
];

// 机器提取的年份在 out/，人工策展的年份在 data/
const entries = [
  ...readdirSync(OUT_DIR)
    .filter((f) => /^cloze-\d{4}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(OUT_DIR, f), "utf8"))),
  ...(existsSync(DATA_DIR)
    ? readdirSync(DATA_DIR)
        .filter((f) => /^\d{4}\.json$/.test(f))
        .map((f) => JSON.parse(readFileSync(join(DATA_DIR, f), "utf8")))
    : []),
].sort((a, b) => a.year - b.year);

if (entries.length === 0) {
  console.error("没有找到 cloze 数据，请先运行 extract.mjs 或检查 data/");
  process.exit(1);
}

const report = [];
let failures = 0;

for (const entry of entries) {
  const problems = [];
  for (const rule of RULES) {
    let ok = false;
    try {
      ok = rule.run(entry);
    } catch (error) {
      problems.push(`${rule.name} → 抛错 ${error.message}`);
      continue;
    }
    if (!ok) problems.push(rule.name);
  }
  if (problems.length) {
    failures++;
    console.error(`[fail] ${entry.year}`);
    problems.forEach((p) => console.error(`        - ${p}`));
    console.error(`        首段：${entry.paragraphs[0]?.slice(0, 60)}`);
    console.error(`        末段：${entry.paragraphs.at(-1)?.slice(-60)}`);
  } else {
    console.log(`[pass] ${entry.year}  段=${entry.paragraphs.length}  字=${entry.paragraphs.join("").length}  题=${entry.clozeQuestions.length}`);
  }
  report.push({
    year: entry.year,
    paragraphs: entry.paragraphs.length,
    chars: entry.paragraphs.join("").length,
    questions: entry.clozeQuestions.length,
    problems,
  });
}

const total = report.reduce((s, r) => s + r.chars, 0);
console.log(`\n合计 ${report.length} 年 / 正文 ${total} 字 / ${failures} 个年份未通过`);

writeFileSync(
  join(OUT_DIR, "check-report.md"),
  [
    "# 完型填空提取校验报告",
    "",
    "| 年份 | 段数 | 正文字数 | 题数 | 结论 |",
    "|---|---|---|---|---|",
    ...report.map((r) => `| ${r.year} | ${r.paragraphs} | ${r.chars} | ${r.questions} | ${r.problems.length ? r.problems.join("；") : "通过"} |`),
    "",
  ].join("\n"),
  "utf8",
);

if (failures) process.exitCode = 1;
