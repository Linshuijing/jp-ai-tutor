import { useEffect } from "react";
import type { Article } from "../types";
import { begin, essential, ids, latest, move, passages, patterns, questions, related, similarQuestions, status, submitMock, useProgress, vocabulary, years, type Page, type Question } from "./data";
import Practice from "./Practice";
import { Quiz, Study } from "./Study";
import "./sprint.css";

const pages: Page[] = ["冲刺首页", "词汇", "语法", "选择题", "口述翻译", "错题复习", "考前速记"];
const polysemy = ["立つ", "求める", "受ける", "よく", "開く", "かける", "見える", "扱う", "聞く", "仕方", "成り立つ", "左右", "とらえる", "はらむ", "もっとも", "かえって", "目指す", "示す"];
const pitfalls = /ない|なく|のに|まい|ても|さえ|わけ|べき|ば～|かかわらず|といって/;

function Home() {
  const p = useProgress();
  const learned = (list: Question[]) => list.filter(q => q.core && p.seen[q.id]).length;
  const count = essential.filter(q => q.id in p.attempts).length;
  const done = ids.filter(id => latest(p, id) || p.seen[id]).length;
  const graded = ids.filter(id => latest(p, id)).length;
  const today = Object.values(p.today).filter(v => v === new Date().toLocaleDateString()).length;
  const minutes = Math.ceil((80 - done) * 1.25 + (100 - count) * 0.4 +
    (50 - learned(vocabulary)) * 0.3 + (30 - learned(patterns)) * 0.67);
  return <>
    <section className="sp-hero">
      <div><small>日译汉　2011 — 2026</small>
        <h2>翻译冲刺</h2>
        <span>今天练过 {today} 项　·　核心练习预计还需 {minutes} 分钟</span>
      </div>
      {p.round && !p.round.finished
        ? <button onClick={() => move("选择题")}>继续 {p.round.title} →</button>
        : !today && !done && !count && !learned(vocabulary)
          ? <button onClick={() => move("词汇", { study: { scope: "核心", query: "", offset: 0 } })}>从核心词汇开始 →</button>
          : <button onClick={() => move("口述翻译")}>口述 {p.current.replace("-", " · ")} →</button>}
    </section>
    <div className="sp-grid">
      {([["词汇", "核心词汇", learned(vocabulary), 50], ["语法", "常考语法", learned(patterns), 30],
         ["选择题", "考前必做", count, 100], ["口述翻译", "真题口述", done, 80]] as const).map(([page, title, n, total]) =>
        <button className="sp-tile" key={title} onClick={() => {
          if (page === "选择题" && (p.round?.title !== title || p.round.finished)) begin(title, essential);
          else move(page, { study: { scope: "核心", query: "", offset: 0 } });
        }}><span>{title}</span><b>{n} / {total}</b><progress value={n} max={total} /></button>)}
    </div>
    <section className="sp-sheet">
      <div className="sp-row"><h3>历年翻译</h3><small>每题 3 分 · 已评 {graded} 题 · 仅看译文 {done - graded} 题</small>
        <button className="sp-right" onClick={() => move("口述翻译", { current: ids.find(id => !p.seen[id] && !latest(p, id)) || ids[0] })}>{done === ids.length ? "从头复习" : "下一道未练题"} →</button>
      </div>
      <div className="sp-years">{ids.filter(id => id.endsWith("41")).map(id => {
        const group = ids.filter(k => k.startsWith(id.slice(0, 4)));
        return <button key={id} onClick={() => move("口述翻译", { current: id })}>{id.slice(0, 4)}
          <small>{group.filter(k => p.seen[k] || latest(p, k)).length}/5</small></button>;
      })}</div>
    </section>
  </>;
}

function Review({ quick }: { quick: boolean }) {
  const p = useProgress();
  const weak = questions.filter(q => p.attempts[q.id] === false || ["不会", "不熟"].includes(p.marks[q.id]));
  const low = ids.filter(id => (latest(p, id)?.score ?? 3) < 2 || ["不会", "不熟"].includes(p.marks[id]));
  const grades = ids.map(id => latest(p, id)).filter(g => !!g);
  const errors = grades.flatMap(g => g.tags);
  const tags = [...new Set(errors)].map(tag => ({ tag, count: errors.filter(t => t === tag).length })).sort((a, b) => b.count - a.count);
  if (quick) {
    const tricky = vocabulary.filter(q => polysemy.includes(q.key));
    const traps = [...patterns.filter(q => pitfalls.test(q.key)), ...questions.filter(q => q.kind === "句译")];
    return <section className="sp-sheet">
      <h2>考前 30 分钟</h2>
      <h3>先看个人易错点 · 10 分钟</h3>
      <div className="sp-row">
        <button onClick={() => move("错题复习")}>回看薄弱项 · {weak.length + low.length}</button>
        <button onClick={() => begin("熟词生义", tricky)}>熟词生义</button>
        <button onClick={() => begin("翻译陷阱", traps)}>翻译陷阱</button>
      </div>
      <h3>核心词汇与常用译法 · 15 分钟</h3>
      {[...new Set([...weak.slice(0, 10), ...patterns.slice(0, 30), ...vocabulary.slice(0, 50)])].map(q =>
        <details key={q.id}><summary><b>{q.key}</b>　{q.zh}</summary>{q.example}<p>{q.translation}</p>{q.tip}</details>)}
      <h3>临场拆句 · 5 分钟</h3>
      <p>先圈出句末谓语和否定，倒推谁做了什么。长定语先单独译成一句，再接回中心词。遇到「それ」先在上一句找指代对象。</p>
      <p>生词卡住时，先保住主语、动作和因果关系。从上下文判断大类，避免凭空补细节。交卷前再核对数量、时间、主客体和推测语气。</p>
      <h3>常用表达</h3>
      {patterns.slice(30).map(q => <p key={q.id}><b>{q.key}</b>　{q.zh}</p>)}
    </section>;
  }
  return <section className="sp-sheet">
    <h2>复习报告</h2>
    <p>选择题已答 {Object.keys(p.attempts).length} / {questions.length}，答对 {Object.values(p.attempts).filter(Boolean).length} 题。口述已评 {grades.length} / 80 题
      {grades.length ? "，平均估分 " + (grades.reduce((sum, g) => sum + g.score, 0) / grades.length).toFixed(2) + " / 3" : ""}。</p>
    <div className="sp-row">{tags.map(t => <b key={t.tag}>{t.tag} {t.count} 次</b>)}</div>
    {grades.length > 0 && <details><summary>按年份看估分</summary>
      {years.map(year => {
        const scores = ids.filter(k => k.startsWith(year)).map(k => latest(p, k)).filter(g => !!g);
        if (!scores.length) return null;
        const sum = scores.reduce((n, g) => n + g.score, 0);
        return <div key={year} className="sp-row">
          <button onClick={() => move("口述翻译", { current: year + "-41" })}>{year} 年</button>
          <span>已评 {scores.length} / 5 题　小计 {sum.toFixed(1)} / {scores.length * 3} 分</span>
        </div>;
      })}
    </details>}
    <h3>低分与标记题 · {low.length}</h3>
    <small>按每题最近一次评分统计。低于 2 分或标为「不会」「不熟」的题目会进入复习。</small>
    {low.map(id => <div className="sp-row" key={id}>
      <button onClick={() => move("口述翻译", { current: id })}>{id}　{latest(p, id)?.score ?? "未评"} →</button>
      <span>{passages[id].ja.slice(0, 17)}…</span>
      {related(id).length > 0 && <button onClick={() => begin("同类考点", related(id))}>练考点</button>}
    </div>)}
    <h3>选择题与薄弱考点 · {weak.length}</h3>
    <button disabled={!weak.length} className="sp-primary" onClick={() => begin("错题重练", weak)}>重练本组</button>
    {weak.map(q => <details key={q.id}><summary>{q.key}　{q.zh}</summary>
      <p>{q.example}</p><p>{q.tip}</p>
      <button onClick={() => begin("相似考点", similarQuestions(q))}>重练与辨析</button>
    </details>)}
    <h3>全部口述记录</h3>
    <div className="sp-row">{ids.filter(id => latest(p, id) || p.drafts[id] || status.errors.has(id)).map(id => {
      const entry = latest(p, id);
      const draft = p.drafts[id] && entry?.answer !== p.drafts[id];
      const label = status.errors.has(id) ? "重试" : draft ? "草稿" : entry?.score;
      return <button key={id} onClick={() => move("口述翻译", { current: id })}>{id} · {label}</button>;
    })}</div>
  </section>;
}

export default function Sprint({ articles, year }: { articles: Article[]; year?: number }) {
  const p = useProgress();
  const active = p.mock && !p.mock.submitted;
  useEffect(() => {
    if (year && !active && passages[year + "-41"]) move("口述翻译", { current: year + "-41" });
  }, [year]);
  useEffect(() => {
    if (!active || !p.mock) return;
    const timer = setTimeout(submitMock, Math.max(0, p.mock.end - Date.now()));
    return () => clearTimeout(timer);
  }, [active, p.mock?.end]);
  const page = active ? "口述翻译" : p.page;
  return <main className="sprint">
    <nav className="sp-row">{pages.map(name =>
      <button key={name} disabled={!!active && name !== page} aria-pressed={name === page}
        onClick={() => move(name, name === page ? {} : { study: { scope: "核心", query: "", offset: 0 } })}>{name}</button>)}</nav>
    {status.saveError && <p role="alert">浏览器存储空间不足，本次进度暂存于当前页面。</p>}
    {!!status.pending.size && <small role="status">后台评分中　{[...status.pending].join("、")}</small>}
    {page === "冲刺首页" && <Home />}
    {(page === "词汇" || page === "语法") && <Study key={page} />}
    {page === "选择题" && <Quiz />}
    {page === "口述翻译" && <Practice key={p.current + (active ? "mock" : "")} articles={articles} />}
    {(page === "错题复习" || page === "考前速记") && <Review quick={page === "考前速记"} />}
  </main>;
}
