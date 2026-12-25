/**
 * 从「宽间距版」真题 PDF 中提取阅读/日译汉正文的下划线，并映射到 articles.json 的段落偏移。
 *
 * 用法：node scripts/underline/extract.mjs [--years=2012-2019] [--out=scripts/underline/out]
 *
 * - 2012—2019 的 PDF 以矢量线段绘制下划线（正文与题干都有），这里只取正文段落内的线段；
 * - 2020 起该套 PDF 未绘制下划线，另用题干引用还原（derive.mjs）；
 * - 输出仅作核对与入库依据，不直接改 data/articles.json。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { diffChars } from "diff";
import { loadPdfLines, segLineIndex } from "./lib-pdf.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const PDF_DIR = process.env.PDF_DIR ?? "C:/Users/28337/Desktop/203/15年真题-宽间距版";

const args = process.argv.slice(2);
const yearsArg = args.find((a) => a.startsWith("--years="))?.split("=")[1] ?? "2012-2019";
const outDir = path.resolve(ROOT, args.find((a) => a.startsWith("--out="))?.split("=")[1] ?? "scripts/underline/out");

const WATERMARK = /考研日语课程咨询|获取更多日语|xuexi-?1688|添加微信/;
const QUESTION_START = /^\d{1,2}\s*[．.]/;

function yearList(spec) {
  if (!spec.includes("-")) return spec.split(",").map(Number);
  const [a, b] = spec.split("-").map(Number);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** 归一化（去空白），记录 norm→raw 与 raw→norm 映射。 */
function normalizeWithMap(s) {
  let text = "";
  const rawOfNorm = [];
  const normOfRaw = new Int32Array(s.length).fill(-1);
  for (let i = 0; i < s.length; i++) {
    if (/\s/.test(s[i])) continue;
    normOfRaw[i] = text.length;
    rawOfNorm.push(i);
    text += s[i];
  }
  return { text, rawOfNorm, normOfRaw };
}

function flattenLines(pages) {
  const out = [];
  for (const pg of pages) for (const line of pg.lines) if (!WATERMARK.test(line.text)) out.push({ ...line, segs: pg.segs });
  return out.filter((l, i, arr) => !arr.some((o, j) => j < i && o.page === l.page && Math.abs(o.y - l.y) < 2 && o.text === l.text));
}

function readingBlocks(lines) {
  const marks = [];
  lines.forEach((l, i) => {
    const t = l.text.trim();
    if (/^［[一二三四]］$/.test(t)) marks.push({ index: i, no: "一二三四".indexOf(t[1]) + 1 });
  });
  return marks.map((m, k) => {
    const end = k + 1 < marks.length ? marks[k + 1].index : lines.length;
    let stop = end;
    for (let i = m.index + 1; i < end; i++) if (QUESTION_START.test(lines[i].text.trim())) { stop = i; break; }
    return { section: "reading", passageIndex: m.no, lines: lines.slice(m.index + 1, stop) };
  });
}

/** 完型填空正文：Ⅰ.基礎知識 标题之后、第一道「（1）～（N）に入れる…」之前。 */
function clozeBlock(lines) {
  const header = lines.findIndex((l) => /基礎知識/.test(l.text));
  if (header < 0) return null;
  const qline = lines.findIndex((l, i) => i > header && /に入れるのにもっとも適切|に入れるものはどれか/.test(l.text));
  if (qline < 0) return null;
  let start = header + 1;
  while (start < qline && /^次の文章を読んで|^答えは選択肢/.test(lines[start].text.trim())) start++;
  return { section: "cloze", passageIndex: 1, lines: lines.slice(start, qline) };
}

function translationBlock(lines) {
  const start = lines.findIndex((l) => /下線のついた部分を中国語に訳しなさい/.test(l.text));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && /^Ⅲ/.test(l.text.trim()));
  if (end < 0) end = lines.length;
  let stop = end;
  for (let i = start + 1; i < end; i++) if (/^41\s*[．.]/.test(lines[i].text.trim())) { stop = i; break; }
  return { section: "translation", passageIndex: 1, lines: lines.slice(start + 1, stop) };
}

/** 正文块 → 扁平字符流（含行起点表）与命中区段。 */
function buildStream(block) {
  const flat = [];
  const lineStart = [];
  const rawOfFlat = [];
  let raw = 0;
  for (const line of block.lines) {
    lineStart.push(flat.length);
    for (const c of line.chars) {
      rawOfFlat.push(raw++);
      flat.push({ ch: c.ch, x0: c.x0, x1: c.x1, marked: false });
    }
    raw++; // 行间换行符
  }
  return { flat, lineStart, rawOfFlat, text: block.lines.map((l) => l.text).join("\n") };
}

function markUnderlines(block, stream) {
  block.lines.forEach((line, li) => {
    const segs = (line.segs ?? []).filter((s) => s.page === line.page && segLineIndex(line, s));
    if (!segs.length) return;
    const base = stream.lineStart[li];
    line.chars.forEach((c, ci) => {
      const mid = (c.x0 + c.x1) / 2;
      if (segs.some((s) => mid >= s.x0 - 0.9 && mid <= s.x1 + 0.9)) stream.flat[base + ci].marked = true;
    });
  });
  const runs = [];
  let cur = null;
  for (let i = 0; i < stream.flat.length; i++) {
    if (stream.flat[i].marked) {
      if (!cur) cur = { s: i, e: i };
      else cur.e = i;
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  return runs;
}

function expandArticle(article) {
  let text = "";
  const pos = [];
  article.paragraphs.forEach((p, pi) => {
    if (pi > 0) { text += "\n\n"; pos.push(null, null); }
    for (let i = 0; i < p.length; i++) { text += p[i]; pos.push([pi, i]); }
  });
  return { text, pos };
}

/** 返回 stream 归一化下标 → 文章原文下标的映射。 */
function alignToArticle(streamText, articleText) {
  const a = normalizeWithMap(streamText);
  const b = normalizeWithMap(articleText);
  const parts = diffChars(a.text, b.text);
  const normMap = new Int32Array(a.text.length).fill(-1);
  let i = 0, j = 0;
  for (const part of parts) {
    if (part.removed) { i += part.value.length; continue; }
    if (part.added) { j += part.value.length; continue; }
    for (let k = 0; k < part.value.length; k++) normMap[i + k] = j + k;
    i += part.value.length; j += part.value.length;
  }
  return { streamNorm: a, articleNorm: b, normMap };
}

const norm = (s) => s.replace(/\s+/g, "");

/** 在文章原文里按「去空白后完全一致」查找，返回所有原文区间。 */
function findAll(articleText, needle) {
  const n = norm(needle);
  if (!n) return [];
  const hay = [];
  let text = "";
  for (let i = 0; i < articleText.length; i++) {
    if (/\s/.test(articleText[i])) continue;
    hay.push(i);
    text += articleText[i];
  }
  const out = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf(n, from);
    if (at < 0) break;
    out.push({ start: hay[at], end: hay[at + n.length - 1] + 1 });
    from = at + 1;
  }
  return out;
}

function locate(stream, run, aligned, article) {
  const { streamNorm, articleNorm, normMap } = aligned;
  let s = streamNorm.normOfRaw[stream.rawOfFlat[run.s]];
  let e = streamNorm.normOfRaw[stream.rawOfFlat[run.e]];
  if (s < 0) s = stream.rawOfFlat[run.s];
  if (e < 0) e = stream.rawOfFlat[run.e];
  while (s <= e && normMap[s] < 0) s++;
  while (e >= s && normMap[e] < 0) e--;
  if (s > e) return null;
  const raw0 = articleNorm.rawOfNorm[normMap[s]];
  const raw1 = articleNorm.rawOfNorm[normMap[e]];
  const p0 = article.pos[raw0];
  const p1 = article.pos[raw1];
  if (!p0 || !p1) return null;
  if (p0[0] !== p1[0]) return { cross: true, from: p0, to: p1 };
  return { p: p0[0], start: p0[1], end: p1[1] + 1 };
}

async function main() {
  const articles = JSON.parse(await fs.readFile(path.join(ROOT, "data/articles.json"), "utf8"));
  await fs.mkdir(outDir, { recursive: true });

  for (const year of yearList(yearsArg)) {
    const pdf = path.join(PDF_DIR, `${String(year).slice(2)}真题-宽间距版.pdf`);
    let pages;
    try { pages = await loadPdfLines(pdf); } catch { console.warn(`[skip] ${year}: 无 PDF`); continue; }
    const lines = flattenLines(pages);
    const blocks = [...readingBlocks(lines), translationBlock(lines), clozeBlock(lines)].filter(Boolean);
    const out = { year, blocks: [] };

    for (const block of blocks) {
      const article = articles.find((a) => a.year === year && a.section === block.section && a.passageIndex === block.passageIndex);
      if (!article) { console.warn(`[miss] ${year} ${block.section}${block.passageIndex}`); continue; }
      const stream = buildStream(block);
      const runs = markUnderlines(block, stream);
      const expanded = expandArticle(article);
      const aligned = alignToArticle(stream.text, expanded.text);

      const underlines = runs.map((r) => {
        const rawText = stream.text.slice(stream.rawOfFlat[r.s], stream.rawOfFlat[r.e] + 1);
        const loc = locate(stream, r, aligned, expanded);
        const slice = loc && !loc.cross && loc.p != null
          ? article.paragraphs[loc.p].slice(loc.start, loc.end)
          : null;
        const verified = slice != null && norm(slice) === norm(rawText);
        let fix = null;
        if (!verified) {
          const hits = findAll(expanded.text, rawText);
          if (hits.length) {
            const p0 = expanded.pos[hits[0].start];
            const p1 = expanded.pos[hits[0].end - 1];
            if (p0 && p1 && p0[0] === p1[0]) fix = { p: p0[0], start: p0[1], end: p1[1] + 1, hits: hits.length };
          }
        }
        return { rawText, loc, slice, verified, fix };
      });
      out.blocks.push({ section: block.section, passageIndex: block.passageIndex, articleId: article.id, underlines });
    }
    await fs.writeFile(path.join(outDir, `${year}.json`), JSON.stringify(out, null, 2));
    console.log(year, out.blocks.map((b) => `${b.section}${b.passageIndex}:${b.underlines.length}`).join(" "));
  }
}

await main();
