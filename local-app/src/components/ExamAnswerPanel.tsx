import { useEffect, useRef, useState } from "react";
import type { ExamAnswersData } from "../types";
import { accuracy, LETTERS, parseMistakes, type ExamItem, type ExamRecord } from "../lib/exam";
import type { ExamStore } from "../lib/useExamRecords";

type Mode = "browse" | "quiz" | "sheet" | "mistakes";
type Batch = Record<string, { before?: ExamRecord; result: ExamRecord["result"] }>;

interface Props {
  items: ExamItem[];
  data: ExamAnswersData;
  store: ExamStore;
  onJump: (item: ExamItem) => void;
  onAnalyze: () => void;
  onFull?: () => void;
}

export default function ExamAnswerPanel({ items, data, store, onJump, onAnalyze, onFull }: Props) {
  const [mode, setMode] = useState<Mode>(onFull ? "browse" : "sheet");
  const [showAnswers, setShowAnswers] = useState(false);
  const [bulk, setBulk] = useState("");
  const [marked, setMarked] = useState("");
  const [complete, setComplete] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [batches, setBatches] = useState<{ sheet?: Batch; mistakes?: Batch }>({});
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (submitted) actionsRef.current?.scrollIntoView({ block: "nearest" });
  }, [submitted]);
  if (!items.length) return null;

  const year = items[0].article.year;
  const meta = data.years[year].meta;
  const onlyWrong = mode === "mistakes";
  const batchKey = onlyWrong ? "mistakes" : "sheet";
  const lastBatch = batches[batchKey];
  const { numbers, invalid } = parseMistakes(marked, items);
  const choices = [...bulk.normalize("NFKC").toUpperCase()].filter(ch => /[1-4ABCD-]/.test(ch));
  const rows = items.map((item, index) => {
    const ch = choices[index];
    const picked = LETTERS.includes(ch) ? ch : LETTERS[Number(ch) - 1];
    const answered = onlyWrong ? complete || numbers.has(item.q.number) : !!picked;
    const wrong = onlyWrong ? numbers.has(item.q.number) : answered && picked !== item.ans.letter;
    return { item, index, picked, answered, wrong };
  });
  const answered = rows.filter(row => row.answered);
  const errors = answered.filter(row => row.wrong);
  const correct = answered.length - errors.length;
  const lost = errors.reduce((sum, row) => sum + row.item.points, 0);
  const total = answered.reduce((sum, row) => sum + row.item.points, 0);
  const unknown = onlyWrong && !complete;
  const canSubmit = (answered.length > 0 || !!lastBatch) && !(onlyWrong && invalid.length);
  const tabs: [Mode, string][] = onFull
    ? [["browse", "核对答案"], ["quiz", "答题判分"], ["sheet", "答题卡"], ["mistakes", "只录错题"]]
    : [["sheet", "连续填卡"], ["mistakes", "只录错题"]];

  function clearInputs() {
    if (onlyWrong) {
      setMarked("");
      setComplete(false);
    } else setBulk("");
    setSubmitted(false);
  }

  function pick(index: number, letter: string) {
    if (submitted) return;
    const next = choices.slice(0, items.length);
    while (next.length < index) next.push("-");
    next[index] = rows[index].picked === letter ? "-" : letter;
    setBulk(next.join("").replace(/-+$/, ""));
  }

  function submit() {
    if (!canSubmit) return;
    const batch: Batch = {};
    store.update(next => {
      for (const { item, wrong, answered } of rows) {
        const prev = next[item.id];
        const last = lastBatch?.[item.id];
        // 修改时只撤回本次提交的判定，保留此前批改的记录。
        if (!answered) {
          if (last && prev?.result === last.result && last.before?.result !== last.result) {
            if (last.before) next[item.id] = last.before;
            else delete next[item.id];
          }
          continue;
        }
        const result = wrong ? (unknown ? "marked" : "wrong") : "right";
        const editing = last && prev?.result === last.result;
        batch[item.id] = { before: editing ? last.before : prev, result };
        if (editing && last.result === result) continue;
        next[item.id] = {
          result, streak: 0,
          failures: wrong ? prev?.failures ?? 0 : 0,
          reason: wrong ? prev?.reason : undefined,
        };
      }
    });
    setBatches({ ...batches, [batchKey]: answered.length ? batch : undefined });
    setSubmitted(answered.length > 0);
  }

  const actions = (
    <div className={"exam-quiz-actions" + (submitted ? "" : " exam-submit-bar")} ref={actionsRef}>
      {submitted ? (
        <>
          <strong className="exam-quiz-score" data-testid="exam-score" role="status">
            {unknown ? "已记录 " + errors.length + " 道错题 · 失 " + lost + " 分" :
              <>答对 {correct}/{answered.length} · 正确率 {accuracy(correct, answered.length)} · 得分 {total - lost}/{total}</>}
          </strong>
          <button className="exam-quiz-submit" onClick={onAnalyze}>查看考情分析</button>
          <button className="exam-quiz-reset" onClick={() => setSubmitted(false)}>修改</button>
          <button className="exam-quiz-reset" onClick={() => {
            setBatches({ ...batches, [batchKey]: undefined });
            clearInputs();
          }} data-testid="exam-reset">重做</button>
          {errors.length > 0 && (
            <div className="exam-links" data-testid="exam-wrong-note">
              <b>错题定位</b>
              {errors.map(({ item }) => (
                <button key={item.id} onClick={() => onJump(item)}>第 {item.q.number} 题 ↗</button>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <button className="exam-quiz-submit" disabled={!canSubmit}
            onClick={submit} data-testid="exam-submit">
            {lastBatch && !answered.length ? "撤销本次录入" : onlyWrong ? "收录错题（" + numbers.size + "）" : "提交判分（已选 " + answered.length + "/" + items.length + "）"}
          </button>
          <span className="exam-small">{lastBatch ? "取消选择的题会恢复到本次录入前" : unknown ? "只更新标记的题，其他题保留原记录" : "按题保留最新结果，仅统计已填题"}</span>
        </>
      )}
      {store.temporary && <span className="wrong-text">浏览器存储不可用，记录仅在本页有效。</span>}
    </div>
  );

  return (
    <section className={onFull ? "exam-answer-panel" : "exam-whole"} data-testid="exam-answer-panel">
      <div className="exam-answer-toolbar">
        <div className="exam-answer-tabs" role="tablist" aria-label="客观题自检">
          {tabs.map(([key, label]) => (
            <button key={key} role="tab" aria-selected={mode === key}
              className={mode === key ? "active" : ""} data-testid={"answer-tab-" + key}
              onClick={() => {
                if (mode === key) return;
                setMode(key);
                setShowAnswers(false);
                setSubmitted(false);
              }}>{label}</button>
          ))}
        </div>
        {onFull ? <button className="exam-answer-toggle" onClick={onFull}>整卷批改 · {year}</button> :
          <span className="exam-small">完型每题 1 分{items.some(e => e.points === 2) && " · 阅读每题 2 分"}</span>}
      </div>
      {mode === "browse" && (
        <>
          <button className="exam-answer-toggle" aria-expanded={showAnswers}
            onClick={() => setShowAnswers(v => !v)} data-testid="answer-reveal-toggle">
            {showAnswers ? "隐藏答案" : "显示答案"}
          </button>
          {showAnswers && (
            <ol className="exam-answer-list" data-testid="answer-list">
              {items.map(({ q, ans }) => (
                <li key={q.number} className="exam-answer-row">
                  <span className="exam-answer-no">{q.number}.</span>
                  <b className="exam-answer-letter">{ans.letter}</b>
                  <span className="exam-answer-option">{ans.option}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      {mode === "quiz" && (
        <div className="exam-quiz" data-testid="exam-quiz">
          {rows.map(({ item, picked, answered, wrong, index }) => (
            <div className={"exam-quiz-item" + (submitted && answered ? wrong ? " wrong" : " right" : "")} key={item.id}>
              <p className="exam-quiz-stem"><span className="exam-answer-no">{item.q.number}.</span> {item.q.stem}</p>
              <div className="exam-quiz-options">
                {item.q.options.map((opt, i) => (
                  <button key={i} className={"exam-quiz-option" + (picked === LETTERS[i] ? " picked" : "")}
                    aria-pressed={picked === LETTERS[i]} disabled={submitted} onClick={() => pick(index, LETTERS[i])}
                    data-testid={"exam-pick-" + item.q.number + "-" + LETTERS[i]}>
                    <span className="opt-key">{LETTERS[i]}</span><span>{opt}</span>
                  </button>
                ))}
              </div>
              {submitted && (
                <p className="exam-quiz-feedback">
                  {!answered ? "未作答" : wrong ? <button className="exam-link" onClick={() => onJump(item)}>答错 · 查看原题 ↗</button> : "✓ 正确"}
                  {" · 参考答案 " + item.ans.letter + " " + item.ans.option}
                </p>
              )}
            </div>
          ))}
          {actions}
        </div>
      )}

      {(mode === "sheet" || onlyWrong) && (
        <div className="exam-sheet" data-testid="exam-sheet">
          <div className="exam-sheet-inputrow">
            <input type="text" autoComplete="off" spellCheck={false} className="exam-sheet-field"
              value={onlyWrong ? marked : bulk} readOnly={submitted}
              onKeyDown={e => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && !submitted) submit();
              }}
              onChange={e => onlyWrong ? setMarked(e.target.value) : setBulk(e.target.value.toUpperCase())}
              placeholder={onlyWrong ? "输入错题号，用空格或逗号分隔" : "连续输入或粘贴答案，如 12CD-344"}
              aria-label={onlyWrong ? "错题号" : "批量录入答案"} data-testid={onlyWrong ? "wrong-bulk" : "sheet-bulk"} />
            <span className="exam-sheet-filled" data-testid="sheet-filled">
              {onlyWrong ? "已标 " + numbers.size + " 题" : "已填 " + answered.length + "/" + items.length}
            </span>
            {!submitted && (onlyWrong ? marked : bulk) && <button className="exam-sheet-clear" onClick={clearInputs} data-testid="sheet-clear">清空</button>}
          </div>
          {onlyWrong ? (
            <>
              <p className="exam-sheet-hint">也可以直接点题号标错。再次点击取消，重复题号自动合并。</p>
              {invalid.length > 0 && <p className="wrong-text" role="alert">请检查题号 {invalid.join("、")}</p>}
              <label className="exam-check"><input type="checkbox" checked={complete} disabled={submitted}
                onChange={e => setComplete(e.target.checked)} />我已核对全部 {items.length} 题，其余按答对计分</label>
            </>
          ) : (
            <p className="exam-sheet-hint">1–4 对应 A–D，半角减号 - 留空。点选可修改，再点取消。
              {choices.length > items.length && "已忽略超出的 " + (choices.length - items.length) + " 个答案。"}
            </p>
          )}
          {submitted && actions}
          {Array.from(new Set(items.map(item => item.article.section))).map(section => {
            const group = rows.filter(row => row.item.article.section === section);
            return (
              <div key={section}>
                <h3 className="exam-section-title">{section === "cloze" ? "完型" : "阅读理解"}
                  <small>{group[0].item.q.number}–{group[group.length - 1].item.q.number}</small>
                </h3>
                <div className={onlyWrong || submitted ? "exam-number-grid" : "exam-sheet-grid"}
                  data-testid={"sheet-grid-" + section}>
                  {group.map(({ item, index, picked, wrong, answered }) => {
                    const { q, ans } = item;
                    if (submitted) {
                      const content = <><b>{q.number}</b><span>{wrong ? (picked && !onlyWrong ? picked : "错") + " → " + ans.letter : answered ? "✓ " + ans.letter : "—"}</span></>;
                      return wrong ? (
                        <button key={item.id} className="exam-sheet-row wrong" onClick={() => onJump(item)}
                          aria-label={"查看第 " + q.number + " 题，参考答案 " + ans.letter} data-testid={"sheet-row-" + q.number}>{content}</button>
                      ) : <div key={item.id} data-testid={"sheet-row-" + q.number} className={"exam-sheet-row" + (answered ? " right" : "")}>{content}</div>;
                    }
                    if (onlyWrong) return (
                      <button key={item.id} aria-pressed={wrong} className={"exam-sheet-row" + (wrong ? " wrong" : "")}
                        onClick={() => {
                          const next = new Set(numbers);
                          if (wrong) next.delete(q.number);
                          else next.add(q.number);
                          setMarked([...Array.from(next).sort((a,b) => a - b), ...invalid].join(" "));
                        }}>{q.number}</button>
                    );
                    return (
                      <div className="exam-sheet-row" key={item.id} data-testid={"sheet-row-" + q.number}>
                        <span className="exam-sheet-no">{q.number}</span>
                        <div className="exam-sheet-cells" role="group" aria-label={"第 " + q.number + " 题"}>
                          {q.options.map((_, i) => (
                            <button key={i} className={"exam-sheet-cell" + (picked === LETTERS[i] ? " on" : "")}
                              aria-pressed={picked === LETTERS[i]} aria-label={"第 " + q.number + " 题 " + LETTERS[i] + "（" + (i+1) + "）"}
                              onClick={() => pick(index, LETTERS[i])} data-testid={"sheet-" + q.number + "-" + LETTERS[i]}>
                              <span className="exam-sheet-digit">{i+1}</span><span className="exam-sheet-letter">{LETTERS[i]}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {!submitted && actions}
        </div>
      )}
      <p className="exam-answer-disclaimer">
        {year} 年 · {meta.confidence === "high" ? "多来源交叉核对" : "单来源核对"} · {data.disclaimer}
      </p>
    </section>
  );
}
