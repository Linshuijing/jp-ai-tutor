import { useEffect, useLayoutEffect, useRef } from "react";
import { begin, byId, dialogOpen, essential, move, patterns, questions, record, shuffle, update, useProgress, vocabulary, type Question } from "./data";

export function Marks({ id }: { id: string }) {
  const p = useProgress();
  return <span className="sp-marks">{["不会", "不熟", "掌握"].map(mark =>
    <button key={mark} aria-pressed={p.marks[id] === mark} onClick={() =>
      update({ marks: { ...p.marks, [id]: p.marks[id] === mark ? "" : mark }, today: record(id) })}>
      {mark}
    </button>)}</span>;
}
function Example({ q }: { q: Question }) {
  const i = q.example.indexOf(q.focus);
  return <div lang="ja" className="sp-ja">{q.focus
    ? <>{q.example.slice(0, i)}<mark>{q.focus}</mark>{q.example.slice(i + q.focus.length)}</>
    : q.example}</div>;
}
function Reasons({ q, selected }: { q: Question; selected: number }) {
  return <>
    {selected > 0 && <p className="sp-explain">{q.reasons[selected - 1]}</p>}
    <details key={q.id}>
      <summary>{selected > 0 ? "看另外两项为什么错" : "错项辨析"}</summary>
      {q.reasons.map((reason, i) => selected !== i + 1 &&
        <p key={i}><b>「{q.options[i + 1]}」</b> {reason}</p>)}
    </details>
  </>;
}
function frequency(q: Question) {
  return Object.values(q.hits).reduce<number>((a, b) => a + (b ?? 0), 0);
}
export function Study() {
  const p = useProgress();
  const openCards = useRef(new Set<string>());
  const { scope, query, offset, sort = "冲刺顺序" } = p.study;
  const pool = p.page === "语法" ? patterns : vocabulary;
  const list = pool.filter(q => {
    const match = [q.key, q.reading, q.zh, q.focus, ...Object.keys(q.hits)].some(v => v.includes(query.trim()));
    if (!match) return false;
    if (scope === "核心") return q.core;
    if (scope === "未看") return !p.seen[q.id] || openCards.current.has(q.id);
    return scope === "全部" || p.marks[q.id] === scope;
  });
  if (sort === "出现次数") list.sort((a, b) => frequency(b) - frequency(a));
  if (sort === "跨年复现") list.sort((a, b) => Object.keys(b.hits).length - Object.keys(a.hits).length);
  const start = Math.min(offset, Math.max(0, Math.ceil(list.length / 10) * 10 - 10));
  const slice = list.slice(start, start + 10);
  function change(delta: Partial<typeof p.study>) {
    openCards.current.clear();
    update({ study: { scope, query, sort, offset: 0, ...delta } });
  }
  function turnPage(offset: number) {
    openCards.current.clear();
    move(p.page, { study: { ...p.study, offset } });
  }
  return <section className="sp-sheet">
    <div className="sp-row">
      <h3>{p.page} · {list.length}</h3>
      <select value={scope} aria-label="筛选掌握状态" onChange={e => change({ scope: e.target.value })}>
        {["核心", "全部", "未看", "不会", "不熟", "掌握"].map(v => <option key={v}>{v}</option>)}
      </select>
      <select value={sort} aria-label="考点排序" onChange={e => change({ sort: e.target.value })}>
        {["冲刺顺序", "出现次数", "跨年复现"].map(v => <option key={v}>{v}</option>)}
      </select>
      <input type="search" placeholder="查日语、中文或年份" value={query} onChange={e => change({ query: e.target.value })} />
      <button className="sp-primary sp-right" disabled={!list.length} onClick={() => begin(p.page + "专项", list)}>练这组</button>
    </div>
    <small>频次按 2011—2026 年 16 篇日译汉全文统计，含上下文。核心项兼顾跨年复现和翻译难点。</small>
    {slice.map(q => <details key={q.id} className="sp-card" onToggle={e => {
      if (e.currentTarget.open) {
        if (scope === "未看") openCards.current.add(q.id);
        if (!p.seen[q.id]) update({ seen: { ...p.seen, [q.id]: true }, today: record(q.id) });
      } else if (openCards.current.delete(q.id)) update({});
    }}>
      <summary>
        <span><b lang="ja">{q.key}</b> <small>{q.reading}</small></span>
        <span>{q.zh}</span>
        <small>{frequency(q)} 次 · {Object.keys(q.hits).length} 年 {p.marks[q.id] || (p.seen[q.id] ? "✓" : "")}</small>
      </summary>
      <small>{Object.entries(q.hits).map(([y, n]) => y + " × " + n).join("　")}</small>
      <Example q={q} />
      <p>{q.year} 年　{q.translation}</p><p>{q.tip}</p>
      <div className="sp-row"><Marks id={q.id} />
        <button onClick={() => begin("边学边练", [q])}>练这一题</button>
        {q.source && <button onClick={() => move("口述翻译", { current: q.source })}>练完整真题</button>}
      </div>
    </details>)}
    <div className="sp-row">
      <button disabled={!start} onClick={() => turnPage(start - 10)}>上一页</button>
      <small>{list.length ? start + 1 : 0}–{start + slice.length} / {list.length}</small>
      <button disabled={start + 10 >= list.length} onClick={() => turnPage(start + 10)}>下一页</button>
      <button className="sp-right" disabled={!slice.length} onClick={() => {
        openCards.current.clear();
        const seen = { ...p.seen };
        const today = { ...p.today };
        for (const q of slice) {
          seen[q.id] = true;
          today[q.id] = new Date().toLocaleDateString();
        }
        move(p.page, { seen, today, study: { ...p.study, offset: scope !== "未看" && start + 10 < list.length ? start + 10 : start } });
      }}>本页已看 ✓</button>
    </div>
  </section>;
}

export function Quiz() {
  const p = useProgress();
  const r = p.round;
  const q = r && byId.get(r.items[r.index]);
  const selected = q && r?.answers[q.id];
  const locked = selected !== undefined && !r?.test;
  const weak = questions.filter(item => p.attempts[item.id] === false || ["不会", "不熟"].includes(p.marks[item.id]));
  function next() {
    if (!r) return;
    if (r.index + 1 < r.items.length) move("选择题", { round: { ...r, index: r.index + 1 } });
    else {
      const attempts = { ...p.attempts };
      if (r.test) for (const id of r.items) attempts[id] = r.answers[id] === 0;
      move("选择题", { attempts, round: { ...r, finished: true } });
    }
  }
  function select(index: number) {
    if (!r || !q || locked || r.finished) return;
    update({
      today: record(q.id),
      attempts: r.test ? p.attempts : { ...p.attempts, [q.id]: index === 0 },
      round: { ...r, answers: { ...r.answers, [q.id]: index } },
    });
  }
  useEffect(() => {
    if (!r || r.finished || !r.fast || !locked || selected !== 0) return;
    const timer = setTimeout(next, 650);
    return () => clearTimeout(timer);
  }, [r, selected, locked]);
  useLayoutEffect(() => {
    function key(e: KeyboardEvent) {
      if (!r || r.finished || e.isComposing || e.repeat || e.ctrlKey || e.altKey || dialogOpen()) return;
      if (/^[1-4]$/.test(e.key)) select(r.order[r.index][Number(e.key) - 1]);
      if (e.key === "Enter" && selected !== undefined && !(e.target instanceof HTMLElement && e.target.closest("summary"))) {
        e.preventDefault();
        next();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!r || !q) return <section className="sp-sheet">
    <h2>翻译选择题</h2>
    <div className="sp-grid">
      <button onClick={() => begin("考前必做", essential)}>{p.savedCore ? "继续考前必做 · 第 " + (p.savedCore.index + 1) + " 题" : "考前必做 · 100 题"}</button>
      <button onClick={() => begin("极速刷题", shuffle(essential), false, true)}>极速刷题 · 答对自动前进</button>
      <button onClick={() => begin("模拟测试", shuffle(questions).slice(0, 20), true)}>模拟测试 · 随机 20 题</button>
      <button disabled={!weak.length} onClick={() => begin("薄弱专项", weak)}>薄弱专项 · {weak.length} 题</button>
      {["词汇", "语法", "句译", "全部"].map(kind => {
        const list = questions.filter(x => kind === "全部" || x.kind === kind);
        return <button key={kind} onClick={() => begin(kind + "翻译", shuffle(list))}>{kind} · {list.length} 题</button>;
      })}
    </div>
  </section>;
  const wrong = r.items.filter(id => r.answers[id] !== 0).map(id => byId.get(id)!);
  return <section className="sp-sheet">
    <div className="sp-row">
      <h3>{r.title} · {r.finished ? "已完成" : (r.index + 1) + " / " + r.items.length}</h3>
      {r.returnTo && r.returnTo !== "冲刺首页" && <button onClick={() => move(r.returnTo!)}>返回{r.returnTo}</button>}
      <button className="sp-right" onClick={() => update({ round: undefined })}>结束本组</button>
    </div>
    {r.finished ? <>
      <h2>答对 {r.items.length - wrong.length} / {r.items.length}</h2>
      <div className="sp-row">
        <button disabled={!wrong.length} onClick={() => begin("错题重练", wrong)}>重练错题</button>
        <button onClick={() => move("口述翻译")}>去口述翻译</button>
      </div>
      {r.items.map(id => {
        const item = byId.get(id)!;
        return <details key={id}><summary>{r.answers[id] === 0 ? "✓" : "×"} {item.year} · {item.focus || item.example}</summary>
          <Example q={item} />
          <p>你的选择　{item.options[r.answers[id]] || "未答"}</p>
          <b>正解　{item.options[0]}</b><p>{item.translation}</p>{item.tip}
          <Reasons q={item} selected={r.answers[id]} />
        </details>;
      })}
    </> : <>
      <progress value={Object.keys(r.answers).length} max={r.items.length} />
      <small>{q.source || q.year + " 年"} · {q.kind}　{q.focus ? "选择标记部分在句中的译法" : "选择最准确的中文译文"}</small>
      <Example q={q} />
      {r.order[r.index].map((index, i) => <button key={index} disabled={locked} aria-pressed={selected === index}
        className={"sp-choice " + (locked ? index === 0 ? "sp-good" : selected === index ? "sp-bad" : "" : "")}
        onClick={() => select(index)}><b>{"ABCD"[i]}</b> {q.options[index]}</button>)}
      {locked && <div className="sp-note">
        <b>{selected === 0 ? "答对了" : "正确译法　" + q.options[0]}</b>
        {q.kind !== "句译" && <p>{q.key}　{q.translation}</p>}
        <p>{q.tip}</p>
        <Reasons q={q} selected={selected!} />
        <Marks id={q.id} />
        {q.source && <button onClick={() => move("口述翻译", { current: q.source })}>练完整真题</button>}
      </div>}
      <div className="sp-row">
        <button disabled={!r.index} onClick={() => move("选择题", { round: { ...r, index: r.index - 1, fast: false } })}>上一题</button>
        <small>1–4 选择 · Enter 继续</small>
        <button className="sp-primary sp-right" disabled={selected === undefined} onClick={next}>
          {r.index === r.items.length - 1 ? "完成本组" : "下一题 →"}</button>
      </div>
    </>}
  </section>;
}
