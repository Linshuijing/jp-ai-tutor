import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { diffChars } from "diff";
import type { Article } from "../types";
import { begin, dialogOpen, grade, ids, latest, move, passages, record, related, similarPassages, status, submitMock, update, useProgress, writeDraft, years, type Grade } from "./data";
import Dictation from "./Dictation";
import { Marks } from "./Study";

const roles: Record<string, string> = { main: "主干", modifier: "修饰", link: "衔接", grammar: "语法" };

function Feedback({ entry }: { entry: Grade }) {
  const [compare, setCompare] = useState(false);
  const spans = [...entry.wrong, ...entry.correct].map(text => ({
    text, start: entry.answer.indexOf(text), wrong: entry.wrong.includes(text),
  })).sort((a, b) => a.start - b.start);
  let end = 0;
  return <div className="sp-feedback">
    <h3>AI 估分　{entry.score.toFixed(1)} / 3.0</h3>
    <div className="sp-row">{["语义", "语法", "完整", "表达"].map((label, i) =>
      <small key={label}>{label} {entry.points[i]} / {[1, 0.8, 0.7, 0.5][i]}</small>)}</div>
    <p>{spans.map(({ text, start, wrong }) => {
      if (start < end) return null;
      const before = entry.answer.slice(end, start);
      end = start + text.length;
      return <span key={start}>{before}<mark className={wrong ? "sp-bad" : "sp-good"}>{text}</mark></span>;
    })}{entry.answer.slice(end)}</p>
    <b>{entry.tags.join(" · ")}</b> {entry.feedback}
    {entry.answer !== entry.revision && <>
      <div className="sp-row">
        <b>建议改译</b>
        <button aria-pressed={compare} onClick={() => setCompare(!compare)}>{compare ? "收起对比" : "对比修改"}</button>
      </div>
      {compare ? <Revision entry={entry} /> : entry.revision}
    </>}
    {entry.detail && <p className="sp-pre">{entry.detail}</p>}
  </div>;
}

function Revision({ entry }: { entry: Grade }) {
  const changes = useMemo(() => diffChars(entry.answer, entry.revision, { timeout: 100 }), [entry]);
  if (!changes) return <p>{entry.revision}</p>;
  return <p>{changes.map(({ added, removed, value }, index) => {
    if (added) return <ins key={index}>{value}</ins>;
    if (removed) return <del key={index}>{value}</del>;
    return value;
  })}</p>;
}

export default function Practice({ articles }: { articles: Article[] }) {
  const p = useProgress();
  const { current: id, mock } = p;
  const active = mock && !mock.submitted;
  const year = id.slice(0, 4);
  const group = ids.filter(k => k.startsWith(year));
  const order = active ? group : ids;
  const pos = order.indexOf(id);
  const item = passages[id];
  const article = articles.find(a => a.section === "translation" && String(a.year) === year);
  const [show, setShow] = useState<boolean>();
  const [split, setSplit] = useState(false);
  const [hints, setHints] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [start, setStart] = useState(Date.now);
  const answer = (active ? mock.answers : p.drafts)[id] || "";
  const scores = p.history[id] || [];
  const entry = latest(p, id);
  const currentGrade = !active && entry && entry.answer === answer ? entry : undefined;
  const visible = show ?? !!currentGrade;
  const busy = status.pending.has(id);
  const more = related(id);
  const similar = useMemo(() => similarPassages(id), [id]);
  const nextWeak = [...ids.slice(pos + 1), ...ids.slice(0, pos)].find(k =>
    (latest(p, k)?.score ?? 3) < 2 || ["不会", "不熟"].includes(p.marks[k]));
  const seconds = Math.max(0, Math.floor((active ? mock.end - now : now - start) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  function jump(next: string) {
    if (next) move("口述翻译", { current: next });
  }
  function reveal() {
    if (!visible) update({ seen: { ...p.seen, [id]: true }, today: record(id) });
    setShow(!visible);
  }
  function submit(advance = false) {
    setShow(undefined);
    void grade(id, answer, p.detailed);
    if (advance) jump(order[pos + 1]);
  }
  useLayoutEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.isComposing || !e.altKey || e.repeat || dialogOpen()) return;
      if (e.code === "KeyA" && !active) reveal();
      else if (e.code === "KeyN") jump(order[pos + 1]);
      else if (e.code === "KeyP") jump(order[pos - 1]);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  const graded = group.map(k => latest(p, k)).filter(g => !!g);
  return <section className="sp-sheet">
    <div className="sp-row sp-positions">
      <select aria-label="口述年份" value={year} disabled={!!active} onChange={e => jump(e.target.value + "-41")}>
        {years.map(y => <option key={y} value={y}>{y} 年</option>)}
      </select>
      {group.map(k => <button key={k} aria-pressed={id === k} onClick={() => jump(k)}>
        {k.slice(-2)}{status.pending.has(k) ? "…" : active ? mock.answers[k] ? " ✓" : "" : latest(p, k) ? " · " + latest(p, k)?.score : ""}
      </button>)}
      <small className="sp-right">{active ? "倒计时 " : "用时 "}{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</small>
    </div>
    <progress value={pos + 1} max={order.length} />
    <div className="sp-row">
      <h3>{year} 年 · 第 {id.slice(-2)} 题</h3>
      <small>{pos + 1} / {order.length}</small>
      {!active && <small className="sp-right">本卷已评 {graded.length}/5 · 合计 {graded.reduce((n, g) => n + g.score, 0).toFixed(1)} / 15</small>}
    </div>
    {year === "2011" && <small>2011 年为 OCR 文本，按题号和语义划分练习范围，原卷划线待核。</small>}
    <div className="sp-ja" lang="ja">{split ? item.chunks.map((c, i) =>
      <span className={"sp-" + c.role} key={i}>{c.ja}</span>) : item.ja}</div>
    {split && <div className="sp-row">{Object.entries(roles).map(([k, label]) =>
      <small key={k} className={"sp-" + k}>{label}</small>)}</div>}
    <div className="sp-row">
      {!active && <>
        <button aria-pressed={split} onClick={() => setSplit(!split)}>句子拆解</button>
        <button aria-pressed={hints} onClick={() => setHints(!hints)}>得分点</button>
        <button aria-pressed={visible} onClick={reveal}>{visible ? "收起译文" : "查看译文"}</button>
      </>}
      <details key={id}><summary>上下文</summary>
        {article?.paragraphs.map((text, i) => {
          const index = text.indexOf(item.ja);
          return <p key={i} lang="ja">{index < 0 ? text : <>{text.slice(0, index)}<mark>{item.ja}</mark>{text.slice(index + item.ja.length)}</>}</p>;
        })}
      </details>
    </div>
    {hints && !active && <ol>{item.chunks.map((chunk, i) =>
      <li key={i}><b className={"sp-" + chunk.role}>{roles[chunk.role]}</b> {chunk.ja}　{chunk.zh}</li>)}</ol>}
    <hr />
    <Dictation id={id} answer={answer} mock={!!active}
      busy={busy} submit={submit} hasNext={pos < order.length - 1} />
    {!active && <div className="sp-row">
      <label><input type="checkbox" checked={!!p.detailed} onChange={e => update({ detailed: e.target.checked })} /> 详细评分</label>
      <small>Ctrl + Enter 评分 · Ctrl + Shift + Enter 评分并切题 · Alt + A 译文</small>
    </div>}
    {status.errors.has(id) && <p role="alert">{status.errors.get(id)}</p>}
    {currentGrade && <Feedback key={currentGrade.at} entry={currentGrade} />}
    {visible && !active && <div className="sp-note"><b>参考译文 · 练习用</b><p>{item.zh}</p></div>}
    {!active && scores.length > 0 && <details key={id + scores.length}>
      <summary>历史译文 · {scores.map(g => g.score.toFixed(1)).join(" → ")} 分</summary>
      {scores.map(g => <Feedback key={g.at} entry={g} />)}
    </details>}
    {!active && <div className="sp-row">
      <Marks id={id} />
      {entry && answer && <button onClick={() => {
        writeDraft(id, "");
        setShow(false);
        setHints(false);
        setSplit(false);
        setStart(Date.now());
      }}>二次挑战</button>}
      {!!more.length && <button onClick={() => begin("同句考点", more)}>练相关考点 · {more.length}</button>}
      {nextWeak && <button onClick={() => jump(nextWeak)}>下一道薄弱题</button>}
    </div>}
    <hr />
    <div className="sp-row">
      <button disabled={!pos} onClick={() => jump(order[pos - 1])}>上一题</button>
      <small>Alt + P / N 切题</small>
      {active && <button onClick={submitMock}>交卷并评分</button>}
      {pos < order.length - 1 ? <button className="sp-primary sp-right" onClick={() => jump(order[pos + 1])}>下一题 →</button>
        : !active && <button className="sp-primary sp-right" onClick={() => move("错题复习")}>查看报告</button>}
    </div>
    {!active && !!similar.length && <details key={"similar" + id}><summary>相似真题</summary>
      <div className="sp-row">{similar.slice(0, 5).map(match =>
        <button key={match.id} onClick={() => jump(match.id)}>{match.id} · {match.topic}</button>)}</div>
    </details>}
    {!active && <details><summary>限时模拟 · 每卷 5 题</summary>
      <p>倒计时 15 分钟，交卷后统一评分。未答题计 0 分。</p>
      <button disabled={!!status.pending.size} onClick={() => {
        const end = Date.now() + 900000;
        move("口述翻译", { current: group[0], mock: { year, end, answers: {}, results: {}, submitted: false } });
      }}>开始 {year} 年模拟</button>
    </details>}
    {mock?.submitted && <div className="sp-note" id="sp-results">
      <b>{mock.year} 年模拟 · 已评小计 {Object.values(mock.results).reduce((n, g) => n + g.score, 0).toFixed(1)} / 15</b>
      {ids.filter(k => k.startsWith(mock.year)).map(k => {
        const result = mock.results[k];
        return <details key={k}>
          <summary>第 {k.slice(-2)} 题 · {result ? result.score + " 分" : !mock.answers[k]?.trim() ? "未作答" : status.pending.has(k) ? "评分中" : "待重试"}</summary>
          <p lang="ja">{passages[k].ja}</p>
          {result ? <Feedback entry={result} /> : mock.answers[k]?.trim() &&
            <><p>{mock.answers[k]}</p>
              <button disabled={status.pending.has(k)} onClick={() => void grade(k, mock.answers[k], false, mock.end)}>重新评分</button></>}
          <p>参考译文　{passages[k].zh}</p>
        </details>;
      })}
    </div>}
  </section>;
}
