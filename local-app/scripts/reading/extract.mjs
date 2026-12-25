#!/usr/bin/env node
/**
 * 从「宽间距版」真题 PDF 中提取 Ⅱ.読解 A 节（4 篇文章 × 5 题 = 21–40 题）的题干与四选项。
 *
 * 流程：structure JSON → 视觉行 → 切 Ⅱ.読解 → 在 B 节（翻译）标题处二次截断
 *      → 按 ［一］［二］［三］［四］ 切 4 个区间 → 区间内拼串 → 按题号切题
 *      → 全局匹配选项标记 → 归一化 → 输出 out/reading-{year}.json
 *
 * 为什么必须在 B 节处截断：Ⅱ.読解 同时含 A（阅读）与 B（翻译）两节，
 * 若按 Ⅱ→Ⅲ 截断，第 40 题的 [D] 选项会把整段翻译原文（700–1300 字）吞进去。
 *
 * 用法：
 *   node scripts/reading/extract.mjs              # 全部年份（复用 structure 缓存）
 *   node scripts/reading/extract.mjs --force      # 重新导出 structure
 *   node scripts/reading/extract.mjs --year 2012
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
const STRUCTURE_DIR = join(HERE, "..", "cloze", "out");
const PDF_CLI = "C:/Users/28337/.workbuddy/external-packages/pdf-cli/workbuddy-pdf.exe";
const PDF_DIR = "C:/Users/28337/Desktop/203/15年真题-宽间距版";

const YEARS = [2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];

const SECTION_II = /^\s*Ⅱ\s*[\.．]?\s*読解/;
const SECTION_III = /^\s*Ⅲ\s*[\.．]?\s*作文/;
/** Ⅱ 节内部的 B 小節（翻译）：必须在此截断 */
const SECTION_TRANSLATION = /^\s*B\s*次?の文章|下線のついた部分を中国語に訳|中国語に訳しなさい/;
const PASSAGE_MARK = /^\s*[［\[]\s*([一二三四])\s*[］\]]\s*$/;
const PAGE_NOISE = /^\s*[-—–]?\s*\d{1,3}\s*[-—–]?\s*$/;

/** structure 缓存与 cloze 共用；缺失时才调用 PDF CLI 重新导出。 */
function ensureStructure(year, force) {
  const cached = join(STRUCTURE_DIR, `${year}.structure.json`);
  if (!force && existsSync(cached)) return cached;
  mkdirSync(STRUCTURE_DIR, { recursive: true });
  const pdf = join(PDF_DIR, `${String(year).slice(2)}真题-宽间距版.pdf`);
  if (!existsSync(pdf)) throw new Error(`PDF 不存在：${pdf}`);
  execFileSync(PDF_CLI, [pdf, cached, "--format", "structure"], { stdio: "pipe" });
  return cached;
}

function linesOf(year, force) {
  const root = JSON.parse(readFileSync(ensureStructure(year, force), "utf8"));
  return toVisualLines(collectParagraphs(root)).filter((line) => !PAGE_NOISE.test(line.text));
}

/** 题号可能被排版拆开（「2 3．」）或在行尾断开，先在拼串上合体。 */
function joinRegion(region) {
  const joined = region.map((line) => line.text).join("");
  return joined.replace(/(\d)\s+(\d)(?=\s*[．.])/g, "$1$2");
}

const cleanStem = (s) => normalize(s).replace(/^[．.、\s]+/, "").replace(/[．.\s]+$/, "");
const cleanOption = (s) => normalize(s).replace(/[．.\s]+$/, "");

function parsePassage(year, region, passageIndex) {
  const text = joinRegion(region);
  const base = 21 + 5 * (passageIndex - 1);

  const marks = [];
  let cursor = 0;
  for (let n = base; n < base + 5; n++) {
    const re = new RegExp(`(?<![0-9])${n}\\s*[．.]`, "g");
    re.lastIndex = cursor;
    const m = re.exec(text);
    if (!m) throw new Error(`${year} 第 ${passageIndex} 篇未找到题号 ${n}`);
    marks.push({ number: n, start: m.index, end: m.index + m[0].length });
    cursor = m.index + 1;
  }

  const questions = marks.map((mark, i) => {
    const body = text.slice(mark.end, i + 1 < marks.length ? marks[i + 1].start : text.length);
    const hits = [...body.matchAll(OPTION_MARK)];
    if (hits.length !== 4) {
      throw new Error(
        `${year} 第 ${mark.number} 题选项数为 ${hits.length}：${JSON.stringify(body.slice(0, 120))}`,
      );
    }
    const labels = hits.map((h) => toHalfWidth(h[1]));
    if (labels.join("") !== "ABCD") {
      throw new Error(`${year} 第 ${mark.number} 题选项标签异常：${labels.join("")}`);
    }

    const stem = cleanStem(body.slice(0, hits[0].index));
    const options = hits.map((h, k) => {
      const end = k + 1 < hits.length ? hits[k + 1].index : body.length;
      return cleanOption(body.slice(h.index + h[0].length, end));
    });
    if (!stem) throw new Error(`${year} 第 ${mark.number} 题题干为空`);
    if (options.some((o) => !o)) {
      throw new Error(`${year} 第 ${mark.number} 题存在空选项`);
    }
    return { number: mark.number, stem, options };
  });

  return { passageIndex, questions };
}

function buildYear(year, force) {
  const lines = linesOf(year, force);

  const i2 = lines.findIndex((line) => SECTION_II.test(line.text));
  if (i2 < 0) throw new Error(`${year} 未找到 Ⅱ.読解 节标题`);
  const i3 = lines.findIndex((line, i) => i > i2 && SECTION_III.test(line.text));
  const section = lines.slice(i2 + 1, i3 < 0 ? lines.length : i3);

  const ti = section.findIndex((line) => SECTION_TRANSLATION.test(line.text));
  if (ti < 0) throw new Error(`${year} 未找到 B 翻译节标题（无法与阅读区分离）`);
  const reading = section.slice(0, ti);

  const markIndices = [];
  reading.forEach((line, i) => {
    if (PASSAGE_MARK.test(line.text)) markIndices.push(i);
  });
  if (markIndices.length !== 4) {
    throw new Error(`${year} 篇目标记数为 ${markIndices.length}，应为 4`);
  }

  const passages = markIndices.map((start, k) => {
    const end = k + 1 < markIndices.length ? markIndices[k + 1] : reading.length;
    return parsePassage(year, reading.slice(start, end), k + 1);
  });

  const startPage = reading[markIndices[0]]?.page ?? 0;
  const endPage = reading[reading.length - 1]?.page ?? startPage;

  return {
    year,
    passages: passages.map((p) => ({
      id: `203-${year}-reading-0${p.passageIndex}`,
      passageIndex: p.passageIndex,
      questions: p.questions,
    })),
    sources: [
      {
        url: `local:uploads/${String(year).slice(2)}真题-宽间距版.pdf`,
        locator: `用户提供 PDF，Ⅱ.読解 A（21–40 题），pp.${startPage + 1}–${endPage + 1}`,
        access: "download_verified",
        license: "unknown",
      },
    ],
  };
}

function main() {
  const yearArg = process.argv.indexOf("--year");
  const only = yearArg > -1 ? Number(process.argv[yearArg + 1]) : null;
  const force = process.argv.includes("--force");
  const targets = only ? [only] : YEARS;

  mkdirSync(OUT_DIR, { recursive: true });
  const results = [];

  for (const year of targets) {
    try {
      const entry = buildYear(year, force);
      writeFileSync(join(OUT_DIR, `reading-${year}.json`), `${JSON.stringify(entry, null, 2)}\n`, "utf8");
      const counts = entry.passages.map((p) => p.questions.length);
      results.push({ year, ok: true, passages: counts.length, questions: counts.reduce((a, b) => a + b, 0) });
      console.log(`[ok] ${year}  篇=${counts.length}  题=${counts.reduce((a, b) => a + b, 0)}`);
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
