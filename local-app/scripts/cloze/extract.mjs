#!/usr/bin/env node
/**
 * 从「宽间距版」真题 PDF 中提取 Ⅰ.基礎知識（完型填空）的正文与 20 道题。
 *
 * 流程：CLI 导出 structure JSON → 按 (页, y, x) 重排 → 剔除水印 → 切 Ⅰ 节
 *      → 按首行缩进切段 → 状态机切题 → 归一化 → 输出 out/cloze-{year}.json
 *
 * 用法：
 *   node scripts/cloze/extract.mjs              # 全部年份（已有 structure 缓存则复用）
 *   node scripts/cloze/extract.mjs --force      # 重新导出 structure
 *   node scripts/cloze/extract.mjs --year 2012  # 只跑一年
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  OPTION_MARK,
  collectParagraphs,
  normalize,
  toHalfWidth,
  toVisualLines,
} from "../lib/pdf-lines.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "out");
const PDF_CLI = "C:/Users/28337/.workbuddy/external-packages/pdf-cli/workbuddy-pdf.exe";
const PDF_DIR = "C:/Users/28337/Desktop/203/15年真题-宽间距版";

const YEARS = [2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];

// ---------------------------------------------------------------------------
// 切节与切题（文本归一化与视觉行重排见 ../lib/pdf-lines.mjs）
// ---------------------------------------------------------------------------

const isSectionI = (t) => /^\s*Ⅰ\s*[\.．]?\s*基礎知識/.test(t) || /基礎知識（\s*20\s*点/.test(t);
const isSectionII = (t) => /^\s*Ⅱ\s*[\.．]?\s*読解/.test(t);

/** 正文内的空位标记：（1）…（N） */
const BLANK = /（\d{1,2}）/g;

function splitPassageAndQuestions(lines) {
  const startIdx = lines.findIndex((l) => isSectionI(l.text));
  if (startIdx < 0) throw new Error("未找到 Ⅰ.基礎知識 节标题");
  const endIdx = lines.findIndex((l, i) => i > startIdx && isSectionII(l.text));
  if (endIdx < 0) throw new Error("未找到 Ⅱ.読解 节标题（可能 y 方向判错）");

  const body = lines.slice(startIdx + 1, endIdx);

  // 题干指令行：从「次の文章を読んで」到「…点）」为止
  let passageStart = 0;
  for (let i = 0; i < Math.min(body.length, 8); i++) {
    if (/点×\s*20|（\s*20\s*点\s*）|\d\s*点\s*×/.test(body[i].text) && /選びなさい/.test(body[i].text)) {
      passageStart = i + 1;
      break;
    }
  }

  // 题区起点：首个「1. ［A］」
  let qStart = -1;
  for (let i = passageStart; i < body.length; i++) {
    if (/^\s*1\s*[．.]\s*[［\[]?\s*[AＡ]\s*[］\]]/.test(body[i].text)) {
      qStart = i;
      break;
    }
  }
  if (qStart < 0) throw new Error("未找到第 1 题起点");

  const passageLines = body.slice(passageStart, qStart);
  const questionLines = body.slice(qStart);

  // 若题区前一行为「（1）～（N）に入れる…」说明行，从正文剔除
  return { passageLines, questionLines };
}

/** 按首行缩进切段。缩进阈值 = 左边距 + 0.5 字宽。 */
function groupParagraphs(lines) {
  if (lines.length === 0) return [];
  const margin = Math.min(...lines.map((l) => l.x));
  const size = lines.map((l) => l.size).sort((a, b) => a - b)[Math.floor(lines.length / 2)] || 10;
  const threshold = margin + 0.5 * size;

  const paragraphs = [];
  let current = null;
  for (const line of lines) {
    const isNewParagraph = current === null || line.x >= threshold;
    if (isNewParagraph) {
      current = [line.text];
      paragraphs.push(current);
    } else {
      current.push(line.text);
    }
  }
  // 行首缩进判定可能把「。」这类收尾标点单独成段，回并到上一段
  const merged = [];
  for (const parts of paragraphs) {
    const text = normalize(parts.join(""));
    if (!text) continue;
    if (merged.length > 0 && /^[。、，．）」』]/.test(text)) merged[merged.length - 1] += text;
    else merged.push(text);
  }

  // 剔除题区前的说明句「（1）～（N）に入れる…」，它不属于正文
  return merged.filter((p) => !/^（\d{1,2}）[～~〜]（\d{1,2}）に入れる/.test(p) && p);
}

function parseQuestions(lines) {
  // 题区拼成单串：折行、跨页、同排行内的下一题起点都在同一维处理
  const joined = lines.map((l) => l.text).join("");
  // 个别年份题号被排版拆开（如「1 4．」），先合体
  const text = joined.replace(/(\d)\s+(\d)(?=\s*[．.])/g, "$1$2");

  const marks = [];
  let cursor = 0;
  for (let n = 1; n <= 20; n++) {
    // 题号后可能跟「．」「.」，也可能直接跟「［A］」（如「2［A］ほう」）
    const re = new RegExp(`(?<![0-9])${n}\\s*(?:[．.]\\s*|(?=\\s*[［\\[]))`, "g");
    re.lastIndex = cursor;
    const m = re.exec(text);
    if (!m) throw new Error(`题区未找到第 ${n} 题的题号`);
    marks.push({ number: n, start: m.index, end: m.index + m[0].length });
    cursor = m.index + 1;
  }

  return marks.map((mark, i) => {
    const body = text.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : text.length);
    const hits = [...body.matchAll(OPTION_MARK)];
    if (hits.length !== 4) {
      throw new Error(`第 ${mark.number} 题选项数为 ${hits.length}：${JSON.stringify(body.slice(0, 120))}`);
    }
    const labels = hits.map((h) => toHalfWidth(h[1]));
    if (labels.join("") !== "ABCD") {
      throw new Error(`第 ${mark.number} 题选项标签异常：${labels.join("")}`);
    }

    const stem = normalize(body.slice(0, hits[0].index)).replace(/[．.]+$/, "");
    const options = hits.map((h, k) => {
      const end = k + 1 < hits.length ? hits[k + 1].index : body.length;
      return normalize(body.slice(h.index + h[0].length, end)).replace(/[．.]+$/, "");
    });
    if (options.some((o) => !o)) {
      throw new Error(`第 ${mark.number} 题存在空选项`);
    }
    return { number: mark.number, stem, options };
  });
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function ensureStructure(year, force) {
  mkdirSync(OUT_DIR, { recursive: true });
  const target = join(OUT_DIR, `${year}.structure.json`);
  if (!force && existsSync(target)) return target;
  const pdf = join(PDF_DIR, `${String(year).slice(2)}真题-宽间距版.pdf`);
  if (!existsSync(pdf)) throw new Error(`PDF 不存在：${pdf}`);
  execFileSync(PDF_CLI, [pdf, target, "--format", "structure"], { stdio: "pipe" });
  return target;
}

function buildYear(year) {
  const structurePath = ensureStructure(year, process.argv.includes("--force"));
  const root = JSON.parse(readFileSync(structurePath, "utf8"));
  const lines = toVisualLines(collectParagraphs(root));

  const { passageLines, questionLines } = splitPassageAndQuestions(lines);
  const paragraphs = groupParagraphs(passageLines);
  const clozeQuestions = parseQuestions(questionLines);

  if (clozeQuestions.length !== 20) {
    throw new Error(`${year} 年题数为 ${clozeQuestions.length}，应为 20`);
  }

  const blanks = [...new Set(paragraphs.join("").match(BLANK)?.map((b) => Number(b.slice(1, -1))) ?? [])].sort(
    (a, b) => a - b,
  );
  const blankCount = blanks.length;

  // 填空题本身没有题干（直接给四个选项），按空位号补一条标准问句
  for (const q of clozeQuestions) {
    if (q.stem) continue;
    if (q.number <= blankCount) {
      q.stem = `（${q.number}）に入れるのにもっとも適切なものはどれか。`;
    } else {
      throw new Error(`第 ${q.number} 题为语法/用法题却未提取到题干`);
    }
  }

  const startPage = passageLines[0]?.page ?? 0;
  const endPage = passageLines[passageLines.length - 1]?.page ?? startPage;

  return {
    id: `203-${year}-cloze-01`,
    exam: "203",
    year,
    section: "cloze",
    passageIndex: 1,
    title: `${year} 年完型填空（Ⅰ.基礎知識）`,
    paragraphs,
    clozeQuestions,
    verificationStatus: "verified",
    sources: [
      {
        url: `local:uploads/${String(year).slice(2)}真题-宽间距版.pdf`,
        locator: `用户提供 PDF，Ⅰ.基礎知識（20 点），pp.${startPage + 1}–${endPage + 1}`,
        access: "download_verified",
        license: "unknown",
      },
    ],
    notes: [
      `正文 ${paragraphs.length} 段，空位 ${blanks.length} 个（1–${blanks[blanks.length - 1] ?? 0}），20 道题含题干与四选项。`,
      "由 PDF 文字层自动提取并按坐标重排版面，已剔除页眉水印；仅收题干与选项，不含答案。",
    ],
    _meta: { blanks, paragraphPages: passageLines.map((l) => l.page) },
  };
}

function main() {
  const yearArg = process.argv.indexOf("--year");
  const only = yearArg > -1 ? Number(process.argv[yearArg + 1]) : null;
  const targets = only ? [only] : YEARS;

  mkdirSync(OUT_DIR, { recursive: true });
  const results = [];

  for (const year of targets) {
    try {
      const entry = buildYear(year);
      const { _meta, ...clean } = entry;
      writeFileSync(join(OUT_DIR, `cloze-${year}.json`), `${JSON.stringify(clean, null, 2)}\n`, "utf8");
      results.push({ year, ok: true, paragraphs: clean.paragraphs.length, blanks: _meta.blanks.length, lastBlank: _meta.blanks.at(-1) });
      console.log(
        `[ok] ${year}  段=${clean.paragraphs.length}  空位=${_meta.blanks.length}（1–${_meta.blanks.at(-1)}）  题=${clean.clozeQuestions.length}`,
      );
    } catch (error) {
      results.push({ year, ok: false, error: error.message });
      console.error(`[fail] ${year}  ${error.message}`);
    }
  }

  const failed = results.filter((r) => !r.ok);
  writeFileSync(join(OUT_DIR, "extract-report.json"), `${JSON.stringify(results, null, 2)}\n`, "utf8");
  if (failed.length) {
    console.error(`\n${failed.length} 个年份失败`);
    process.exitCode = 1;
  }
}

main();
