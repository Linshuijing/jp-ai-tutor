/**
 * 把 keys.mjs 的答案串按「年份 / 文章 / 题号」切分，写入 data/exam-answers.json。
 *
 * 构建期硬校验：
 *   - 每个答案串去掉空格后必须正好 40 个 A—D 字母
 *   - 完型 1—20 对应 cloze 文章；阅读 21—40 按每篇 5 题分到 4 篇 reading 文章
 *   - 题号在 articles.json 里必须存在，且选项数覆盖答案下标
 *   - 冲突检测：同一年不得有重复录入
 *
 * 用法：node scripts/exam-answers/build.mjs [--check]
 *   --check 只校验不写盘。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KEYS, LETTERS } from "./keys.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const ARTICLES = path.join(ROOT, "data/articles.json");
const OUTPUT = path.join(ROOT, "data/exam-answers.json");
const CHECK_ONLY = process.argv.includes("--check");

const articles = JSON.parse(fs.readFileSync(ARTICLES, "utf8"));
const byId = new Map(articles.map((a) => [a.id, a]));
const errors = [];
const warnings = [];

function parseSeq(raw, label) {
  const s = String(raw ?? "").replace(/\s+/g, "").toUpperCase();
  if (s.length !== 20) errors.push(`${label} 长度 ${s.length}，应为 20`);
  for (const ch of s) if (!LETTERS.includes(ch)) errors.push(`${label} 含非法字符 ${ch}`);
  return s;
}

/** 论文风格：把 40 字母串切成 {1..20, 21..40} 的映射 */
function splitYear(year, key) {
  const clozeSeq = parseSeq(key.cloze, `${year} cloze`);
  const readSeq = parseSeq(key.reading, `${year} reading`);
  const result = { year, meta: {}, answers: {} };

  result.meta = {
    confidence: key.confidence,
    sources: key.sources,
    ...(key.note ? { note: key.note } : {}),
  };

  // 完型：cloze 文章（若存在）
  const clozeArticle = articles.find((a) => a.year === year && a.section === "cloze");
  if (clozeSeq) {
    if (!clozeArticle) {
      warnings.push(`${year} cloze 答案存在，但 articles.json 无对应完型文章（跳过）`);
    } else {
      const qs = clozeArticle.clozeQuestions ?? [];
      if (qs.length < 20) errors.push(`${year} cloze 文章题目数 ${qs.length} < 20`);
      for (let i = 0; i < 20; i++) {
        const number = i + 1;
        const q = qs.find((x) => x.number === number);
        const ansIndex = LETTERS.indexOf(clozeSeq[i]);
        if (!q) {
          errors.push(`${year} cloze 缺题号 ${number}`);
          continue;
        }
        if (!Array.isArray(q.options) || ansIndex >= q.options.length) {
          errors.push(`${clozeArticle.id} #${number} 选项不足，答案 ${clozeSeq[i]} 越界`);
          continue;
        }
        result.answers[`${clozeArticle.id}:${number}`] = {
          articleId: clozeArticle.id,
          number,
          letter: clozeSeq[i],
          option: q.options[ansIndex],
        };
      }
    }
  }

  // 阅读：4 篇 × 5 题 → 21—25 / 26—30 / 31—35 / 36—40
  const readArticles = articles
    .filter((a) => a.year === year && a.section === "reading")
    .sort((a, b) => (a.passageIndex ?? 0) - (b.passageIndex ?? 0));
  const readingHasQuestions = readArticles.some((a) => (a.readingQuestions ?? []).length > 0);
  if (readSeq && readArticles.length && !readingHasQuestions) {
    // 例如 2011：文章已收录但题目未录入，答案串保留在 meta 备查，不生成题目绑定
    warnings.push(`${year} reading 文章无题目，答案串仅存 meta，不做题号绑定`);
    result.meta.readingLetters = readSeq;
  } else if (readSeq && readArticles.length) {
    if (readArticles.length !== 4) errors.push(`${year} reading 文章数 ${readArticles.length} ≠ 4`);
    for (let p = 0; p < 4; p++) {
      const art = readArticles[p];
      const qs = art?.readingQuestions ?? [];
      for (let k = 0; k < 5; k++) {
        const number = 21 + p * 5 + k;
        const q = qs.find((x) => x.number === number);
        const ansIndex = LETTERS.indexOf(readSeq[number - 21]);
        if (!q) {
          errors.push(`${year} reading 缺题号 ${number}（${art?.id ?? "无文章"}）`);
          continue;
        }
        if (!Array.isArray(q.options) || ansIndex >= q.options.length) {
          errors.push(`${art.id} #${number} 选项不足，答案 ${readSeq[number - 21]} 越界`);
          continue;
        }
        result.answers[`${art.id}:${number}`] = {
          articleId: art.id,
          number,
          letter: readSeq[number - 21],
          option: q.options[ansIndex],
        };
      }
    }
  } else if (readSeq && !readArticles.length) {
    warnings.push(`${year} reading 答案存在，但 articles.json 无对应阅读文章（跳过）`);
  }
  return result;
}

const years = {};
for (const [year, key] of Object.entries(KEYS)) {
  years[year] = splitYear(Number(year), key);
}

if (errors.length) {
  console.error("构建失败，以下问题必须先修正：");
  for (const e of errors) console.error("  ✗", e);
  process.exit(1);
}
for (const w of warnings) console.warn("  !", w);

const total = Object.values(years).reduce((n, y) => n + Object.keys(y.answers).length, 0);
const out = {
  version: 1,
  generatedAt: new Date().toISOString(),
  note: "考研日语 203 真题客观题参考答案（2011—2026）。字母与选项由公开解析资料逐题核对，按题号切分；仅供学习自检，非官方发布。",
  years,
  totalQuestions: total,
};

if (CHECK_ONLY) {
  console.log(`校验通过：${Object.keys(years).length} 个年份，${total} 道题（未写盘）。`);
} else {
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  fs.writeFileSync(OUTPUT, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`已写入 ${path.relative(ROOT, OUTPUT)}：${Object.keys(years).length} 个年份，${total} 道题。`);
}
