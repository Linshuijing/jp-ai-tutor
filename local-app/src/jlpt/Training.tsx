import { useState } from "react";
import { shuffle } from "../../shared/jlpt.mjs";
import { Listening, dateLabel } from "./Practice";
import type { Attempt, Mode } from "./review.mjs";
import { labels, match, nextMode, selfModes, type Item } from "./study.mjs";

export type Task = { item: Item; mode: Mode; reason: string; retry?: boolean };
type Props = {
  tasks: Task[];
  finish: () => void;
  diagnose: () => void;
  save: (task: Task, answer:string, grade:number) => Attempt;
};

function Scramble({ item, value, setValue, locked }: {
  item:Item; value:string; setValue:(s:string)=>void; locked:boolean;
}) {
  const [blocks] = useState(() => {
    const parts = shuffle(item.chunks);
    if (parts.join("") === item.quote) parts.push(parts.shift()!);
    return parts;
  });
  const [order, setOrder] = useState<number[]>([]);
  function arrange(ids:number[]) { setOrder(ids); setValue(ids.map(i=>blocks[i]).join("")); }
  return <div className="st-scramble">
    <div className="st-built" lang="ja">{value || "按原文顺序点击下方语块"}</div>
    <div className="jr-row">{blocks.map((block,i)=><button lang="ja" key={i} disabled={locked || order.includes(i)}
      onClick={()=>arrange([...order,i])}>{block}</button>)}</div>
    {!locked && <div className="jr-row"><button disabled={!order.length} onClick={()=>arrange(order.slice(0,-1))}>撤回</button>
      <button disabled={!order.length} onClick={()=>arrange([])}>重排</button></div>}
  </div>;
}

function Prompt({ task }: { task: Task }) {
  const {item:q, mode} = task;
  if (mode === "answer") return <>
    {q.kind === "听力" ? <Listening text={q.context} transcript={false} /> : <div className="jr-quote" lang="ja">{q.context}</div>}
    <h3 lang="ja">{q.stem}</h3><small>用中文或日语概括要点，稍后对照原文自评。</small>
  </>;
  if (mode === "dictation") return <><h3>听读音，写出这个词</h3><Listening text={q.reading} transcript={false} /></>;
  if (mode === "order") return <><h3>还原课文中的日语原句</h3><p>{q.translation}</p></>;
  if (mode === "translation") return <><h3>把这句话译成{q.reverse?"日语":"中文"}</h3><p className="jr-quote" lang={q.reverse?"zh":"ja"}>{q.quote}</p></>;
  if (mode === "cloze") return <><h3>补全原句中的空缺</h3>
    <p className="jr-quote" lang="ja">{q.gap || q.quote.replaceAll(q.term,"（　　　）")}</p><p>{q.answer}</p></>;
  const cue = mode === "recall" ? q.answer : q.gap ? q.quote : q.term;
  return <div className="st-cue">
    <small>{mode === "recall" ? "写出课文中的日语词汇" : mode === "kana" ? "写出这个词的假名读音" : "先在心里回忆含义和用法，再翻面核对"}</small>
      <h2 lang={mode === "recall" ? "zh" : "ja"}>{cue}</h2>
  </div>;
}

function Solution({ task }: { task: Task }) {
  const {item:q,mode} = task;
  return <div className="st-solution">
    {mode === "translation" ? <p>参考译文　{q.translation}</p> :
      mode === "answer" ? <><p>{q.answer}</p>{q.kind === "听力" && <p lang="ja">{q.context}</p>}</> :
      <p><b lang="ja">{q.term}</b>　{q.reading}　{q.answer}</p>}
    {q.quote && mode !== "translation" && <p lang="ja">{q.quote}</p>}
    {q.reason && q.kind !== "词汇" && <small>{q.reason}</small>}
  </div>;
}

export function Training({tasks, finish, diagnose, save}:Props) {
  const [queue,setQueue] = useState(tasks);
  const [index,setIndex] = useState(0);
  const [results,setResults] = useState<Attempt[]>([]);
  const [answer,setAnswer] = useState("");
  const [shown,setShown] = useState(false);
  const [confidence,setConfidence] = useState(3);
  const [alternate,setAlternate] = useState<Mode>();
  const [hint,setHint] = useState(false);
  const step = queue[index];
  if (!step) {
    const missed = queue.filter((_,i)=>!results[i].correct && !queue.slice(i+1).some(t=>t.item.id===queue[i].item.id));
    const retries = queue.filter(t=>t.retry);
    return <section className="jr jr-paper st-train">
      <span className="jr-caption">本轮完成 · {tasks.length} 个知识点</span>
      <h2>首次通过 {results.slice(0,tasks.length).filter(a=>a.correct).length} / {tasks.length}</h2>
      {retries.length > 0 && <p>追加练习 {retries.length} 次，其中 {results.slice(tasks.length).filter(a=>a.correct).length} 次通过。</p>}
      <p>{missed.length ? "下次重点回顾 " + missed.map(t=>t.item.term).join("、") : "本轮知识点都已通过，后续复习已安排。"}</p>
      <div className="jr-row"><button className="primary" onClick={finish}>结束训练</button>
        <button onClick={diagnose}>查看学情诊断</button></div>
    </section>;
  }
  const q = step.item;
  const mode = alternate || step.mode;
  const task = {...step,mode};
  const result = results[index];
  const self = selfModes.includes(mode);
  const canSubmit = mode === "flash" || (mode === "order" ? answer.length===q.quote.length : !!answer.trim());
  function submit(grade:number) {
    if (result) return;
    const finalGrade = hint && grade > 2 ? 2 : grade;
    const entry = save(task, answer.trim() || (mode === "flash" ? "翻卡自评" : "未作答"), finalGrade);
    setResults([...results,entry]);
    if (!entry.correct && !step.retry) {
      const next = nextMode(q,mode);
      setQueue([...queue, { item:q, mode:next, reason:next===mode ? "再次回忆" : "换一种方式再练", retry:true }]);
    }
    setShown(true);
  }
  function reset() {
    setConfidence(3); setShown(false); setHint(false); setAnswer("");
  }
  function next() {
    reset(); setIndex(index+1); setAlternate(undefined);
    window.scrollTo(0,0);
  }
  return <section className="jr jr-paper st-train">
    <div className="jr-row"><span className="jr-caption">针对训练　{index+1} / {queue.length}</span>
      <button onClick={finish}>结束训练</button></div>
    <progress max={queue.length} value={results.length}/>
    <div className="jr-row st-reason"><b>{labels[mode]}</b> · {step.reason} · {q.source}
      {q.modes.length > 1 && !shown && <select aria-label="切换训练形式" value={mode}
        onChange={e=>{reset();setAlternate(e.target.value as Mode);}}>
        {q.modes.map(m=><option key={m} value={m}>{labels[m]}</option>)}
      </select>}
    </div>
    <div key={index+mode}>
      <Prompt task={task}/>
      {mode === "order" ? <Scramble item={q} locked={shown} value={answer} setValue={setAnswer}/> :
        mode !== "flash" && <textarea aria-label="我的答案" rows={self ? 3 : 2} disabled={shown} value={answer}
          onChange={e=>setAnswer(e.target.value)} maxLength={1000} spellCheck={false}
          placeholder={self ? "写下你的理解…" : mode==="kana" ? "输入平假名或片假名" : "输入日语，词汇也接受假名"} />}
    </div>
    {!shown && <>
      {!self && <div className="jr-row st-confidence">把握
        {["困难","一般","轻松"].map((label,i)=><button key={label} disabled={hint && i>0}
          aria-pressed={(hint ? 2 : confidence)===i+2} onClick={()=>setConfidence(i+2)}>{label}</button>)}
      </div>}
      <div className="jr-row">
        <button className="primary" disabled={!canSubmit}
          onClick={()=>self ? setShown(true) : submit(match(q, mode, answer) ? confidence : 1)}>
          {mode==="flash" ? "翻面核对" : self ? "查看参考答案" : "提交答案"}
        </button>
        {["recall","cloze","kana","dictation"].includes(mode) && !hint && (q.reading || q.term).length>1 && <button onClick={()=>setHint(true)}>给我提示</button>}
        <button onClick={()=>submit(1)}>没想起来</button>
      </div>
      {hint && <p>首字提示「{(q.reading || q.term)[0]}」 · 使用提示后答对按“困难”记录。</p>}
      <p className="jr-hint">{self ? "翻面后选择自评等级才会记录结果。" : "按课文答案核对，其他合理表达可通过翻卡或翻译自评。"}</p>
    </>}
    {shown && <div role="status" className="jr-selection">
      <b>{result ? (result.correct ? "本次通过" : "需要再练") : "核对后给这次回忆打分"}</b>
      <Solution task={task}/>
      {result ? <>
        {!result.correct && !step.retry && <p>已加入本轮末尾 · {labels[nextMode(q,mode)]}</p>}
        <p>下次复习　{dateLabel(result.due)}</p>
        <button className="primary" onClick={next}>{index===queue.length-1 ? "本轮小结" : "下一题"}</button>
      </> : <div className="jr-row">{["忘记","困难","一般","轻松"].map((v,i)=>
        <button key={v} onClick={()=>submit(i+1)}>{v}</button>)}</div>}
    </div>}
  </section>;
}
