import { readFileSync } from "node:fs";
import { compileReader, inspectRange } from "../shared/reader.mjs";
import { compileLinks, readingHighlights } from "../shared/grammar-links.mjs";
import { existsSync } from "node:fs";

const read = path => readFileSync(new URL("../data/"+path,import.meta.url),"utf8");
const articles = JSON.parse(read("articles.json"));
const id = process.argv[2] || "203-2014-reading-04";
const article = articles.find(item=>item.id===id);
if (!article) throw Error("未知文章编号 " + id);
const model = compileReader(article.paragraphs,read("reader/"+id+".txt"),read("reader/terms.txt"));
const { sentences, dict } = model;
const file = "reader/"+id+".links.txt";
const groups = existsSync(new URL("../data/"+file,import.meta.url))
  ? compileLinks(model,read(file)) : [];
const words = sentences.flatMap(s=>s.words.filter(w=>w.entry));
const phrases = sentences.flatMap(s=>s.phrases);
const parts = sentences.flatMap(s=>s.parts);
for(const w of [...words,...parts,...phrases]) {
  if (inspectRange(model,w.start,w.end)?.word?.text !== w.text)
    throw Error("反查失败 " + w.start + " " + w.text);
}
const shown = readingHighlights(groups).flat();
console.log({article:id, links:groups.flat().length, linkedSentences:groups.filter(g=>g.length).length,
  highlightedUses:shown.length, highlightedPatterns:new Set(shown.map(l=>l.pattern)).size,
  paragraphs:article.paragraphs.length, sentences:sentences.length,
  chunks:sentences.flatMap(s=>s.chunks).length, words:words.length,
  phrases:phrases.length, parts:parts.length, dictionarySize:dict.size});
