import { lessons, questionsFor } from "../../shared/jlpt.mjs";
import { latest } from "./review.mjs";
import { sentences } from "./sentences.mjs";

export const labels = {
  recall:"中译日默写", cloze:"原句填空", kana:"假名拼写", order:"语块排序",
  translation:"整句翻译", dictation:"听音写词", flash:"翻卡回忆", answer:"读听简答", choice:"选择题",
};
export const selfModes = ["translation", "flash", "answer"];

export const material = lessons.flatMap(lesson => questionsFor(lesson).map(q => {
  const point = lesson.points.find(p => p.id === q.id);
  const pair = sentences[q.id];
  const modes = q.kind === "词汇" ? ["recall","kana","cloze","dictation","flash"]
    : q.kind === "语法" ? ["cloze", ...(pair ? ["order","translation"] : []), "flash"] : ["answer"];
  return { ...q, source: lesson.title, reading: point?.reading || "", modes,
    chunks: pair?.[0].split("|") || [], translation: pair?.[1] || "",
    context: q.kind === "听力" ? lesson.audio : lesson.text };
}));

export function noteCards(notes) {
  return notes.filter(n => n.body.trim() && n.title.trim()).map(n => ({
    id: /^n2:(?:[a-f0-9]{16}|[a-f0-9]{20})$/.test(n.key ?? "") ? n.key : "personal/" + n.id, lessonId: "", source: "我的笔记", term:n.title, kind:"笔记",
    answer:n.body, quote:n.source?.text || "", modes:["flash"], reason:"", stem:"", context:"",
    chunks:[], reading:"", translation:""
  }));
}

// 复用已有选择题的原句，保留原题号和解析。独立记录主动回忆结果。
export function convertQuiz(bank, generated, records, progress) {
  return [...bank.filter(q => q.type === "blank"), ...generated].flatMap(q => {
    const id = "quiz/" + q.id;
    const record = records[q.id];
    if (!q.kind && !record?.w && !progress[id]) return [];
    const text = (q.source || q.jp || "").trim();
    const target = (q.options?.[q.ans] || q.ansText || "").trim();
    if (!text || !target || id.length > 194) return [];
    const base = {id, lessonId:"", reading:"", chunks:[], context:"", stem:"",
      source:q.kind ? "AI 笔记题" : "专项填空 · " + q.id, kind:q.kind ? "笔记题" : "专项题",
      reason:q.explain || "", wrongAt:record?.w ? record.u || 1 : 0};
    if (q.kind === "ja-zh" || q.kind === "zh-ja") {
      return [{...base,term:q.noteTitle || "笔记翻译",quote:text,answer:target,translation:target,
        reverse:q.kind==="zh-ja",modes:["translation"]}];
    }
    if ((text.match(/[_＿]+/g) || []).length !== 1) return [];
    return [{...base,term:target,answer:q.cn || "",gap:text.replace(/[_＿]+/,"（　　　）"),
      quote:text.replace(/[_＿]+/,()=>target),translation:"",modes:q.cn ? ["cloze","flash"] : ["cloze"]}];
  });
}

export function normalize(value) {
  return value.normalize("NFKC").trim().replace(/\s+/gu, "")
    .replace(/[ァ-ヶ]/gu, c => String.fromCharCode(c.charCodeAt(0) - 96));
}
export function match(item, mode, input) {
  if (mode === "order") return input === item.quote;
  if (!["kana","cloze","recall","dictation"].includes(mode)) throw new Error("请对照参考答案自评");
  const accepted = mode === "kana" ? [item.reading] : [item.term,item.reading];
  return accepted.filter(Boolean).some(v => normalize(v) === normalize(input));
}

export function assessment(entry, now) {
  const last = latest(entry);
  const recent = entry?.attempts?.slice(-3) || [];
  const misses = recent.filter(a => !a.correct).length;
  const due = !!last && last.due <= now;
  const weak = !!last && (!last.correct || misses >= 2 || last.grade === 2);
  const stable = recent.length === 3 && recent.every(a => a.grade >= 3);
  const reason = !last ? entry?.marked ? "主动标记" : "未练习" : !last.correct ? "上次未答对" :
    misses >= 2 ? "最近三次错了两次" : last.grade === 2 ? "上次自评困难" : stable ? "连续三次顺利" : "巩固中";
  return {due,weak,stable,misses,reason,marked:!!entry?.marked,last};
}

// 先按到期与薄弱证据排序，再考虑自主标记、未练习和上次作答时间。
export function rank(items, progress, now, preferred = "") {
  return items.map(item => {
    const state = assessment(progress[item.id],now);
    if (item.wrongAt > (state.last?.at || 0)) {
      state.weak = true;
      state.stable = false;
      state.reason = "最近选择题答错";
    }
    const {due,weak,marked,last} = state;
    const bucket = due ? 0 : weak ? 1 : !last && marked ? 2 : !last ? 3 : marked ? 4 : 5;
    return {item,state,bucket};
  }).sort((a,b) => a.bucket - b.bucket
    || Number(b.state.weak) - Number(a.state.weak)
    || b.state.misses - a.state.misses
    || Number(b.state.marked) - Number(a.state.marked)
    || (a.state.last?.due || 0) - (b.state.last?.due || 0)
    || Number(b.item.lessonId === preferred) - Number(a.item.lessonId === preferred));
}

export function nextMode(item, previous) {
  const modes = item.modes;
  if (previous === "recall" && modes.includes("cloze")) return "cloze";
  if (previous === "cloze" && modes.includes("kana")) return "kana";
  if (previous === "kana") return "flash";
  // 每日混合训练默认不依赖设备的日语语音。
  const cycle = modes.filter(m => m !== "dictation");
  return cycle[(cycle.indexOf(previous) + 1) % cycle.length];
}

export function dayKey(date) {
  const d = new Date(date);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
}
export function timeline(progress, now, days = 28) {
  const counts = new Map();
  const events = [];
  for (const [id, entry] of Object.entries(progress)) {
    for (const a of entry.attempts || []) {
      if (!Number.isFinite(a.at) || a.at > now) continue;
      const key = dayKey(a.at);
      const row = counts.get(key) || {key,total:0,correct:0};
      row.total++;
      if (a.correct) row.correct++;
      counts.set(key,row);
      events.push({...a,id,key,mode:a.mode || "choice"});
    }
  }
  const d = new Date(now);
  d.setHours(12,0,0,0);
  const ago = offset => dayKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()-offset,12));
  const calendar = Array.from({length:days}, (_,i) => {
    const key = ago(days-1-i);
    return counts.get(key) || {key,total:0,correct:0};
  });
  let streak = 0;
  const start = counts.has(ago(0)) ? 0 : 1;
  while (counts.has(ago(streak+start))) streak++;
  return {calendar,streak,events:events.sort((a,b)=>b.at-a.at),today:calendar.at(-1)};
}
