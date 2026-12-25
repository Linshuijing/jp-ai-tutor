import { studyStore } from "../account/store";
import { useSyncExternalStore } from "react";
import grammar from "./grammar.json";
import words from "./words.json";
import texts from "./passages.json";
import sentences from "./sentences.json";

export type Passage = {
  ja: string;
  zh: string;
  chunks: { ja: string; zh: string; role: string }[];
};
export const passages: Record<string, Passage> = texts;
export const ids = Object.keys(passages).sort((a, b) =>
  Number(b.slice(0, 4)) - Number(a.slice(0, 4)) || a.localeCompare(b));
export const years = [...new Set(ids.map(id => id.slice(0, 4)))];

export type Card = {
  key: string;
  reading: string;
  zh: string;
  hits: Partial<Record<string, number>>;
  example: string;
  focus: string;
  year: number;
  translation: string;
  tip: string;
  reasons: string[];
  options: string[];
};
export type Question = Card & {
  id: string;
  kind: "词汇" | "语法" | "句译";
  core: boolean;
  source?: string;
};
function sourceOf(card: Card) {
  return ids.find(id => id.startsWith(String(card.year)) &&
    (passages[id].ja.includes(card.example.replace(/。$/, "")) || card.example.includes(passages[id].ja)));
}
export const vocabulary: Question[] = (words as Card[]).map((word, i) => ({
  ...word, id: "w" + word.key, kind: "词汇", core: i < 50, source: sourceOf(word),
}));
export const patterns: Question[] = (grammar as Card[]).map((entry, i) => ({
  ...entry, id: "g" + entry.key, kind: "语法", core: i < 30, source: sourceOf(entry),
}));
const lines: Question[] = sentences.map(({ source, example, options, reasons, tip }) => ({
  id: "s" + source, kind: "句译", key: source, example, focus: "", reading: "", core: true,
  hits: {}, year: Number(source.slice(0, 4)), source, translation: options[0], zh: options[0],
  options, reasons, tip,
}));
export const questions = [...lines, ...patterns, ...vocabulary];
export const byId = new Map(questions.map(q => [q.id, q]));
export const essential = Array.from({ length: 10 }, (_, i) => [
  ...patterns.slice(i * 3, i * 3 + 3), ...lines.slice(i * 2, i * 2 + 2),
  ...vocabulary.slice(i * 5, i * 5 + 5),
]).flat();
export function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
const topics: [string, RegExp][] = [
  ["动作完成", /てしま|でしま/],
  ["意图", /[おこごそぞとどのほぼぽもろよ]うとす/],
  ["转述", /たそうだ|たそうです|といわれ|とされて|と呼ばれ/],
  ["限定", /しか(?!し|も).{1,16}(?:ない|ません|まい)|に過ぎな|だけでなく|ほかはない/],
  ["否定范围", /けっして|決して|ではな(?:い|く|かった)|ではありません|なくなる|ことがない/],
  ["义务", /なければな|ねばなら|べき|てはなら/],
  ["推测", /かもしれ|かもわか|だろう|でしょう|であろう|ようで|まいか|はず|に違いな/],
  ["转折让步", /にもかかわらず|それどころか|なのに|けれど|しかし|ところが|それにしても|だからといって|たって/],
  ["变化趋势", /つつあ|につれて|にしたがって|になっ|なってき|ていく|てきた/],
  ["程度", /ほど|いかに|どんなに|どれほど|少なからず|きわめて|ますます/],
  ["立场与对象", /にとって|に対して|に対する|について|において|における/],
  ["因果与手段", /によって|により|による|ために|からだ|からで|ので、|を通じて|を通して/],
  ["引用与定义", /という|とは、|といわれ|とされて|といえる/],
  ["被动或可能", /られ|されて|われて|ことができ/],
];
function sharesTopic(a: string, b: string) {
  return topics.find(([, re]) => re.test(a) && re.test(b))?.[0];
}
function hasFocus(q: Question, text: string) {
  return q.focus.length >= 2 && text.includes(q.focus);
}
const linked = new Map(ids.map(id => [id, questions.filter(q => q.source === id ||
  (hasFocus(q, passages[id].ja) && q.hits[id.slice(0, 4)]))]));
export function related(id: string) {
  return linked.get(id)!;
}
export function similarPassages(id: string) {
  return ids.filter(other => other.slice(0, 4) !== id.slice(0, 4)).flatMap(other => {
    const topic = sharesTopic(passages[id].ja, passages[other].ja) ||
      related(id).find(q => related(other).includes(q))?.key;
    return topic ? [{ id: other, topic }] : [];
  });
}
export function similarQuestions(q: Question) {
  const matches = questions.filter(item => item.id !== q.id &&
    (hasFocus(q, item.example) || hasFocus(item, q.example) || (q.source && q.source === item.source)));
  const others = questions.filter(item => item !== q && sharesTopic(q.example, item.example));
  return [...new Set([q, ...matches, ...others])].slice(0, 5);
}

export type Grade = {
  answer: string;
  score: number;
  points: number[];
  feedback: string;
  tags: string[];
  revision: string;
  detail: string;
  correct: string[];
  wrong: string[];
  at: number;
};
export type Page = "冲刺首页" | "词汇" | "语法" | "选择题" | "口述翻译" | "错题复习" | "考前速记";
export type Round = {
  returnTo?: Page;
  title: string;
  items: string[];
  index: number;
  answers: Record<string, number>;
  order: number[][];
  test: boolean;
  finished: boolean;
  fast: boolean;
};
export type Mock = {
  year: string;
  end: number;
  answers: Record<string, string>;
  submitted: boolean;
  results: Record<string, Grade>;
};
export type Progress = {
  page: Page;
  current: string;
  detailed?: boolean;
  marks: Record<string, string>;
  drafts: Record<string, string>;
  history: Record<string, Grade[]>;
  attempts: Record<string, boolean>;
  seen: Record<string, boolean>;
  round?: Round;
  savedCore?: Round;
  today: Record<string, string>;
  mock?: Mock;
  study: { scope: string; query: string; offset: number; sort?: string };
};
const storageKey = "jp203.translation.v1";
const initial: Progress = {
  page: "冲刺首页", current: ids[0], marks: {}, drafts: {}, history: {}, attempts: {}, seen: {},
  today: {}, study: { scope: "核心", query: "", offset: 0 },
};
function restore(): Progress {
  try {
    const saved = JSON.parse(studyStore.getItem(storageKey) || "{}");
    const state = { ...initial, ...saved };
    if (!ids.includes(state.current)) state.current = ids[0];
    for (const key of ["round", "savedCore"]) {
      const round = state[key];
      if (round && (!round.items[round.index] || round.items.some((id: string) => !byId.has(id)))) {
        state[key] = undefined;
      }
    }
    return state;
  } catch {
    return initial;
  }
}
let state = restore();
const listeners = new Set<() => void>();
export function update(changes: Partial<Progress>) {
  state = { ...state, ...changes };
  try {
    studyStore.setItem(storageKey, JSON.stringify(state));
    status.saveError = false;
  } catch {
    status.saveError = true;
  }
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useProgress() {
  return useSyncExternalStore(subscribe, () => state);
}
export const status = {
  pending: new Set<string>(), errors: new Map<string, string>(), saveError: false,
};
export function record(id: string) {
  return { ...state.today, [id]: new Date().toLocaleDateString() };
}
export function dialogOpen() {
  return !!document.querySelector('[role="dialog"]:not([aria-hidden="true"])');
}
export function move(page: Page, changes: Partial<Progress> = {}) {
  update({ page, ...changes });
  requestAnimationFrame(() => {
    const sheet = document.querySelector(".sprint .sp-sheet");
    if (sheet && page !== "冲刺首页" && window.innerWidth <= 700) {
      sheet.scrollIntoView({ block: "start" });
    } else {
      window.scrollTo(0, 0);
    }
  });
}
export function begin(title: string, list: Question[], test = false, fast = false) {
  if (!list.length) return;
  if (title === "考前必做" && state.savedCore) {
    move("选择题", { round: state.savedCore, savedCore: undefined });
    return;
  }
  const savedCore = state.round?.title === "考前必做" && !state.round.finished ? state.round : state.savedCore;
  move("选择题", { savedCore, round: {
    returnTo: state.page === "选择题" ? state.round?.returnTo : state.page,
    title, test, fast, finished: false, items: list.map(q => q.id), index: 0,
    answers: {}, order: list.map(() => shuffle([0, 1, 2, 3])),
  } });
}
export function latest(p: Progress, id: string) {
  return p.history[id]?.at(-1);
}
export function writeDraft(id: string, text: string, mock = false) {
  if (mock) {
    if (state.mock && !state.mock.submitted) {
      if (Date.now() >= state.mock.end) return submitMock();
      update({ mock: { ...state.mock, answers: { ...state.mock.answers, [id]: text.slice(0, 1500) } } });
    }
  } else {
    update({ drafts: { ...state.drafts, [id]: text } });
  }
}
export async function grade(id: string, answer: string, detailed = false, mockEnd?: number) {
  if (!answer.trim() || answer.length > 1500 || status.pending.has(id)) return;
  status.pending.add(id);
  status.errors.delete(id);
  update({});
  try {
    const response = await fetch("/api/translation-grade", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, answer, detailed }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || "评分失败，请重试。");
    const entry: Grade = { ...result, answer, at: Date.now() };
    const previous = state.history[id] || [];
    const duplicate = previous.at(-1)?.answer === answer;
    const history = { ...state.history, [id]: [...(duplicate ? previous.slice(0, -1) : previous), entry].slice(-6) };
    const mock = state.mock && state.mock.end === mockEnd
      ? { ...state.mock, results: { ...state.mock.results, [id]: entry } } : state.mock;
    update({ history, today: record(id), mock });
  } catch (e) {
    status.errors.set(id, e instanceof Error ? e.message : "评分失败，请重试。");
  } finally {
    status.pending.delete(id);
    update({});
  }
}
export function submitMock() {
  const mock = state.mock;
  if (!mock || mock.submitted) return;
  update({ mock: { ...mock, submitted: true } });
  requestAnimationFrame(() => document.getElementById("sp-results")?.scrollIntoView({ block: "center" }));
  for (const [id, answer] of Object.entries(mock.answers)) void grade(id, answer, false, mock.end);
}
