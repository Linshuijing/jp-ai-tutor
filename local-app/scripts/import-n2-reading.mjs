import { splitPaper } from "./n2-passages.mjs";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
const root = process.argv[2] || "D:/JLPT/N2真题_Markdown";
const answerRoot = root;
const out = process.argv[3] || "data/n2-reading.json";
const manualPath = join(process.cwd(), "data/n2-reading-manual.json");
const manual = JSON.parse(readFileSync(manualPath, "utf8"));
const files = readdirSync(root).filter(
  (x) =>
    x.endsWith(".md") &&
    /(真题|N2\.md$)/i.test(x) &&
    !/(答案|解析|听力|译文)/.test(x),
);
function parse(file) {
  const raw = readFileSync(join(root, file), "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n");
  const title =
    (/^title:\s*["']?(.*?)["']?$/m.exec(raw) || [])[1] ||
    file.replace(/\.md$/, "");
  const m =
    /(20\d{2})年?\s*(0?7|12)月/.exec(title) ||
    /(20\d{2})年?(0?7|12)月/.exec(file);
  const year = Number(m?.[1] || 0),
    month = Number(m?.[2] || 0);
  const start = raw.search(/読解/);
  if (start < 0) return null;
  let body = raw.slice(start).replace(/^読解\s*/, "");
  const stop = body.search(/\n(?:聴解|听力)\s*\n/);
  if (stop > 0) body = body.slice(0, stop);
  const lines = body
    .split("\n")
    .map((x) => x.trim())
    .filter((x) => x && !/^<!--/.test(x) && !/^第\s*\d+\s*页/.test(x));
  const paragraphs = [];
  let buf = "";
  for (const line of lines) {
    if (/^問題/.test(line) && buf.length > 80) {
      paragraphs.push(buf);
      buf = "";
    }
    buf += (buf ? "\n" : "") + line;
  }
  if (buf) paragraphs.push(buf);
  const clean = paragraphs.filter((x) => x.length > 20).slice(0, 80);
  const answerFile = readdirSync(answerRoot).find((x) => {
    const am = /(20\d{2})年\s*(0?7|12)月/.exec(x);
    return (
      am &&
      Number(am[1]) === year &&
      Number(am[2]) === month &&
      x.includes("答案解析")
    );
  });
  const id = `jlpt-n2-${year}-${String(month).padStart(2, "0")}-reading`;

  const readingQuestions = manual.questions[id] ?? [];
  if (year >= 2010 && year <= 2012 && !readingQuestions.length)
    throw Error(id + " 缺少校对记录");
  if (readingQuestions.length) {
    if (!answerFile || readingQuestions.length !== 21)
      throw Error(id + " 缺少解析或题目");
    for (const [i, q] of readingQuestions.entries()) {
      if (
        q.number !== 55 + i ||
        typeof q.stem !== "string" ||
        !q.stem.trim() ||
        !Array.isArray(q.options) ||
        q.options.length !== 4 ||
        q.options.some((x) => typeof x !== "string" || !x.trim()) ||
        new Set(q.options.map((x) => x.trim())).size !== 4 ||
        ![1, 2, 3, 4].includes(q.answer)
      )
        throw Error(id + " 题目无效 " + (55 + i));
    }
  }
  const answerKey = Object.fromEntries(
    readingQuestions.map((q) => [q.number, String(q.answer)]),
  );
  return {
    id,
    exam: year + "-" + String(month).padStart(2, "0"),
    year,
    section: "reading",
    passageIndex: 0,
    title: title + " 阅读",
    paragraphs: clean,
    readingQuestions,
    verificationStatus: "ocr-needs-review",
    sources: [
      { url: "", locator: file, access: "local OCR", license: "user-provided" },
    ],
    notes: [
      readingQuestions.length
        ? "题目按原卷及解析校对，正文 OCR 待复核"
        : "正文及题目待复核",
    ],
    conversion: {
      source: file,
      answerSource: answerFile || null,
      status: readingQuestions.length ? "questions-verified" : "pending",
      questionCount: readingQuestions.length,
      answerKey,
    },
  };
}

const papers = files.map(parse).filter(Boolean);
for (const id of Object.keys(manual.questions)) {
  if (!papers.some((p) => p.id === id))
    throw Error(id + " 未匹配到原卷，停止覆盖");
}
const articles = papers.flatMap((paper) => {
  if (!paper.readingQuestions.length) return [paper];
  const source = readFileSync(
    join("data", "n2-passages", paper.exam + ".txt"),
    "utf8",
  );
  return splitPaper(paper, source);
});
if (new Set(articles.map((a) => a.id)).size !== articles.length)
  throw Error("重复 Article ID");
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(
  out,
  JSON.stringify({ version: 2, count: articles.length, articles }, null, 2),
);
console.log({ papers: papers.length, articles: articles.length });
