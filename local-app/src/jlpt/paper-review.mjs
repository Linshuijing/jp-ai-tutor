import { latest, recordAttempt } from "./review.mjs";

export const questionId = (article, q) => article.id + ":" + q.number;

// Only ordinary papers feed timed training, diagnosis and review scheduling.
function practiceOnly(article) {
  return article.verificationStatus === "web-supplemented-practice" || article.verificationStatus === "ungraded";
}

export function grade(article, choices, progress, at) {
  if (article.verificationStatus === "ungraded") return { next: progress, score: 0, total: 0 };
  let next = progress,
    score = 0,
    total = 0;
  for (const q of article.readingQuestions) {
    if (![1, 2, 3, 4].includes(q.answer)) continue;
    const selected = choices[q.number] || 0;
    if (![0, 1, 2, 3, 4].includes(selected)) throw Error("选项无效");
    const ok = selected === q.answer;
    score += Number(ok);
    total++;
    if (practiceOnly(article)) continue;
    next = recordAttempt(
      next,
      questionId(article, q),
      selected ? "ABCD"[selected - 1] : "未作答",
      ok ? 3 : 1,
      at,
      "choice",
    );
  }
  return { next, score, total };
}

export function diagnosis(articles, progress, now) {
  const stats = new Map(),
    wrong = [],
    due = [];
  for (const article of articles) {
    if (practiceOnly(article)) continue;
    for (const q of article.readingQuestions) {
      const last = latest(progress[questionId(article, q)]);
      if (!last || !q.answer) continue;
      const item = { article, q, last };
      if (!last.correct) wrong.push(item);
      if (last.due <= now) due.push(item);
      const kind = article.readingKind;
      const row = stats.get(kind) || { kind, correct: 0, count: 0 };
      row.correct += Number(last.correct);
      row.count++;
      stats.set(kind, row);
    }
  }
  return {
    wrong: wrong.sort((a, b) => b.last.at - a.last.at),
    due: due.sort(
      (a, b) =>
        Number(a.last.correct) - Number(b.last.correct) ||
        a.last.due - b.last.due,
    ),
    stats: [...stats.values()].sort(
      (a, b) => a.correct / a.count - b.correct / b.count || b.count - a.count,
    ),
  };
}

// Prefer a literal, unique audit quote. For earlier papers use a lexical hint,
// never present a heuristic match as a verified rationale.
export function evidence(article, q) {
  const body = article.paragraphs.join("\n\n");
  const quote = q.evidence;
  if (
    quote &&
    body.includes(quote) &&
    body.indexOf(quote) === body.lastIndexOf(quote)
  ) {
    const start = body.indexOf(quote);
    return { text: quote, start, end: start + quote.length, source: "AI 依据" };
  }
  const option = q.options[q.answer - 1] || "";
  const terms = (t) =>
    new Set([...t.matchAll(/(?=([\p{L}\d]{2}))/gu)].map((m) => m[1]));
  const stem = terms(q.stem),
    answer = terms(option);
  let best,
    max = 0;
  for (const m of body.matchAll(/[^。！？\n]+[。！？]?/g)) {
    const text = m[0];
    let score = 0;
    for (const t of terms(text))
      score += (stem.has(t) ? 1 : 0) + (answer.has(t) ? 2 : 0);
    score /= Math.sqrt(Math.max(20, text.length));
    if (score > max) {
      max = score;
      best = {
        text,
        start: m.index,
        end: m.index + text.length,
        source: "相关原句",
      };
    }
  }
  return best;
}
