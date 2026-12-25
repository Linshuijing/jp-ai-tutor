import { n2 } from "./n2.mjs";

export const levels = ["N5", "N4", "N3", "N2", "N1"];
export const sources = [
  ["JLPT 等级能力说明", "https://www.jlpt.jp/about/levelsummary.html"],
  ["JLPT Sensei · N2 语法参考", "https://jlptsensei.com/jlpt-n2-grammar-list/"],
];

// 公开学习清单只作分级参考，编号按清单顺序。没有匹配的表达只作为随文补充。
const referenceIndex = new Map([
  ["一方で", [1, 35]], ["かねない", [2, 45]], ["からといって", [2, 53]], ["ものの", [2, 75]],
  ["にあたって", [3, 86]], ["に限らず", [3, 88]], ["に加えて", [3, 96]], ["に応じて", [3, 99]],
  ["に伴い", [3, 109, "に伴って"]], ["にもかかわらず", [3, 113, "にも関わらず"]],
]);

function reference(level, term) {
  const entry = level === "N2" && referenceIndex.get(term);
  if (!entry) return;
  const [page, number, form = term] = entry;
  return {
    url: sources[1][1] + (page === 1 ? "" : "page/" + page + "/"),
    label: "N2 参考 · JLPT Sensei #" + number + " " + form,
  };
}

// 用词形作 ID 的一部分，调整编排顺序时已有学习记录仍然有效。
function prepare(raw, level) {
  const text = raw.paragraphs.join("\n\n");
  const sentences = text.split(/(?<=。)\s*/u);
  const points = [raw.words, raw.grammar].flatMap((rows, group) =>
    rows.map(([term, second, third]) => ({
      id: raw.id + "/" + term,
      kind: group ? "语法" : "词汇",
      term,
      reading: group ? "" : second,
      meaning: group ? second : third,
      note: group ? third : "",
      reference: group ? reference(level, term) : undefined,
      example: sentences.find(s => s.includes(term)),
    }))
  );
  return { ...raw, level, text, points, section: "jlpt" };
}

export const lessons = Object.entries({ N2: n2 }).flatMap(([level, rows]) =>
  rows.map(row => prepare(row, level))
);

// 从当前分级课文按字面命中检索，选区和同句证据分开标示。
export function lookup(lesson, start, end) {
  const text = lesson.text;
  const left = text.lastIndexOf("。", start - 1) + 1;
  const right = text.indexOf("。", end - 1);
  const sentence = text.slice(left, right < 0 ? undefined : right + 1);
  return lesson.points.filter(p => sentence.includes(p.term)).map(p => {
    const direct = text.slice(Math.max(left, start - p.term.length + 1), end + p.term.length - 1)
      .includes(p.term);
    return { ...p, direct };
  }).sort((a, b) => Number(b.direct) - Number(a.direct));
}

export function questionsFor(lesson) {
  const pool = lessons.filter(l => l.level === lesson.level).flatMap(l => l.points);
  const questions = lesson.points.map(p => {
    const meanings = pool.filter(x => x.kind === p.kind).map(x => x.meaning);
    const i = meanings.indexOf(p.meaning);
    const options = [...new Set([...meanings.slice(i), ...meanings.slice(0, i)])].slice(0, 4);
    return {
      id: p.id, lessonId: lesson.id, kind: p.kind, term: p.term,
      stem: "「" + p.term + "」在句中表示什么？", quote: p.example,
      options, answer: p.meaning, reason: p.note || p.term + "（" + p.reading + "）在这里指“" + p.meaning + "”。"
    };
  });
  for (const key of ["reading", "listening"]) {
    const [stem, options, reason] = lesson[key];
    const kind = key === "reading" ? "阅读" : "听力";
    questions.push({ id: lesson.id + "/" + key, lessonId: lesson.id, kind, term: kind + "理解",
      stem, quote: "", options, answer: options[0], reason });
  }
  return questions;
}

export function shuffle(options) {
  const result = [...options];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
