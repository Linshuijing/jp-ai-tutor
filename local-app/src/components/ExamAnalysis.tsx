import { studyStore } from "../account/store";
import { useEffect, useRef, useState } from "react";
import { blankAnchor } from "../../shared/quiz-context.mjs";
import { optionOrder } from "../../shared/qbank-shuffle.mjs";
import {
  accuracy, analyze, guidance, LETTERS, localDay, reasons, recordReview,
  type Entry, type ExamItem, type Reason, type Skill,
} from "../lib/exam";
import type { ExamStore } from "../lib/useExamRecords";

interface Props {
  items: ExamItem[];
  store: ExamStore;
  onJump: (item: ExamItem) => void;
  onSheet: () => void;
}

function CausePicker({ item, store }: { item: ExamItem; store: ExamStore }) {
  const row = store.records[item.id];
  if (!row || row.result === "right") return null;
  return (
    <select className="picker" aria-label={item.article.year + " 年第 " + item.q.number + " 题错因"}
      value={row.reason ?? ""} onChange={event => {
        const reason = event.target.value as Reason;
        store.update(next => {
          if (next[item.id]) next[item.id] = { ...next[item.id], reason: reason || undefined };
        });
      }}>
      <option value="">标记错因</option>
      {Object.keys(reasons).map(reason => <option key={reason}>{reason}</option>)}
    </select>
  );
}

interface Round {
  queue: Entry[];
  index: number;
  hits: number;
  seed: number;
}

function Practice({ round, setRound, onJump, store }: Pick<Props, "onJump" | "store"> & {
  round: Round;
  setRound: (value: Round | null) => void;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const item = round.queue[round.index];
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chosen !== null) feedback.current?.scrollIntoView({ block: "nearest" });
    else window.scrollTo(0, 0);
  }, [chosen, round.index]);
  if (!item) {
    const missed = round.queue.filter(e => store.records[e.id]?.streak === 0);
    return (
      <div className="exam-block" role="status">
        <h2>本轮答对 {round.hits} / {round.queue.length} 题</h2>
        <div className="exam-actions">
          {missed.length > 0 && <button className="exam-quiz-submit"
            onClick={() => setRound({ queue: missed, index: 0, hits: 0, seed: Date.now() })}>再练本轮错题 · {missed.length}</button>}
          <button className="exam-quiz-reset" onClick={() => setRound(null)}>返回考情分析</button>
        </div>
      </div>
    );
  }
  const { article, q, ans, skill, id } = item;
  const order = optionOrder(id, q.options.length, round.seed);
  const correct = LETTERS.indexOf(ans.letter);
  const blank = blankAnchor(article, q.number);
  const record = store.records[id];
  const answered = chosen !== null;
  return (
    <div className="exam-block exam-practice">
      <div className="exam-heading">
        <h2>错题盲练 · {round.index + 1} / {round.queue.length}</h2>
        <button className="exam-link" onClick={() => setRound(null)}>退出练习</button>
      </div>
      <p className="exam-small">{article.title} · 第 {q.number} 题 · {skill} · 选项已打乱</p>
      <p className="exam-quiz-stem">{q.stem}</p>
      {blank.found && <p className="exam-excerpt">{blank.before}<mark>（{q.number}）</mark>{blank.after}</p>}
      <details key={id} open={article.section === "reading"}>
        <summary>查看原文</summary>
        <div className="exam-passage">{article.paragraphs.map((p, i) => <p key={i}>{p}</p>)}</div>
      </details>
      <div className="exam-quiz-options">
        {order.map((original, index) => (
          <button key={original} disabled={answered}
            className={"exam-quiz-option" + (chosen === original ? " picked" : "")}
            onClick={() => {
              setChosen(original);
              store.update(next => {
                const prev = next[id];
                if (prev && prev.result !== "right") next[id] = recordReview(prev, original === correct, localDay());
              });
            }}>
            <b className="opt-key">{LETTERS[index]}</b>{q.options[original]}
            {answered && original === correct && <b className="right-text">✓</b>}
          </button>
        ))}
      </div>
      {answered && (
        <div className="exam-feedback" role="status" ref={feedback}>
          <b className={chosen === correct ? "right-text" : "wrong-text"}>
            {chosen === correct ? "答对了" : "再看一遍"} · 参考答案 {ans.option}
          </b>
          <p>{guidance[skill]}</p>
          <p className="exam-small">连续答对 {record?.streak ?? 0} / 2 次 · 复练错 {record?.failures ?? 0} 次</p>
          <div className="exam-actions">
            <CausePicker item={item} store={store} />
            <button className="exam-link" onClick={() => onJump(item)}>看原题 ↗</button>
            <button className="exam-quiz-submit" onClick={() => {
              setChosen(null);
              setRound({ ...round, index: round.index + 1, hits: round.hits + Number(chosen === correct) });
            }}>{round.index + 1 === round.queue.length ? "本轮小结" : "下一题"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

const days = [
  { label: "找准失分点", task: "先重做失分集中的题，每题补一个错因。", limit: 10 },
  { label: "主攻薄弱题型", task: "集中做优先级最高的题型，每题写一句排除依据。", limit: 8 },
  { label: "回看阅读证据", task: "优先重做阅读，用原文中的一句话证明答案。", limit: 8 },
  { label: "清理反复错题", task: "先练复习时又错过的题，再复查只答对过一次的题。", limit: 6 },
  { label: "轻量回顾", task: "只回顾几道代表题，口述判断依据，再过一遍自己的错因。", limit: 4 },
];

function Sprint({ pending, mistakes, focus, start }: {
  pending: Entry[];
  mistakes: Entry[];
  focus?: Skill;
  start: (queue: Entry[]) => void;
}) {
  const [examDate, setExamDate] = useState(() => {
    try {
      const date = studyStore.getItem("jp203.exam-date");
      return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) ? date : "2026-12-19";
    }
    catch { return "2026-12-19"; }
  });
  const today = localDay();
  const left = (Date.parse(examDate) - Date.parse(today)) / 86400000;
  const current = Math.min(4, Math.max(0, 5 - left));
  const [preview, setPreview] = useState<number | null>(null);
  const index = preview ?? current;
  const plan = days[index];
  const pool = pending.length ? pending : mistakes;
  const priority = (e: Entry) => {
    if (index === 0 || index === 1) return e.skill === focus;
    if (index === 2) return e.points === 2;
    if (index === 3) return e.record.failures > 0;
    return !!e.record.reason;
  };
  const queue = [...pool].sort((a, b) => Number(priority(b)) - Number(priority(a)));
  const done = mistakes.filter(e => e.record.reviewed === today).length;
  const fresh = queue.filter(e => e.record.reviewed !== today);
  const batch = (fresh.length ? fresh : queue).slice(0, plan.limit);
  return (
    <section className="exam-block">
      <div className="exam-heading">
        <h3>五天冲刺 · {left > 0 ? "还有 " + left + " 天" : left === 0 ? "考试当天" : "考后回顾"}</h3>
        <label className="exam-small">考试日 <input type="date" aria-label="考试日期" value={examDate}
          onChange={e => {
            const value = e.target.value;
            if (!value || !Number.isFinite(Date.parse(value))) return;
            setExamDate(value);
            setPreview(null);
            try { studyStore.setItem("jp203.exam-date", value); } catch { /* 本次生效 */ }
          }} /></label>
      </div>
      <div className="exam-days">
        {days.map((day, i) => (
          <button key={day.label} aria-pressed={index === i} onClick={() => setPreview(i)}>
            {left === 5 - i ? "今天" : "考前 " + (5 - i) + " 天"}
          </button>
        ))}
      </div>
      <h4>{plan.label}{index < 2 && focus ? " · " + focus : ""}</h4>
      <p>{plan.task}</p>
      <div className="exam-actions">
        {batch.length > 0 && <button className="exam-quiz-submit" onClick={() => start(batch)}>
          {fresh.length ? "开始盲练" : "再练一轮"} · {batch.length} 题</button>}
        <span className="exam-small">今日已复练 {done} 题 · 连对两次移出待巩固</span>
      </div>
    </section>
  );
}

export default function ExamAnalysis({ items, store, onJump, onSheet }: Props) {
  const [year, setYear] = useState(0);
  const [filter, setFilter] = useState("");
  const [round, setRound] = useState<Round | null>(null);
  const [page, setPage] = useState(1);
  const { entries, mistakes, pending, scored, correct, groups } =
    analyze(year ? items.filter(item => item.article.year === year) : items, store.records);
  const focus = groups.find(group => group.remaining.length);
  const repeated = pending.filter(e => e.record.failures > 0);
  const causes = (Object.keys(reasons) as Reason[]).map(reason => ({
    reason, count: mistakes.filter(item => item.record.reason === reason).length,
  })).filter(c => c.count > 0).sort((a, b) => b.count - a.count);
  const visible = mistakes.filter(item => {
    if (!filter) return true;
    if (filter === "待巩固") return item.record.streak < 2;
    if (filter === "反复错") return item.record.failures > 0 && item.record.streak < 2;
    if (filter === "已巩固") return item.record.streak === 2;
    return item.skill === filter || item.record.reason === filter;
  });
  const start = (queue: Entry[]) => {
    setRound({ queue, index: 0, hits: 0, seed: Date.now() });
  };
  const select = (value: string) => {
    setFilter(value);
    setPage(1);
  };
  const lost = groups.reduce((sum, g) => sum + g.lost, 0);
  if (round) return <Practice round={round} setRound={setRound} store={store} onJump={onJump} />;
  return (
    <div className="exam-analysis">
      <section className="exam-block">
        <div className="exam-heading">
          <h2>考情分析</h2>
          <div className="exam-actions">
            <select className="picker" aria-label="统计年份" value={year} onChange={e => {
              setYear(Number(e.target.value));
              select("");
            }}>
              <option value={0}>全部年份</option>
              {[...new Set(items.map(item => item.article.year))].map(y => <option key={y} value={y}>{y} 年</option>)}
            </select>
            <button className="exam-link" onClick={onSheet}>去批改 ↗</button>
          </div>
        </div>
        {store.temporary && <p className="wrong-text">浏览器存储不可用，记录仅在本页有效。</p>}
        {entries.length === 0 ? (
          <p>还没有批改记录。选一套做过的卷子，只填错题号就能看到题型分布和复习建议。</p>
        ) : (
          <>
            <div className="exam-stats">
              <div>已判正确率<strong>{accuracy(correct, scored.length)}</strong></div>
              <div>错题数<strong>{mistakes.length}</strong></div>
              <div>累计失分<strong>{lost}</strong></div>
              <div>待巩固<strong>{pending.length}</strong></div>
            </div>
            <p className="exam-small">按每题最新批改统计 · 已判 {scored.length} 题，答对 {correct} 题 · 单独标错 {entries.length - scored.length} 题仅计失分。复练进度单独记录。</p>
            {focus ? (
              <div className="exam-focus">
                <h3>先练{focus.skill} · {focus.remaining.length} 题涉及 {focus.atRisk} 分</h3>
                <p>{guidance[focus.skill]}</p>
                {focus.wrong.length === 1 && <small>目前只有一道相关错题，先复核这道题，再判断是否经常出错。</small>}
              </div>
            ) : <p>{mistakes.length ? "当前错题均已连对两次，可在下方抽查。" : "已批改的题目全部答对。"}</p>}
          </>
        )}
      </section>
      <Sprint pending={pending} mistakes={mistakes} focus={focus?.skill} start={start} />
      {mistakes.length > 0 && (
        <>
          <section className="exam-block">
            <h3>题型失分分布</h3>
            <p className="exam-small">按题干和选项归类，优先显示待巩固分值高的题型。展开查看方法和原题。</p>
            {groups.filter(g => g.wrong.length).map(group => {
              const hits = group.graded.filter(e => e.record.result === "right").length;
              return (
                <details key={group.skill} className="exam-skill">
                  <summary>
                    <b>{group.skill}</b>
                    <span className="exam-bar"><i style={{width: group.lost / lost * 100 + "%"}} /></span>
                    <span>错 {group.wrong.length} 题 · 失 {group.lost} 分</span>
                  </summary>
                  <p>{guidance[group.skill]}</p>
                  <p className="exam-small">已判 {group.graded.length} 题 · 答对 {hits} 题 · 另标错 {group.wrong.length - group.graded.length + hits} 题</p>
                  <div className="exam-links">
                    <button onClick={() => start(group.wrong.slice(0, 10))}>专项盲练</button>
                    {group.wrong.map(item => <button key={item.id} onClick={() => onJump(item)}>{item.article.year} · 第 {item.q.number} 题 ↗</button>)}
                  </div>
                </details>
              );
            })}
          </section>
          <section className="exam-block">
            <div className="exam-heading">
              <h3>错因复盘</h3>
              {!!repeated.length && <button className="exam-answer-toggle" onClick={() => start(repeated)}>重练反复错题 · {repeated.length}</button>}
            </div>
            {causes.length ? causes.map(({ reason, count }) => (
              <p key={reason}><b>{reason} · {count} 题</b>　{reasons[reason]}</p>
            )) : <p>在下方标记错因，找出反复丢分的习惯。</p>}
            <div className="exam-heading">
              <h3>真题错题本 · {visible.length}</h3>
              <div className="exam-actions">
                <select className="picker" aria-label="筛选错题" value={filter} onChange={e => select(e.target.value)}>
                  <option value="">全部错题</option>
                  {["待巩固", "反复错", "已巩固", ...Object.keys(guidance), ...Object.keys(reasons)].map(f => <option key={f}>{f}</option>)}
                </select>
                <button disabled={!visible.length} className="exam-quiz-submit" onClick={() => start(visible.slice(0, 10))}>盲练 {Math.min(visible.length, 10)} 题</button>
              </div>
            </div>
            {visible.slice(0, 15 * page).map(item => (
              <div className="exam-entry" key={item.id}>
                <button className="exam-link" onClick={() => onJump(item)}>{item.article.year} · 第 {item.q.number} 题 ↗</button>
                <span>{item.skill}</span>
                <span className="exam-small">{item.record.streak === 2 ? "已巩固" : "连对 " + item.record.streak + "/2"} · 复练错 {item.record.failures} 次</span>
                <CausePicker item={item} store={store} />
                <button className="exam-link" onClick={() => {
                  if (window.confirm("移除 " + item.article.year + " 年第 " + item.q.number + " 题的批改及复练记录？")) {
                    store.update(next => { delete next[item.id]; });
                  }
                }}>移除</button>
              </div>
            ))}
            {visible.length > page * 15 && <button className="exam-quiz-reset" onClick={() => setPage(page + 1)}>再看 15 题</button>}
          </section>
        </>
      )}
    </div>
  );
}
