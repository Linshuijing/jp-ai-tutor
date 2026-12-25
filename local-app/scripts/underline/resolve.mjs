/**
 * 把 extract.mjs 的原始结果整理为可入库的划线区间：
 * - 相邻区间合并（同一段落、首尾相接），修正 PDF 上一条下划线被字形缝隙切成两段的情况；
 * - 映射校验失败时优先采用「全文唯一匹配」；
 * - 输出逐篇核对报告。
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(HERE, "out");
const norm = (s) => s.replace(/\s+/g, "");

const articles = JSON.parse(await fs.readFile(path.join(ROOT, "data/articles.json"), "utf8"));
const result = [];
const issues = [];

for (const file of (await fs.readdir(OUT)).filter((f) => /^\d{4}\.json$/.test(f)).sort()) {
  const year = Number(file.slice(0, 4));
  const data = JSON.parse(await fs.readFile(path.join(OUT, file), "utf8"));
  for (const block of data.blocks) {
    const article = articles.find((a) => a.id === block.articleId);
    if (!article) continue;
    const items = [];
    for (const u of block.underlines) {
      let loc = u.loc && !u.loc.cross ? u.loc : null;
      if (!u.verified && u.fix && (!loc || u.fix.hits === 1)) {
        loc = { p: u.fix.p, start: u.fix.start, end: u.fix.end };
      }
      if (!loc || loc.p == null) { issues.push({ id: article.id, raw: u.rawText, reason: "unmapped" }); continue; }
      items.push({ p: loc.p, start: loc.start, end: loc.end, raw: u.rawText });
    }
    items.sort((a, b) => a.p - b.p || a.start - b.start);
    const merged = [];
    for (const it of items) {
      const last = merged[merged.length - 1];
      let join = false;
      if (last && last.p === it.p) {
        const gapText = article.paragraphs[it.p].slice(last.end, it.start);
        join = gapText === "" || /^[」』）】〕〉》"”’\s]+$/.test(gapText);
      }
      if (join) {
        last.end = it.end;
        last.raw += it.raw;
      } else merged.push({ ...it });
    }

    const underlines = merged.map((m) => {
      const text = article.paragraphs[m.p].slice(m.start, m.end);
      const ok = norm(text) === norm(m.raw);
      if (!ok) issues.push({ id: article.id, raw: m.raw, text, reason: "text-mismatch" });
      return { p: m.p, start: m.start, end: m.end, text, verified: ok };
    });
    result.push({ id: article.id, year, section: block.section, passageIndex: block.passageIndex, underlines });
  }
}

await fs.writeFile(path.join(OUT, "pdf-resolved.json"), JSON.stringify(result, null, 2));
console.log("articles", result.length, "underlines", result.reduce((n, r) => n + r.underlines.length, 0), "issues", issues.length);
issues.forEach((i) => console.log(" !", i.id, i.reason, JSON.stringify(i.raw?.slice(0, 30)), "→", JSON.stringify(i.text?.slice(0, 30))));
