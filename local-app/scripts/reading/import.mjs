import { readFileSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { convert, range } from "./paper.mjs";
const read = (p) => readFileSync(p, "utf8").replace(/^\uFEFF/, "");
const json = (p) => JSON.parse(read(p));
const dir = ".private/jlpt/";
const base = json("data/n2-reading.json").articles.filter((a) => a.readingKind);
const exams = json("data/jlpt-exams.json").exams;

// Levenshtein distance. Substring mode bounds each reference field by
// the best contiguous OCR span, ignoring page headers between fields.
function distance(a, b, substring = false) {
  const row = new Uint32Array(b.length + 1);
  if (!substring) for (let j = 0; j <= b.length; j++) row[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(
        old + 1,
        row[j - 1] + 1,
        diag + Number(a[i - 1] !== b[j - 1]),
      );
      diag = old;
    }
  }
  return substring ? Math.min(...row) : row[b.length];
}
const normalize = (t) => t.normalize("NFKC").replace(/\s/g, "");
function benchmark(gold, articles, scan, markdown) {
  const result = {
    units: 0,
    questions: 0,
    answers: 0,
    chars: 0,
    markdown: 0,
    scan: 0,
    model: 0,
  };
  const sources = [
    normalize(markdown),
    normalize(Object.values(scan.pages).join("")),
  ];
  const fields = {};
  const compare = (expected, actual, kind) => {
    const counts = fields[kind] ??= { fields: 0, chars: 0, markdown: 0, scan: 0, model: 0 };
    counts.fields++;
    const ref = normalize(expected);
    result.chars += ref.length;
    counts.chars += ref.length;
    for (const [i, name] of ["markdown", "scan"].entries()) {
      const raw = sources[i];
      if (!raw.includes(ref)) {
        const errors = distance(ref, raw, true);
        result[name] += errors;
        counts[name] += errors;
      }
    }
    const errors = distance(ref, normalize(actual));
    result.model += errors;
    counts.model += errors;
  };
  gold.forEach((a, i) => {
    const b = articles[i];
    if (!b || a.id !== b.id) throw Error("基准篇目错位");
    result.units++;
    compare(a.paragraphs.join(""), b.paragraphs.join(""),
      a.readingKind === "信息检索" ? "information" : "passage");
    for (const q of a.readingQuestions) {
      const r = b.readingQuestions.find((t) => t.number === q.number);
      if (!r) throw Error("基准题号错位");
      result.questions++;
      result.answers += Number(q.answer === r.answer);
      compare(q.stem, r.stem, "stem");
      q.options.forEach((t, k) => compare(t, r.options[k], "option"));
    }
  });
  return { result, fields };
}
function auditFor(root, first, last) {
  const file = root + ".audit.txt";
  if (!existsSync(file)) return "";
  const text = read(file);
    let digits = "";
    for (const [, n, row] of text.matchAll(
      /^K\s*(\d+)\s*[|｜]\s*([0-4 ]+)/gm,
    )) {
      if (+n === first + digits.length) digits += row.replaceAll(" ", "");
    }
    if (digits.length === last - first + 1)
      return (
        "K" +
        first +
        "|" +
        digits +
        "\n" +
        (text.match(/^!.*/gm) || []).join("\n")
      );
  return "";
}
const report = { papers: {}, retry: [], benchmark: {} };
const automatic = [];
for (const exam of exams) {
  const { id } = exam,
    root = dir + id;
  try {
    const scan = json(root + ".scan.json");
    const review = auditFor(root, ...range(id));
    const draft = read(root + ".extract.txt");
    const { articles, ...metrics } = convert(exam, scan, draft, review);
    const gold = base.filter(
      (a) => a.exam === id.slice(3) && exam.level === "N2",
    );
    if (gold.length) {
      const { result, fields } = benchmark(gold, articles, scan, exam.markdown);
      metrics.fieldErrors = fields;
      report.fieldErrors ??= {};
      for (const [kind, counts] of Object.entries(fields)) {
        const totals = report.fieldErrors[kind] ??= {};
        for (const [name, n] of Object.entries(counts))
          totals[name] = (totals[name] || 0) + n;
      }
      for (const [k, v] of Object.entries(result))
        report.benchmark[k] = (report.benchmark[k] || 0) + v;
      metrics.benchmark = result;
      metrics.referenceDifferences = gold
        .flatMap((a) => a.readingQuestions)
        .filter((q) => String(q.answer) !== metrics.answers[q.number - 55])
        .map((q) => ({
          number: q.number,
          retained: q.answer,
          sheet: +metrics.answers[q.number - 55],
        }));
    } else automatic.push(...articles);
    const counts = (k) => articles.reduce((n, a) => n + a[k].length, 0);
    report.papers[id] = {
      pages: Object.keys(scan.pages),
      units: articles.length,
      questions: counts("readingQuestions"),
      tables: counts("tables"),
      underlines: counts("underlines"),
      annotations: counts("annotations"),
      ...metrics,
    };
    if (!review || metrics.conflicts.some((c) => c.key !== String(c.sheet)))
      report.retry.push({ id, phase: "audit" });
  } catch (e) {
    report.retry.push({ id, phase: "extract", error: e.message });
  }
}
const output = { version: 1, count: automatic.length, articles: automatic };
const write = (file, data) => {
  writeFileSync(file + ".tmp", JSON.stringify(data, null, 2) + "\n");
  renameSync(file + ".tmp", file);
};
write(dir + "report.json", report);
console.log(
  report.benchmark,
  report.retry.map((r) => r.id + " " + (r.error || r.phase)),
  automatic.length,
);
if (
  report.retry.length ||
  Object.keys(report.papers).length !== 64 ||
  report.benchmark.questions !== 126 ||
  Object.entries(report.papers).some(([id, p]) =>
    p.referenceDifferences?.some(
      (q) =>
        id !== "N2-2011-12" ||
        q.number !== 55 ||
        q.retained !== 1 ||
        q.sheet !== 3,
    ),
  )
) {
  process.exitCode = 1;
  if (process.argv.includes("--preview")) write(dir + "preview.json", output);
} else {
  write("data/jlpt-reading.json", output);
  write("data/jlpt-quality.json", report);
}
