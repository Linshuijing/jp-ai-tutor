import { useEffect, useState } from "react";
import { lessons, levels, questionsFor, sources, type Question } from "../../shared/jlpt.mjs";
import { latest, record, recordAttempt, reviewQueue, type Progress } from "./review.mjs";
import { Practice, dateLabel } from "./Practice";
import { Reader } from "./Reader";
import "./graded.css";
import { loadProgress, saveProgress } from "./progress";
import { labels, material, nextMode } from "./study.mjs";
import { Training, type Task } from "./Training";
import "./center.css";
import { account, studyStore } from "../account/store";

const bank = lessons.flatMap(questionsFor);

function initialLesson() {
  const id = new URLSearchParams(location.search).get("lesson");
  let last: string | null = null;
  try { last = studyStore.getItem("jp203.last-lesson"); } catch { /* 访客 */ }
  return lessons.find(l => l.id === (id || last)) ?? lessons[0];
}

export default function GradedReading({ modelConfigured, diagnose }: { modelConfigured: boolean | null; diagnose:()=>void }) {
  const [training,setTraining] = useState<Task[]>([]);
  const [startLesson] = useState(initialLesson);
  const [level, setLevel] = useState(startLesson.level);
  const [lessonId, setLessonId] = useState(startLesson.id);
  const [progress, setProgress] = useState(loadProgress);
  const [temporary, setTemporary] = useState(false);
  const [review, setReview] = useState(false);
  const [queue, setQueue] = useState<Question[]>([]);
  const [now, setNow] = useState(Date.now);
  const list = lessons.filter(l => l.level === level);
  const lesson = list.find(l => l.id === lessonId) ?? list[0];
  const questions = bank.filter(q => list.some(l => l.id === q.lessonId));
  const answered = questions.filter(q => latest(progress[q.id]));
  const marked = questions.filter(q => progress[q.id]?.marked);
  const weak = answered.filter(q => !latest(progress[q.id])?.correct);
  const due = reviewQueue(questions, progress, now);
  const sorted = [...answered].sort((a, b) => latest(progress[a.id])!.due - latest(progress[b.id])!.due);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!lesson) return;
    const url = new URL(location.href);
    url.searchParams.set("lesson", lesson.id);
    try { studyStore.setItem("jp203.last-lesson", lesson.id); } catch { setTemporary(true); }
    history.replaceState(null, "", url);
  }, [lesson]);

  function update(value: Progress) {
    setProgress(value);
    setNow(Date.now());
    try { saveProgress(progress, value); }
    catch { setTemporary(true); }
  }
  function read(id: string) {
    setLessonId(id);
    setQueue([]);
    setReview(false);
    window.scrollTo(0, 0);
  }
  function run(items: Question[]) {
    setQueue(items);
    window.scrollTo(0, 0);
  }
  function toggleReview(open: boolean) {
    setReview(open);
    run([]);
    setNow(Date.now());
  }

  if (training.length) return <>{temporary && <p role="alert">当前练习仅临时保存。</p>}
    <Training tasks={training} finish={()=>setTraining([])} diagnose={diagnose}
      save={({item,mode},answer,grade)=>{
        const next = recordAttempt(progress,item.id,answer,grade,Date.now(),mode);
        update(next);
        return latest(next[item.id])!;
      }}/>
  </>;
  return <main className="jr">
    {!queue.length && !review && <header className="jr-banner">
      <div>
        <span className="jr-caption">日本語を読む　/　{level}</span>
        <h1>分级精读</h1>
        <p>{account && account.target !== level ? "目标 " + account.target + " · 目前开放 N2 读本" :
          "已练 " + answered.length + " / " + questions.length + " 题　·　标记 " + marked.length + " 项"}</p>
      </div>
      <progress aria-label="读本练习进度" value={answered.length} max={questions.length} />
    </header>}
    {temporary && <p role="alert">浏览器无法写入记录，本次进度仅在当前页面有效。</p>}
    {!queue.length && <div className="jr-row jr-levels">
      <div className="jr-row" aria-label="日语等级">
        {levels.map(value => <button key={value} aria-pressed={value === level}
          disabled={!lessons.some(l => l.level === value)}
          title={lessons.some(l => l.level === value) ? value : "材料待补充"}
          onClick={() => { setLevel(value); setReview(false); }}>{value}</button>)}
      </div>
      <button aria-pressed={review} onClick={() => toggleReview(!review)}>
        {review ? "← 返回精读" : "复习与记录" + (due.length ? " · " + due.length + " 到期" : " →")}
      </button>
    </div>}
    {queue.length > 0 ? <article className="jr-paper">
      <Practice queue={queue} exit={() => run([])} read={read} review={() => toggleReview(true)}
        save={(q, choice, grade) => {
          const next = record(progress, q, choice, grade, Date.now());
          update(next);
          return latest(next[q.id])!;
        }} />
    </article> : review ? <section className="jr-paper">
      <div className="jr-caption">{level} · 学习记录</div>
      <h2>已练 {answered.length} / {questions.length} 题</h2>
      <progress value={answered.length} max={questions.length} />
      <div className="jr-row jr-actions">
        <button className="primary" disabled={!due.length} onClick={() => run(due)}>到期复习 · {due.length}</button>
        <button disabled={!weak.length} onClick={() => run(weak)}>错题重练 · {weak.length}</button>
        <button disabled={!marked.length} onClick={() => run(marked)}>标记练习 · {marked.length}</button>
      </div>
      <p>{due.length ? "先复习到期项目，最近答错和主动标记的知识点优先。" :
        sorted.length ? "暂无到期项目，下次复习 " + dateLabel(latest(progress[sorted[0].id])!.due) + "。" :
        "完成篇后练习后，这里会显示每题的作答历史和下次复习时间。"}</p>
      <div className="jr-stats">
        {["词汇", "语法", "阅读", "听力"].map(kind => {
          const rows = answered.filter(q => q.kind === kind);
          return <div key={kind}>{kind}<b>{rows.length ? rows.length - weak.filter(q => q.kind === kind).length + " / " + rows.length : "未练"}</b></div>;
        })}
      </div>
      <p className="jr-hint">各类统计按每题最近一次作答计算，显示答对数 / 已练题数。重复练习会更新 FSRS 安排。</p>
      {!!weak.length && <p>建议回看《{list.find(l => l.id === weak[0].lessonId)?.title}》中的「{weak[0].term}」，再重做错题。</p>}
      {[...marked.filter(q => !latest(progress[q.id])), ...sorted].map(q => {
        const entry = progress[q.id];
        const last = latest(entry);
        return <div className="jr-point" key={q.id}>
          <div className="jr-row">
            <b>{q.term}{entry.marked && " ★"}</b>
            <small>{last ? (last.correct ? "答对" : "答错") + " · " + (last.due <= now ? "已到期" : dateLabel(last.due)) : "尚未练习"}</small>
            <button onClick={() => read(q.lessonId)}>回看原文</button>
          </div>
          <small>{list.find(l => l.id === q.lessonId)?.title}</small>
          {last && <details><summary>作答历史 · {entry.attempts?.length} 次</summary>
            <p>{q.kind} · {q.term}</p>
            {entry.attempts?.map(a => <p key={a.at}>{dateLabel(a.at)} · {labels[a.mode ?? "choice"]} · {a.choice} · {a.correct ? "正确" : "错误"} · {["","忘记","困难","一般","轻松"][a.grade]}</p>)}
          </details>}
        </div>;
      })}
    </section> : <div className="jr-layout">
      <nav aria-label="分级篇目">
        <h3>{level} 读本 <small>{list.length} 篇</small></h3>
        <select aria-label="选择课文" value={lesson.id} onChange={e => read(e.target.value)}>
          {list.map((l, i) => <option value={l.id} key={l.id}>{i + 1} · {l.title}</option>)}
        </select>
        {list.map((l, i) => <button key={l.id} aria-current={lesson.id === l.id} onClick={() => read(l.id)}>
          <small>{String(i + 1).padStart(2, "0")}　{l.topic}　{answered.filter(q => q.lessonId === l.id).length}/{l.points.length + 2}</small>
          <span lang="ja">{l.title}</span>
        </button>)}
      </nav>
      <article className="jr-paper">
        <Reader key={lesson.id} lesson={lesson} progress={progress} modelConfigured={modelConfigured}
          train={id=>{
            const item = material.find(q=>q.id===id)!;
            setTraining([{item,mode:nextMode(item,latest(progress[id])?.mode),reason:"课文随练"}]);
            window.scrollTo(0,0);
          }}
          mark={id => update({ ...progress, [id]: { ...progress[id], marked: !progress[id]?.marked } })}
          practice={kind => run(questions.filter(q => q.lessonId === lesson.id && (!kind || q.kind === kind)))} />
      </article>
    </div>}
    <footer>原创分级练习 · v1 · 待人工校对。等级供选材参考，非官方真题。其他等级材料待补充。
      <div>{sources.map(([name, url]) => <a key={url} href={url} target="_blank" rel="noreferrer">{name} ↗</a>)}</div>
    </footer>
  </main>;
}
