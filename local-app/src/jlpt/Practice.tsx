import { useEffect, useState } from "react";
import { lessons, shuffle, type Question } from "../../shared/jlpt.mjs";
import type { Attempt } from "./review.mjs";

export function dateLabel(at: number) {
  return new Date(at).toLocaleString("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function Listening({ text, transcript = true }: { text: string; transcript?: boolean }) {
  const [warning, setWarning] = useState("");
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  function play(rate: number) {
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find(v => /^ja(-|_|$)/i.test(v.lang));
    if (!synth || !window.SpeechSynthesisUtterance || (!voice && synth.getVoices().length)) {
      setWarning("未找到日语语音，请展开原文练习，或换用支持日语朗读的浏览器。");
      return;
    }
    synth.cancel();
    setWarning("");
    const line = new SpeechSynthesisUtterance(text);
    line.lang = "ja-JP";
    if (voice) line.voice = voice;
    line.rate = rate;
    line.onerror = e => {
      if (!["canceled", "interrupted"].includes(e.error)) setWarning("朗读失败，请展开原文练习。");
    };
    synth.speak(line);
  }
  return <section className="jr-selection">
    <div className="jr-row">
      <button onClick={() => play(1)}>▶ 日语朗读</button>
      <button onClick={() => play(0.75)}>慢速播放</button>
      <button onClick={() => window.speechSynthesis?.cancel()}>停止</button>
    </div>
    {warning && <p role="status">{transcript ? warning : "日语语音不可用，请切换到其他题型。"}</p>}
    {transcript && <details><summary>查看听力原文</summary><p lang="ja">{text}</p></details>}
  </section>;
}

interface Props {
  queue: Question[];
  save: (q: Question, choice: string, grade: number) => Attempt;
  exit: () => void;
  read: (lessonId: string) => void;
  review: () => void;
}

export function Practice({ queue, save, exit, read, review }: Props) {
  const [results, setResults] = useState<Attempt[]>([]);
  const [index, setIndex] = useState(0);
  const [options, setOptions] = useState(() => shuffle(queue[0].options));
  const [choice, setChoice] = useState("");
  const [grade, setGrade] = useState(3);
  const q = queue[index];
  const result = results[index];
  if (!q) return <>
    <div className="jr-caption">本轮完成</div>
    <h2>答对 {results.filter(r => r.correct).length} / {results.length} 题</h2>
    <p>本轮最早复习时间为 {dateLabel(Math.min(...results.map(r => r.due)))}。</p>
    {queue.map((item, i) => !results[i].correct && <div className="jr-point" key={item.id}>
      <b>{item.term}</b> · {item.answer}<br /><small>{item.reason}</small>
      <div><button onClick={() => read(item.lessonId)}>回看《{lessons.find(l => l.id === item.lessonId)?.title}》</button></div>
    </div>)}
    <div className="jr-row jr-actions">
      <button className="primary" onClick={review}>查看复习安排</button>
      <button onClick={exit}>返回</button>
    </div>
  </>;

  const lesson = lessons.find(l => l.id === q.lessonId)!;
  function next() {
    if (queue[index + 1]) setOptions(shuffle(queue[index + 1].options));
    setChoice("");
    setGrade(3);
    setIndex(index + 1);
  }
  return <>
    <div className="jr-row">
      <span className="jr-caption">{lesson.level} · {q.kind}　{index + 1} / {queue.length}</span>
      <button onClick={exit}>结束练习</button>
    </div>
    <progress value={results.length} max={queue.length} />
    {q.kind === "听力" && <Listening key={q.id} text={lesson.audio} />}
    {q.kind === "阅读" && <div className="jr-quote" lang="ja">{lesson.text}</div>}
    {q.quote && <p className="jr-quote" lang="ja">{q.quote}</p>}
    <h3>{q.stem}</h3>
    {options.map((option, i) => <button key={option} className="jr-option"
      data-state={result ? option === q.answer ? "good" : option === choice ? "bad" : "" : ""}
      aria-pressed={choice === option} disabled={!!result} onClick={() => setChoice(option)}>
      <strong>{"ABCD"[i]}</strong> {option}
    </button>)}
    {result ? <div className="jr-selection" role="status">
      <b>{result.correct ? "回答正确" : "回答有误，正确答案是“" + q.answer + "”"}</b>
      <p>{q.reason}</p>
      <p>FSRS · {["", "忘记", "困难", "一般", "轻松"][result.grade]} · 下次复习 {dateLabel(result.due)}</p>
      <button className="primary" onClick={next}>{index + 1 === queue.length ? "本轮小结" : "下一题"}</button>
    </div> : <>
      <div className="jr-row jr-actions">自评
        {["困难", "一般", "轻松"].map((label, i) => <button key={label} aria-pressed={grade === i + 2}
          onClick={() => setGrade(i + 2)}>{label}</button>)}
      </div>
      <p className="jr-hint">答对按自评安排复习，答错自动记为“忘记”。</p>
      <button className="primary" disabled={!choice}
        onClick={() => setResults([...results, save(q, choice, grade)])}>提交答案</button>
    </>}
  </>;
}
