import { createEmptyCard, fsrs, Rating } from "ts-fsrs";

const scheduler = fsrs({ enable_fuzz: false });

export function record(progress, question, choice, confidence, at) {
  if (!question.options.includes(choice) || ![2, 3, 4].includes(confidence)) {
    throw new Error("选项或自评无效");
  }
  const correct = choice === question.answer;
  const grade = correct ? confidence : Rating.Again;
  return recordAttempt(progress, question.id, choice, grade, at, "choice");
}

export function recordAttempt(progress, id, choice, grade, at, mode) {
  if (![1,2,3,4].includes(grade) || typeof choice !== "string" || !mode) throw new Error("训练记录无效");
  const old = progress[id];
  const correct = grade !== Rating.Again;
  const now = new Date(at);
  const { card } = scheduler.next(old?.card ?? createEmptyCard(now), now, grade);
  const attempt = { at, choice, correct, grade, due: card.due.getTime(), mode };
  return { ...progress, [id]: {
    ...old, card, attempts: [...(old?.attempts ?? []), attempt]
  } };
}

export function latest(entry) {
  return entry?.attempts?.at(-1);
}

export function reviewQueue(questions, progress, now) {
  return questions.filter(q => (latest(progress[q.id])?.due ?? Infinity) <= now)
    .sort((a, b) => {
      const x = progress[a.id], y = progress[b.id];
      return Number(latest(x).correct) - Number(latest(y).correct)
        || Number(!!y.marked) - Number(!!x.marked)
        || latest(x).due - latest(y).due;
    });
}
