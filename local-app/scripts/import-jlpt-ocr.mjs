import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2] || "D:/JLPT";
const out = process.argv[3] || "data/jlpt-exams.json";
const examPattern = /(?:真题|试卷|N[12]\.md$|N[12] 真题)/i;
const isExamBooklet = file => examPattern.test(file) && !/(答案|解析|听力|阅读译文|听力译文)/i.test(file);
const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(e => {
  const p = join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
});
const files = ["N1真题/markdown", "N2真题_Markdown"].flatMap(p => {
  const dir = join(root, p);
  return existsSync(dir) ? walk(dir).filter(f => f.endsWith(".md") && isExamBooklet(f)) : [];
});
const records = files.map(file => {
  const markdown = readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
  const meta = Object.fromEntries((fm?.[1] || "").split("\n").flatMap(line => {
    const m = /^(\w+):\s*["']?(.*?)["']?$/.exec(line.trim());
    return m ? [[m[1], m[2]]] : [];
  }));
  const rel = relative(root, file).replaceAll("\\", "/");
  const level = rel.startsWith("N1") ? "N1" : "N2";
  const date = /(20\d{2})年?\s*(0?7|12)月/.exec(meta.title || file) || /(20\d{2})[./](0?7|12)/.exec(rel);
  const id = `${level}-${date?.[1] || "unknown"}-${date?.[2]?.padStart(2, "0") || "00"}`;
  return { id, level, year: Number(date?.[1] || 0), month: Number(date?.[2] || 0), title: meta.title || id, source: meta.source || null, pages: Number(meta.pages || markdown.match(/<!-- Page /g)?.length || 0), path: rel, markdown };
});
const unique = [...new Map(records.filter(r => r.year && r.month).map(r => [r.id + ":" + r.path, r])).values()].sort((a,b) => a.level.localeCompare(b.level) || a.year-b.year || a.month-b.month || a.path.localeCompare(b.path));
mkdirSync(join(process.cwd(), out, ".."), { recursive: true });
writeFileSync(join(process.cwd(), out), JSON.stringify({ version: 1, importedAt: new Date().toISOString(), root, count: unique.length, exams: unique }, null, 2));
console.log(JSON.stringify({ root, out, count: unique.length, byLevel: Object.groupBy(unique, x => x.level) && Object.fromEntries(["N1","N2"].map(l => [l, unique.filter(x => x.level===l).length])) }));
