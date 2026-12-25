/**
 * 无矢量划线层的年份（2010—2011、2020—2026）：按题干引用还原下划线。
 *
 * 203 阅读题的设问几乎都写成「文中の「X」」「文中に「X」とあるが」，X 即原卷标下线的部分；
 * 含「……」时取首尾片段之间的整段。本脚本同时用于 2012—2019 与 PDF 提取结果交叉验证。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(HERE, "out");

const CHAR_MAP = new Map(Object.entries({
  "『": "「", "』": "」", "“": "「", "”": "」", "＂": '"',
  "＝": "=", "！": "!", "？": "?", "～": "~", "：": ":", "；": ";",
  "（": "(", "）": ")", "［": "[", "］": "]", "／": "/", "－": "-", "―": "-", "—": "-",
  "　": "",
}));

const normChar = (ch) => (/\s/.test(ch) ? "" : (CHAR_MAP.get(ch) ?? ch));

function normIndex(s) {
  let text = "";
  const raw = [];
  for (let i = 0; i < s.length; i++) {
    const n = normChar(s[i]);
    if (!n) continue;
    text += n;
    raw.push(i);
  }
  return { text, raw };
}

/** 题干 → 目标引用（省略号拆成片段）。 */
function targetQuote(stem) {
  const m = stem.match(/文中(?:に|の)?\s*「([^」]+)」/);
  if (!m) return null;
  const tail = stem.slice(m.index + m[0].length, m.index + m[0].length + 10);
  if (/^で始まる|^と並んで|^に入れる/.test(tail)) return null;
  const parts = m[1].split(/[…‥]+/).map((p) => p.trim()).filter(Boolean).map((p) => [...p].map(normChar).join("")).filter(Boolean);
  return { quote: m[1], parts };
}

function candidates(article, partsText) {
  const paras = article.paragraphs.map((p) => normIndex(p));
  const cands = [];
  for (let pi = 0; pi < paras.length; pi++) {
    const { text, raw } = paras[pi];
    const first = partsText[0];
    let from = 0;
    for (;;) {
      const at = text.indexOf(first, from);
      if (at < 0) break;
      let cursor = at + first.length;
      let ok = true;
      for (const part of partsText.slice(1)) {
        const next = text.indexOf(part, cursor);
        if (next < 0) { ok = false; break; }
        cursor = next + part.length;
      }
      if (ok) cands.push({ p: pi, start: raw[at], end: raw[cursor - 1] + 1 });
      from = at + 1;
    }
  }
  return cands;
}

const arts = JSON.parse(await fs.readFile(path.join(ROOT, "data/articles.json"), "utf8"));
const out = [];
const report = [];

for (const a of arts.filter((x) => x.section === "reading" || x.section === "cloze")) {
  const list = [];
  let cursor = { p: 0, off: 0 };
  for (const q of a.readingQuestions ?? a.clozeQuestions ?? []) {
    const tq = targetQuote(q.stem);
    if (!tq) continue;
    const cands = candidates(a, tq.parts);
    // 阅读：设问按行文顺序，取上一处之后的第一个候选；
    // 完型：词汇/读音题可能指向文中更早的词，按「离上一处最近」择优，避免硬性单调漏标。
    let pool = cands.filter((c) => c.p > cursor.p || (c.p === cursor.p && c.start >= cursor.off));
    if (a.section === "cloze") {
      const dist = (c) => Math.abs(c.p - cursor.p) * 10000 + Math.abs(c.start - cursor.off);
      pool = cands.slice().sort((x, y) => dist(x) - dist(y));
    }
    if (!pool.length) {
      report.push({ id: a.id, q: q.number, quote: tq.quote, reason: "not-found", cands: [] });
      continue;
    }
    const pick = pool[0];
    const text = a.paragraphs[pick.p].slice(pick.start, pick.end);
    list.push({ p: pick.p, start: pick.start, end: pick.end, text, q: q.number });
    cursor = { p: pick.p, off: pick.end };
    if (pool.length > 1) {
      report.push({
        id: a.id, q: q.number, quote: tq.quote, reason: "multi",
        cands: pool.map((c) => ({
          p: c.p, start: c.start, end: c.end,
          text: a.paragraphs[c.p].slice(c.start, c.end),
          context: a.paragraphs[c.p].slice(Math.max(0, c.start - 30), Math.min(a.paragraphs[c.p].length, c.end + 30)),
        })),
      });
    }
  }
  out.push({ id: a.id, year: a.year, section: a.section, passageIndex: a.passageIndex, underlines: list });
}

await fs.writeFile(path.join(OUT, "derived-reading.json"), JSON.stringify(out, null, 2));
await fs.writeFile(path.join(OUT, "derive-report.json"), JSON.stringify(report, null, 2));
console.log("articles", out.length, "underlines", out.reduce((n, r) => n + r.underlines.length, 0), "issues", report.length);
console.log("multi", report.filter((r) => r.reason === "multi").length, "not-found", report.filter((r) => r.reason === "not-found").length);
report.filter((r) => r.reason === "not-found").forEach((r) => console.log(" !", r.id, "Q" + r.q, JSON.stringify(r.quote.slice(0, 30))));
