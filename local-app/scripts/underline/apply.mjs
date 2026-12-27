/**
 * 汇总三路来源，写入 data/articles.json 的 underlines 字段。
 *   2012—2019：宽间距版 PDF 矢量下划线（pdf-resolved.json）
 *   2020—2026：题干引用还原（derived-reading.json），日译汉按 PDF 划线核定
 *   2010—2011：原卷题干引用人工锚点（manual.mjs）+ 日译汉按题号推定
 * 写法：{p, start, end}，偏移基于 paragraphs[p] 的 UTF-16 下标。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXTRA, MANUAL } from "./manual.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(HERE, "out");
const DRY = !process.argv.includes("--write");

const arts = JSON.parse(await fs.readFile(path.join(ROOT, "data/articles.json"), "utf8"));
const pdf = JSON.parse(await fs.readFile(path.join(OUT, "pdf-resolved.json"), "utf8"));
const derived = JSON.parse(await fs.readFile(path.join(OUT, "derived-reading.json"), "utf8"));

const byId = new Map();
for (const r of pdf) byId.set(r.id, { list: r.underlines.map((u) => ({ p: u.p, start: u.start, end: u.end })), src: "pdf-vector" });
for (const r of derived) {
  if (byId.has(r.id)) continue; // PDF 矢量结果优先
  const useStem = r.year >= 2020 || r.section === "cloze";
  if (useStem) byId.set(r.id, { list: r.underlines.map((u) => ({ p: u.p, start: u.start, end: u.end })), src: "stem-quote" });
}

function findIn(a, text, from = { p: 0, off: 0 }) {
  for (let p = from.p; p < a.paragraphs.length; p++) {
    const at = a.paragraphs[p].indexOf(text, p === from.p ? from.off : 0);
    if (at >= 0) return { p, start: at };
  }
  return null;
}

for (const [id, items] of Object.entries(MANUAL)) {
  const a = arts.find((x) => x.id === id);
  const list = [];
  let cursor = { p: 0, off: 0 };
  for (const it of items) {
    const s = findIn(a, it.start, cursor);
    if (!s) { console.warn("[manual miss]", id, it.q, it.start); continue; }
    let end = s.start + it.start.length;
    if (it.end) {
      const e = findIn(a, it.end, { p: s.p, off: end });
      if (!e || e.p !== s.p) { console.warn("[manual end miss]", id, it.q, it.end); continue; }
      end = e.start + it.end.length;
    }
    let start = s.start;
    if (it.target) {
      const rel = a.paragraphs[s.p].indexOf(it.target, s.start);
      if (rel < 0 || rel >= end) { console.warn("[manual target miss]", id, it.q, it.target); continue; }
      start = rel;
      end = rel + it.target.length;
    }
    list.push({ p: s.p, start, end });
    cursor = { p: s.p, off: end };
  }
  byId.set(id, { list, src: "stem-quote" });
}

// 单条补录
for (const [id, items] of Object.entries(EXTRA)) {
  const a = arts.find((x) => x.id === id);
  const hit = byId.get(id) ?? { list: [], src: "stem-quote" };
  for (const it of items) {
    const at = a.paragraphs.findIndex((p) => p.includes(it.start));
    if (at < 0) { console.warn("[extra miss]", id, it.q, it.start); continue; }
    hit.list.push({ p: at, start: a.paragraphs[at].indexOf(it.start), end: a.paragraphs[at].indexOf(it.start) + it.start.length });
  }
  byId.set(id, hit);
}

// 日译汉：无 PDF 划线层的年份，按「（41）…（45）」编号整句划线（编号本身不划）
function translationSentences(a) {
  const offsets = [];
  let text = "";
  a.paragraphs.forEach((p, pi) => {
    if (pi > 0) { text += "\n\n"; offsets.push(null, null); }
    for (let i = 0; i < p.length; i++) { text += p[i]; offsets.push([pi, i]); }
  });
  const marks = [...text.matchAll(/[（(]\s*4[1-5]\s*[）)]|(?:^|(?<=\n\n))4[1-5]\s*[．.]/g)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
  if (marks.length === 0) return [];
  const out = [];
  marks.forEach((m, k) => {
    const stop = k + 1 < marks.length ? marks[k + 1].start : text.length;
    let s = m.end;
    let e = stop - 1;
    while (s <= e && /\s/.test(text[s])) s++;
    while (e >= s && /[\s。]/.test(text[e])) e--;
    // 拆成段内区间
    let cur = null;
    for (let i = s; i <= e; i++) {
      const pos = offsets[i];
      if (!pos) { if (cur) { out.push(cur); cur = null; } continue; }
      if (cur && cur.p === pos[0] && cur.end === pos[1]) cur.end = pos[1] + 1;
      else { if (cur) out.push(cur); cur = { p: pos[0], start: pos[1], end: pos[1] + 1 }; }
    }
    if (cur) out.push(cur);
  });
  return out;
}

for (const a of arts) {
  if (a.section !== "translation" || a.year !== 2010) continue;
  if (byId.has(a.id)) continue;
  byId.set(a.id, { list: translationSentences(a), src: "section-b" });
}

// 近年重排卷的下划线是极薄的填充矩形。用已核对的逐题原文定位，
// 避免把两题之间的背景段也标作待译内容。2011 只能按 OCR 题号拟定。
const passages = JSON.parse(await fs.readFile(path.join(ROOT, "scripts/underline/translation-passages.json"), "utf8"));
for (const article of arts) {
  if (article.section !== "translation" || article.year < 2011 || article.year > 2026) continue;
  const list = [41, 42, 43, 44, 45].map(number => {
    const { ja } = passages[article.year + "-" + number];
    const anchor = findIn(article, ja);
    if (!anchor) throw new Error(article.id + " 找不到第 " + number + " 题");
    return { ...anchor, end: anchor.start + ja.length };
  });
  byId.set(article.id, { list, src: article.year === 2011 ? "section-b" : "pdf-vector" });
}

// 合并重叠、排序、校验
const report = [];
for (const a of arts) {
  const hit = byId.get(a.id);
  if (!hit || hit.list.length === 0) { delete a.underlines; delete a.underlineSource; continue; }
  const sorted = hit.list.slice().sort((x, y) => x.p - y.p || x.start - y.start);
  const merged = [];
  for (const u of sorted) {
    const last = merged[merged.length - 1];
    let join = last && last.p === u.p && u.start <= last.end;
    if (!join && last && last.p === u.p && a.section === "translation") {
      // 同一编号句被 PDF 字形缝隙切成两段（如 2014 年第 41 句），按「仅隔句号」合并
      const gap = a.paragraphs[u.p].slice(last.end, u.start);
      join = /^[。、」』）】\s]*$/.test(gap);
    }
    if (join) last.end = Math.max(last.end, u.end);
    else merged.push({ ...u });
  }
  for (const u of merged) {
    if (u.p < 0 || u.p >= a.paragraphs.length || u.start < 0 || u.end > a.paragraphs[u.p].length || u.end <= u.start) {
      throw new Error(`${a.id} 非法区间 ${JSON.stringify(u)}`);
    }
  }
  a.underlines = merged;
  a.underlineSource = hit.src;
  report.push(`${a.id}\t${hit.src}\t${merged.length}\t${merged.map((u) => a.paragraphs[u.p].slice(u.start, u.end)).join(" / ").slice(0, 120)}`);
}

console.log(report.join("\n"));
console.log("--- 总篇数", report.length, "总划线", report.reduce((n, r) => n + Number(r.split("\t")[2]), 0));

if (!DRY) {
  await fs.writeFile(path.join(ROOT, "data/articles.json"), JSON.stringify(arts, null, 2) + "\n");
  console.log("written data/articles.json");
} else {
  console.log("(dry-run，未写入)");
}
