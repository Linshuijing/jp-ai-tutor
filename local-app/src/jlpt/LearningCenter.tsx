import { useEffect, useState } from "react";
import { lessons } from "../../shared/jlpt.mjs";
import {defaultTarget} from "../account/Settings";
import { account, studyStore } from "../account/store";
import { listNotes } from "../lib/notebook";
import { loadQuizRecords } from "../lib/quizStore";
import { loadNoteQuiz } from "../lib/noteQuiz";
import { loadQbank, type QuizItem } from "../lib/qbank";
import { analyze, type ExamItem, type ExamRecords } from "../lib/exam";
import { Training, type Task } from "./Training";
import { dateLabel } from "./Practice";
import { latest, recordAttempt, type Mode } from "./review.mjs";
import { loadProgress, saveProgress } from "./progress";
import { labels, material, nextMode, noteCards, rank, selfModes, timeline, convertQuiz, type Ranked, type Item } from "./study.mjs";
import "./graded.css";
import "./center.css";

const key = "jp203.plan.v1";
const modes = (Object.keys(labels) as Mode[]).filter(m=>m!=="choice");
function loadPlan() {
  try {
    const plan = JSON.parse(studyStore.getItem(key) || "{}");
    if ([5,10,15,20].includes(plan.goal)) return plan.goal as number;
  } catch { /* 临时目标 */ }
  return 5;
}
function lastLesson() {
  try { return lessons.find(l=>l.id===studyStore.getItem("jp203.last-lesson")) || lessons[0]; }
  catch { return lessons[0]; }
}
function buildTask(row:Ranked, mode?:Mode):Task {
  const {item,state} = row;
  return {item, mode:mode || nextMode(item,state.last?.mode),
    reason:state.due ? "到期复习" : state.reason};
}

type Props = {
  postgraduate:boolean;
  diagnostic:boolean;
  go:(view:"exam"|"map"|"n2"|"jlpt"|"notes"|"quiz"|"analysis"|"home"|"insights"|"read", lesson?:string)=>void;
  examItems:ExamItem[];
  examRecords:ExamRecords;
};
export default function LearningCenter({postgraduate,diagnostic,go,examItems,examRecords}:Props) {
  const [now,setNow] = useState(Date.now);
  const [goal,setGoal] = useState(loadPlan);
  const [progress,setProgress] = useState(loadProgress);
  const [notes,setNotes] = useState<Item[]>([]);
  const [bank,setBank] = useState<QuizItem[]>([]);
  const [generated] = useState(()=>postgraduate?loadNoteQuiz().questions:[]);
  const [quiz] = useState(()=>postgraduate?loadQuizRecords():{} as ReturnType<typeof loadQuizRecords>);
  const [tasks,setTasks] = useState<Task[]>([]);
  const [source,setSource] = useState("all");
  const [mode,setMode] = useState<Mode|"mix">("mix");
  const [range,setRange] = useState(7);
  const [day,setDay] = useState("");
  const [search,setSearch] = useState("");
  const [scope,setScope] = useState("weak");
  const [limit,setLimit] = useState(6);
  const [temporary,setTemporary] = useState(false);
  const [lesson] = useState(lastLesson);
  useEffect(()=>{
    const timer = setInterval(()=>setNow(Date.now()),15000);
    let active=true;
    if (postgraduate && (Object.values(quiz).some(q=>q.w) || Object.keys(progress).some(k=>k.startsWith("quiz/")))) {
      void loadQbank().then(b=>{if(active && b) setBank(b.items);});
    }
    if(!postgraduate) void listNotes().then(n=>{if(active) setNotes(noteCards(n.filter(note=>!note.source?.articleId)));}).catch(()=>setNotes([]));
    return ()=>{active=false;clearInterval(timer);};
  },[]);
  function run(rows:Ranked[], custom?:Mode, count=5) {
    if (!rows.length) return;
    setTasks(rows.slice(0,count).map(r=>buildTask(r,custom)));
    window.scrollTo(0,0);
  }
  function exit() { setTasks([]); setNow(Date.now()); window.scrollTo(0,0); }
  const warning = temporary && <p role="alert">当前浏览器无法保存更改，本页的临时进度可能丢失。</p>;
  if (tasks.length) return <>{warning}<Training tasks={tasks} finish={exit}
    diagnose={()=>{exit();go(postgraduate?"analysis":"insights");}}
    save={({item,mode},answer,grade)=>{
      const next = recordAttempt(progress,item.id,answer,grade,Date.now(),mode);
      setProgress(next);
      try { saveProgress(progress,next); } catch { setTemporary(true); }
      return latest(next[item.id])!;
    }}/></>;

  const converted = convertQuiz(bank, generated, quiz, progress);
  const all = postgraduate ? converted : [...material,...notes];
  const rows = rank(all,progress,now,lesson.id);
  const due = rows.filter(r=>r.state.due);
  const weak = rows.filter(r=>r.state.weak);
  const marked = rows.filter(r=>r.state.marked);
  const done = rows.filter(r=>r.state.last);
  const focus = scope==="weak" ? weak : scope==="done" ? done : scope==="due" ? due :
    scope==="stable" ? done.filter(r=>r.state.stable) : scope==="marked" ? marked : rows;
  const visible = focus.filter(({item})=>[item.term,item.source,item.reading,item.quote,item.answer]
    .some(field=>field.includes(search.trim())));
  const next = done.filter(r=>!r.state.due).sort((a,b)=>a.state.last!.due-b.state.last!.due)[0];
  const {calendar,events,streak,today} = timeline(Object.fromEntries(all.map(item=>[item.id,progress[item.id]]).filter(([,entry])=>entry)),now,28);
  const activeDay = calendar.find(d=>d.key===day) || today;
  const left = Math.max(0,goal-today.total);
  const session = Math.min(5,left || 5);
  const exam = analyze(examItems,examRecords);
  const wrongQuiz = Object.values(quiz).filter(r=>r.w===1).length;
  const filtered = source==="due" ? due : source==="weak" ? weak : source==="marked" ? marked :
    source==="notes" ? rows.filter(r=>r.item.kind==="笔记") :
    source==="all" ? rows : rows.filter(r=>r.item.lessonId===source);
  const eligible = filtered.filter(r=>mode==="mix" || r.item.modes.includes(mode));
  const trend = calendar.slice(-range);
  const recent = events.filter(a=>a.key>=trend[0].key);
  const objective = recent.filter(e=>!selfModes.includes(e.mode));
  const max = Math.max(1,...trend.map(d=>d.total));
  const format = (n:number,base:number) => base ? Math.round(100*n/base)+"%" : "—";
  const top = due[0] || weak[0] || marked.find(r=>!r.state.last);
  const message = top ? (top.state.due ? "到期复习" : top.state.reason) + " · " + top.item.term +
    "，建议练习" + labels[nextMode(top.item,top.state.last?.mode)] + "。" :
    done.length ? "暂无待补强项目。可练习新词或回看已标记的内容。" : "先完成一轮短练，系统会根据作答推荐下次训练。";
  const daily = [...rows];
  // 首次混合练习穿插语法和词汇，保留到期、错题和标记项的顺序。
  const firstNew = daily.findIndex(r=>r.bucket===3);
  if (firstNew >= 0) {
    const g = daily.findIndex(r=>r.bucket===3 && r.item.kind==="语法");
    if (g>firstNew+1) daily.splice(firstNew+1,0,...daily.splice(g,1));
  }
  if(postgraduate)return <main className="st-center track203">
    {warning}
    <header className="st-banner">
      <div className="st-date">全国硕士研究生招生考试</div>
      <h1>考研日语 203</h1><p>2009—2026 年真题 · 阅读、完型与日译汉</p>
      <div className="st-actions">
        <button className="st-primary" onClick={()=>go("read")}>进入真题精读</button>
        <button onClick={()=>go("exam")}>整卷批改</button>
      </div>
    </header>
    <div className="st-grid">
    <section className="st-panel">
    <div className="st-heading"><h2>整卷记录</h2><button onClick={()=>go("analysis")}>考情分析 ↗</button></div>
    <p>{exam.scored.length ? "已判 " + exam.scored.length + " 题 · 正确率 " + format(exam.correct,exam.scored.length) : "暂无整卷判分记录"}</p>
    <div className="st-links">
      <button onClick={()=>go("analysis")}>整卷待巩固 <b>{exam.pending.length} →</b></button>
      <button onClick={()=>go("quiz")}>专项错题 <b>{wrongQuiz} →</b></button>
    </div>
    {exam.groups[0]?.remaining.length>0 && <p>建议先练「{exam.groups[0].skill}」，还有 {exam.groups[0].remaining.length} 题待巩固。</p>}
    {converted.length>0 && <button onClick={()=>run(rows.filter(r=>r.item.id.startsWith("quiz/")))}>去掉选项再练 · {converted.length} 项 →</button>}
    </section>
    <section className="st-panel">
      <h2>考点训练</h2>
      <p>按考点查找历年例句，或从题库开始一轮练习。</p>
      <div className="st-links"><button onClick={()=>go("map")}>考点地图 ↗</button>
      <button onClick={()=>go("quiz")}>专项刷题 ↗</button></div>
    </section>
    </div>
  </main>;

  const builder = <section className="st-panel">
    <div className="st-heading"><h2>自选训练</h2><small>每轮最多 5 项</small></div>
    <label>练习范围<select value={source} onChange={e=>{setSource(e.target.value);setMode("mix");}}>
      <option value="all">全部训练材料</option><option value="weak">薄弱项 · {weak.length}</option>
      <option value="due">已到期 · {due.length}</option><option value="marked">我的标记 · {marked.length}</option>
      <option value="notes">个人笔记 · {notes.length}</option>
      {lessons.map(l=><option key={l.id} value={l.id}>{l.title}</option>)}
    </select></label>
    <div className="st-pills">
      <button aria-pressed={mode==="mix"} onClick={()=>setMode("mix")}>智能混合</button>
      {modes.map(m=><button key={m} aria-pressed={mode===m}
        disabled={!filtered.some(r=>r.item.modes.includes(m))} onClick={()=>setMode(m)}>{labels[m]}</button>)}
    </div>
    <p>{!eligible.length ? "这里还没有可练习的内容。" : source==="notes" ? "看笔记标题，回忆正文后翻面自评。" :
      mode==="mix" ? "优先复习到期项，再练薄弱点和新内容。" :
      selfModes.includes(mode) ? "对照参考内容自评，记录回忆难度。" : "自动核对答案，出错后换一种形式再练。"}</p>
    <button className="st-primary" disabled={!eligible.length}
      onClick={()=>run(mode==="mix" && source==="all" ? daily : eligible,mode==="mix"?undefined:mode)}>
      开始自选训练 · {Math.min(5,eligible.length)} 项</button>
    {source==="notes" && <button onClick={()=>go("notes")}>整理笔记 ↗</button>}
  </section>;

  return <main className="st-center">
    {warning}
    {!diagnostic ? <>
      <header className="st-banner">
        <div className="st-date">{new Date(now).toLocaleDateString("zh-CN",{month:"long",day:"numeric",weekday:"long"})}　/　{defaultTarget()!=="203" ? "JLPT "+defaultTarget() : "JLPT"}</div>
        <h1>{account ? account.nickname+"，" : ""}{left ? "今天，读一篇日语。" : "今日目标已完成"}</h1>
        <p>{due.length ? "有 "+due.length+" 项到期，今天先从复习开始。" : message}</p>
        <div className="st-actions"><button className="st-primary" onClick={()=>run(daily,undefined,session)}>
          {left ? "开始今日训练" : "再练一轮"} · {session} 项　→</button>
          <button onClick={()=>go("n2")}>打开 N2 精读</button><button onClick={()=>go("insights")}>学情诊断</button></div>
      </header>
      <div className="st-grid">
        <div className="st-column">
          <section className="st-panel">
            <div className="st-heading"><h2>今日计划</h2>
              <label>每日目标<select aria-label="每日目标" value={goal} onChange={e=>{
                const number=Number(e.target.value);setGoal(number);
                try { studyStore.setItem(key,JSON.stringify({goal:number})); }catch{setTemporary(true);}
              }}>{[5,10,15,20].map(n=><option key={n} value={n}>{n} 次</option>)}</select></label>
            </div>
            <div className="st-progress"><b>{today.total}</b> / {goal} 次　<small>连续练习 {streak} 天</small></div>
            <progress max={goal} value={today.total}/>
            <div className="st-list">
              <button disabled={!due.length} onClick={()=>run(due)}><strong>到期复习</strong><small>{due.length ? due.length+" 项 · 每轮最多 5 项" : next ? "下次 "+dateLabel(next.state.last!.due) : "暂无到期项"}</small></button>
              <button disabled={!weak.length} onClick={()=>run(weak)}><strong>薄弱项重练</strong><small>{weak.length ? weak.length+" 项待巩固" : "暂无薄弱项"}</small></button>
              <button onClick={()=>go("jlpt",lesson.id)}><strong>继续精读</strong><small>N2 · {lesson.title} ↗</small></button>
              <button onClick={()=>notes.length ? run(rows.filter(r=>r.item.kind==="笔记")) : go("notes")}><strong>笔记回忆</strong><small>{notes.length ? notes.length+" 张记忆卡" : "添加带正文的笔记 ↗"}</small></button>
            </div>
          </section>
          {builder}
        </div>
        <div className="st-column">
          <section className="st-panel">
            <div className="st-heading"><h2>学习日历</h2><small>近 28 天</small></div>
            <div className="st-calendar">{calendar.map(d=><button key={d.key} onClick={()=>setDay(d.key)}
              aria-label={d.key+" 练习 "+d.total+" 次"} aria-pressed={d.key===activeDay.key}
              data-count={d.total>=5?2:d.total?1:0}>{Number(d.key.slice(-2))}</button>)}</div>
            <p>{activeDay.key.slice(5)}　{activeDay.total ? "练习 "+activeDay.total+" 次 · 通过 "+activeDay.correct+" 次" : "当天暂无作答"}</p>
            <small>统计分级题与针对训练，含自评和重练。颜色越深，作答越多。</small>
          </section>
        </div>
      </div>
    </> : <>
      <div className="st-heading st-title"><h1>学情诊断</h1>
        <div className="st-pills">{[7,28].map(n=><button aria-pressed={n===range} key={n} onClick={()=>{setRange(n);setDay("");}}>近 {n} 天</button>)}</div>
      </div>
      <section className="st-panel">
        <div className="st-heading"><h2>练习趋势</h2><small>分级练习与针对训练</small></div>
        <div className="st-numbers">
          <div>作答次数<b>{recent.length}</b></div><div>活跃天数<b>{trend.filter(d=>d.total).length}</b></div>
          <div>自动判分正确率<b>{format(objective.filter(a=>a.correct).length,objective.length)}</b></div>
          <div>自评次数<b>{recent.length-objective.length}</b></div>
        </div>
        <div className="st-bars">{trend.map((d,i)=><button key={d.key} aria-pressed={activeDay.key===d.key} onClick={()=>setDay(d.key)}
          title={d.key+" · "+d.total+" 次"} aria-label={d.key+" 作答 "+d.total+" 次"}>
          <i style={{height:Math.max(3,88*d.total/max)}}/><span>{range===7 || i%7===0 || i===range-1 ? d.key.slice(5) : ""}</span></button>)}</div>
        <small>{activeDay.key} · 练习 {activeDay.total} 次 · 通过 {activeDay.correct} 次（含自评）</small>
      </section>
      <div className="st-grid">
        <div className="st-column">
          <section className="st-panel">
            <div className="st-heading"><h2>当前薄弱点</h2>
              <button className="st-primary" onClick={()=>run(weak.length?weak:daily)}>{weak.length?"针对训练":"开始短练"}</button></div>
            <p>{message}</p>
            <small>已练 {done.length} 项 · 待补强 {weak.length} 项 · 连续三次顺利 {done.filter(r=>r.state.stable).length} 项</small>
            <div className="st-search">
              <select aria-label="知识点范围" value={scope} onChange={e=>{setScope(e.target.value);setLimit(6);}}>
                <option value="weak">待补强</option><option value="all">全部知识点</option>
                <option value="done">已练习</option><option value="due">已到期</option>
                <option value="marked">已标记</option><option value="stable">连续顺利</option>
              </select>
              <input type="search" aria-label="搜索知识点" placeholder="搜索日语、假名或中文释义" value={search}
                onChange={e=>{setSearch(e.target.value);setLimit(6);}}/>
            </div>
            {!visible.length && <p>{search ? "当前范围未找到匹配项。" : "这个分组暂无记录。"}</p>}
            <div className="st-list">{visible.slice(0,limit).map(({item:q,state})=><div className="st-weak" key={q.id}>
              <div className="st-heading"><b>{q.term}</b><button onClick={()=>run(rows.filter(r=>r.item.id===q.id))}>单独练习 →</button></div>
              <small>{q.source} · {state.reason}{state.last ? " · 最近三次内未通过 "+state.misses+" 次" : ""}</small>
              <details><summary>{state.last || q.wrongAt ? "查看作答依据" : "查看来源"}</summary>
                {state.last && <p>下次复习 {dateLabel(state.last.due)} · 共练习 {progress[q.id].attempts?.length} 次</p>}
                {q.stem && <p>{q.stem}</p>}
                {!!q.wrongAt && <p>{dateLabel(q.wrongAt)} · 选择题答错 · {q.gap || q.quote}</p>}
                {progress[q.id]?.attempts?.slice().reverse().map((a,i)=><p key={i}>{dateLabel(a.at)} · {labels[a.mode || "choice"]} · {a.choice} · {["","忘记","困难","一般","轻松"][a.grade]}</p>)}
                <button onClick={()=>go(q.lessonId?"jlpt":"notes",q.lessonId)}>回看来源 ↗</button>
              </details>
            </div>)}</div>
            {visible.length > limit && <button onClick={()=>setLimit(limit+10)}>查看更多 · 还剩 {visible.length-limit} 项</button>}
            <details><summary>如何判断薄弱点？</summary>
              <p>使用每项最近三次记录。上次答错、自评困难或最近三次里至少错两次，会进入待补强。连续三次评分为一般或轻松才计入顺利。到期和主动标记单独排序。此处展示当前状态，不随趋势时间范围改变。</p>
            </details>
          </section>
          {builder}
        </div>
        <div className="st-column">
          <section className="st-panel">
            <h2>按形式看表现</h2><p>近 {range} 天 · 通过次数 / 作答次数</p>
            {(["choice",...modes] as Mode[]).map(m=>{
              const data=recent.filter(e=>e.mode===m);
              const correct=data.filter(e=>e.correct).length;
              return <div className="st-mode" key={m}><span>{labels[m]} {selfModes.includes(m) && <small>自评</small>}</span>
                <progress max={data.length||1} value={correct}/><small>{data.length?correct+"/"+data.length:"未练"}</small></div>;
            })}
            <small>自评为困难、一般、轻松均记为通过。自动判分正确率只统计客观题。</small>
          </section>
        </div>
      </div>
    </>}
  </main>;
}
