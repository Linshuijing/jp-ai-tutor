import { questionsOf, type Article, type ExamAnswerItem, type ExamAnswersData, type QuestionItem } from "../types";

export const LETTERS = "ABCD";

export const guidance = {
  "助词选择": "先圈谓语，再标出动作对象、发生地点和移动终点。把选项放回原句，检查动词与助词的搭配。",
  "词汇搭配": "把空格前后的词连起来读。抄下正确搭配，再写出误选词通常搭配的对象。",
  "语法与接续": "先拆空格前的活用形，排除接续不合的选项。再用前后句核对时态、语气和逻辑。",
  "用法辨析": "先给原句里的目标形式写一个功能标签，再逐项找相同功能。注意题干问「同じ」还是「違う」。",
  "汉字读音": "遮住选项读出整词，标记长音、促音和浊音。隔一轮再看汉字默写假名。",
  "语境词义": "先用自己的话改写划线部分，再把候选词放回原句，核对褒贬和语气强弱。",
  "指代还原": "从指示词往前找最近的名词或整句，把候选内容换回原句，核对主语和逻辑。",
  "因果推断": "先写下题干所问的结果。回读前后两句，圈出から、ため、ので，再排除因果倒置的选项。",
  "主旨标题": "先读末段结论和转折后的判断，再用一句话概括全文。删去只覆盖一个例子的标题。",
  "内容核对": "圈出题干中的否定词，逐项定位原文依据，尤其检查范围词、比较对象和绝对化表述。",
  "篇章衔接": "遮住选项，判断空格两侧是转折、递进还是因果，再把接续词代回去读一遍。",
  "人物态度": "先确认说话人和行为主体，划出动作、语气变化和前后反差，再判断情绪。",
  "句意理解": "拆出主干，标出省略的主语、否定和转折。用一句中文复述后再比对选项。",
  "细节定位": "用题干中的人名或关键词定位原段，标出证据句，逐个比对时间、对象和条件。",
};

export type Skill = keyof typeof guidance;

export const reasons = {
  "词汇陌生": "把生词连同原句记下，遮住释义再读一次。",
  "语法混淆": "把误选和正解各写一个例句，圈出接续差异。",
  "定位偏差": "为每个答案标出支持它的原文句子。",
  "漏看否定": "先圈「ない」「違う」「除く」再看选项。",
  "时间不足": "标出卡住的题，第一遍先跳过，留到第二遍集中处理。",
  "犹豫改错": "改选前先指出原答案与哪句原文冲突。",
};
export type Reason = keyof typeof reasons;

export function classify(section: string, q: QuestionItem): Skill {
  const stem = q.stem.normalize("NFKC").replace(/\s/g, "");
  if (section === "cloze") {
    if (/読み方|読みかた/.test(stem)) return "汉字读音";
    if (/使[いえ]方|用法/.test(stem)) return "用法辨析";
    if (!/^\(\d+\)/.test(stem)) return "语境词义";
    if (q.options.every(s => /^(?:[をがにでへとはものし]|から|まで|やら|ほど|ぐらい|くらい|ばかり|ずつ|しか|こそ|きり|だけ|さえ|すら|のみ|だの|なり|なんか|など|[にでとへをの][はもと]|から[はも]|まで[はも])$/.test(s))) {
      return "助词选择";
    }
    if (q.options.every(s => /^[ァ-ヿー]+$/.test(s))) return "词汇搭配";
    if (q.options.every(s => /[\u4e00-\u9fff]/.test(s)) && new Set(q.options.map(s => s[0])).size >= 3) return "词汇搭配";
    if (q.options.some(s => /^(?:とても|たぶん|まるで|たしかに|きっと|どうも|ついに|よほど|いかにも|ちょうど|いちいち|めったに|やっと|そっと|さっと|かすかに|たまに|あたかも|すでに|いっそう|なんとか)$/.test(s))) return "词汇搭配";
    return "语法与接续";
  }
  // 引文中的疑问词不一定是设问本身。
  const ask = stem.replace(/「[^」]*」/g, "");
  if (/入れる|入る|補う|段落.*関係/.test(ask)) return "篇章衔接";
  if (/指す|指して|指した|指している/.test(ask)) return "指代还原";
  if (/なぜ|どうして|理由|原因|根拠/.test(ask)) return "因果推断";
  if (/タイトル|題目|表題|主題|題名|言いたい|述べたい|要旨|何をめぐって/.test(ask)) return "主旨标题";
  if (/合って|合わな|一致|内容と|内容に|反する/.test(ask)) return "内容核对";
  if (/気持ち|態度|心情|感情/.test(ask)) return "人物态度";
  if (/どういう|どんな|意味|解釈|説明|どのような|置き換え|とは、?何/.test(ask)) return "句意理解";
  return "细节定位";
}

export interface ExamItem {
  id: string;
  article: Article;
  q: QuestionItem;
  ans: ExamAnswerItem;
  skill: Skill;
  points: number;
}

export function buildExamItems(articles: Article[], data: ExamAnswersData): ExamItem[] {
  const items: ExamItem[] = [];
  for (const article of articles) {
    const year = data.years[article.year];
    if (!year || article.isDemo) continue;
    for (const q of questionsOf(article)) {
      const id = article.id + ":" + q.number;
      const ans = year.answers[id];
      if (!ans || ans.option !== q.options[LETTERS.indexOf(ans.letter)]) continue;
      items.push({ id, article, q, ans, skill: classify(article.section, q), points: article.section === "reading" ? 2 : 1 });
    }
  }
  return items.sort((a, b) => b.article.year - a.article.year || a.q.number - b.q.number);
}

export function parseMistakes(raw: string, items: ExamItem[]) {
  const allowed = new Set(items.map(item => item.q.number));
  const numbers = new Set<number>();
  const invalid: string[] = [];
  for (const token of raw.normalize("NFKC").split(/[\s,、;。]+/).filter(Boolean)) {
    if (/^\d{1,2}$/.test(token) && allowed.has(Number(token))) numbers.add(Number(token));
    else invalid.push(token);
  }
  return { numbers, invalid };
}

// 只保存复习所需的判定结果，答题卡选项始终留在内存。
export interface ExamRecord {
  result: "right" | "wrong" | "marked";
  reason?: Reason;
  streak: number;
  failures: number;
  reviewed?: string;
}
export type ExamRecords = Record<string, ExamRecord>;

export function accuracy(correct: number, total: number) {
  return total ? Math.round(correct * 1000 / total) / 10 + "%" : "—";
}

export interface Entry extends ExamItem {
  record: ExamRecord;
}

export function localDay(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function recordReview(record: ExamRecord, correct: boolean, today: string): ExamRecord {
  return {
    ...record,
    streak: correct ? Math.min(2, record.streak + 1) : 0,
    failures: record.failures + (correct ? 0 : 1),
    reviewed: today,
  };
}

export function priority(a: Entry, b: Entry) {
  return Number(a.record.streak >= 2) - Number(b.record.streak >= 2)
    || b.record.failures - a.record.failures
    || a.record.streak - b.record.streak
    || b.points - a.points
    || b.article.year - a.article.year
    || a.q.number - b.q.number;
}

export function analyze(items: ExamItem[], records: ExamRecords) {
  const entries = items.filter(item => records[item.id]).map(item => ({ ...item, record: records[item.id] }));
  const mistakes = entries.filter(e => e.record.result !== "right").sort(priority);
  const pending = mistakes.filter(e => e.record.streak < 2);
  const scored = entries.filter(e => e.record.result !== "marked");
  const correct = scored.filter(e => e.record.result === "right").length;
  const groups = [...new Set(entries.map(e => e.skill))].map(skill => {
    const wrong = mistakes.filter(e => e.skill === skill);
    const graded = scored.filter(e => e.skill === skill);
    const lost = wrong.reduce((sum, e) => sum + e.points, 0);
    const remaining = wrong.filter(e => e.record.streak < 2);
    const atRisk = remaining.reduce((sum, e) => sum + e.points, 0);
    return { skill, wrong, graded, lost, remaining, atRisk };
  }).sort((a, b) => b.atRisk - a.atRisk || b.lost - a.lost || b.wrong.length - a.wrong.length);
  return { entries, mistakes, pending, scored, correct, groups };
}
