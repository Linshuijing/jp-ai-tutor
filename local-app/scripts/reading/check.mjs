#!/usr/bin/env node
/**
 * 阅读题数据校验：先跑硬断言（不通过即 exit 1），再输出软警告报告供人工复核。
 *
 * 用法：node scripts/reading/check.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "out");
const RANGE = /^reading-(\d{4})\.json$/;

const YEARS = Array.from({ length: 15 }, (_, i) => 2012 + i);
const SECTION_BASE = { 1: 21, 2: 26, 3: 31, 4: 36 };

const HARD = [];
const SOFT = [];

const hard = (cond, message) => {
  if (!cond) HARD.push(message);
};
const soft = (cond, message) => {
  if (!cond) SOFT.push(message);
};

const files = readdirSync(OUT_DIR).filter((f) => RANGE.test(f));
hard(files.length === YEARS.length, `年份文件数 ${files.length}，应为 ${YEARS.length}`);

const KANA = /[\u3040-\u309F\u30A0-\u30FF]/g;
const KANJI = /[\u4E00-\u9FFF]/g;
const BAD_CHARS = /[\uFFFD\uE000-\uF8FF\uFF61-\uFF9F０-９]/;
const WATERMARK = /考研日语课程咨询|获取更多日语|xuexi-?1688|添加微信/;
/** 已知会被 PDF 字体映射成简体的字形候选，只提示不改写 */
const SIMPLIFIED_HINTS = /[锻恼说门问时间学习汉对开关闭]/g;
const SIMPLIFIED_ALLOW = new Set(["問", "学", "時", "間", "対", "開", "閉", "漢", "説"]);

const lengthRows = [];

for (const year of YEARS) {
  const file = join(OUT_DIR, `reading-${year}.json`);
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    hard(false, `${year} 读取失败：${error.message}`);
    continue;
  }

  hard(data.year === year, `${year} 文件内 year 字段为 ${data.year}`);
  hard(Array.isArray(data.passages) && data.passages.length === 4, `${year} 篇数为 ${data.passages?.length}`);

  const seen = new Set();
  for (const passage of data.passages ?? []) {
    const expectedId = `203-${year}-reading-0${passage.passageIndex}`;
    hard(passage.id === expectedId, `${year} 第 ${passage.passageIndex} 篇 id 为 ${passage.id}`);
    hard(SECTION_BASE[passage.passageIndex] !== undefined, `${year} passageIndex 异常：${passage.passageIndex}`);
    hard(passage.questions?.length === 5, `${year} 第 ${passage.passageIndex} 篇题数 ${passage.questions?.length}`);

    (passage.questions ?? []).forEach((q, i) => {
      const base = SECTION_BASE[passage.passageIndex] ?? 0;
      hard(q.number === base + i, `${year} P${passage.passageIndex} 第 ${i + 1} 题号 ${q.number}，应为 ${base + i}`);
      hard(!seen.has(q.number), `${year} 题号 ${q.number} 重复`);
      seen.add(q.number);

      hard(typeof q.stem === "string" && q.stem.trim().length > 0, `${year} q${q.number} 题干为空`);
      hard(Array.isArray(q.options) && q.options.length === 4, `${year} q${q.number} 选项数 ${q.options?.length}`);
      hard(new Set(q.options ?? []).size === 4, `${year} q${q.number} 选项重复`);
      hard((q.options ?? []).every((o) => typeof o === "string" && o.trim().length > 0), `${year} q${q.number} 存在空选项`);
      hard(!/[［］[\]]/.test(q.stem + (q.options ?? []).join("")), `${year} q${q.number} 含方括号标记`);
      hard(!BAD_CHARS.test(q.stem + (q.options ?? []).join("")), `${year} q${q.number} 含非法字符（全角数字/半角片假名/替换符）`);
      hard(!WATERMARK.test(q.stem + (q.options ?? []).join("")), `${year} q${q.number} 含页眉水印`);
      hard(!/([^\x00-\x7F])[ \t]+(?=[^\x00-\x7F])/.test(q.stem), `${year} q${q.number} 题干汉字/假名间有空格`);

      soft(q.stem.length >= 4 && q.stem.length <= 90, `${year} q${q.number} 题干长度 ${q.stem.length}`);
      soft((q.options ?? []).every((o) => o.length <= 90), `${year} q${q.number} 选项过长`);
      soft(q.stem.trim().endsWith("。"), `${year} q${q.number} 题干未以「。」结尾：${q.stem.slice(-16)}`);

      const text = q.stem + (q.options ?? []).join("");
      const kana = (text.match(KANA) ?? []).length;
      const kanji = (text.match(KANJI) ?? []).length;
      const ratio = kana / Math.max(1, kana + kanji);
      soft(ratio > 0.15 && ratio < 0.85, `${year} q${q.number} 假名占比异常 ${(ratio * 100).toFixed(0)}%`);

      const simplified = [...new Set((text.match(SIMPLIFIED_HINTS) ?? []).filter((c) => !SIMPLIFIED_ALLOW.has(c)))];
      if (simplified.length > 0) {
        soft(false, `${year} q${q.number} 疑似简体字形：${simplified.join("")}`);
      }

      lengthRows.push({ year, number: q.number, stem: q.stem.length, maxOption: Math.max(...q.options.map((o) => o.length)) });
    });
  }

  hard(seen.size === 20, `${year} 去重后题号 ${seen.size} 个，应为 20`);
  hard([...seen].every((n) => n >= 21 && n <= 40), `${year} 题号越界`);
}

const top = (key) =>
  [...lengthRows]
    .sort((a, b) => b[key] - a[key])
    .slice(0, 5)
    .map((r) => `  - ${r.year} 年第 ${r.number} 题：${r[key]}`)
    .join("\n");

const report = [
  "# 阅读题数据校验报告",
  "",
  `- 结论：${HARD.length === 0 ? "硬断言全部通过" : `**${HARD.length} 条硬断言失败**`}`,
  `- 覆盖：${YEARS.length} 年 × 4 篇 × 5 题 = ${YEARS.length * 20} 题`,
  `- 软警告：${SOFT.length} 条`,
  "",
  "## 硬断言失败",
  "",
  HARD.length === 0 ? "（无）" : HARD.map((m) => `- ${m}`).join("\n"),
  "",
  "## 软警告（不阻塞，供人工复核）",
  "",
  SOFT.length === 0 ? "（无）" : SOFT.map((m) => `- ${m}`).join("\n"),
  "",
  "## 题干最长 Top 5",
  "",
  top("stem"),
  "",
  "## 选项最长 Top 5",
  "",
  top("maxOption"),
  "",
].join("\n");

writeFileSync(join(OUT_DIR, "check-report.md"), report, "utf8");

console.log(report);
if (HARD.length > 0) {
  process.exitCode = 1;
}
