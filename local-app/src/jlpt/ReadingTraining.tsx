import { useEffect, useRef, useState } from "react";
import type { Article, QuestionItem, Selection } from "../types";
import { explainText, questionLayout } from "../../shared/explain-text.mjs";
import { account } from "../account/store";
import { loadProgress, saveProgress } from "./progress";
import { diagnosis, evidence, grade, questionId } from "./paper-review.mjs";
import { latest } from "./review.mjs";
import "./training.css";

type Open = (a: Article) => void;
export function ReadingReview({
  units,
  onRead,
}: {
  units: Article[];
  onRead: Open;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const { stats, due, wrong } = diagnosis(units, loadProgress(), now);
  if (!stats.length) return null;
  const weak = stats.find((s) => s.count > s.correct);
  return (
    <section className="reading-training">
      <strong>阅读诊断 · 按每题最近一次作答</strong>
      <div className="training-stats">
        {stats.map((s) => (
          <span key={s.kind}>
            {s.kind}　{s.correct}/{s.count} 正确
          </span>
        ))}
      </div>
      {weak && (
        <p>
          建议先练{weak.kind}，这类题还有 {weak.count - weak.correct} 道未掌握。
        </p>
      )}
      {(["到期复习", "错题本"] as const).map((title, i) => {
        const items = i ? wrong : due;
        return (
          <details key={title}>
            <summary>
              {title} · {items.length} 题
            </summary>
            {!items.length && <p>暂无{title}记录。</p>}
            {items.map(({ article: a, q, last }) => (
              <button
                key={questionId(a, q)}
                onClick={() => {
                  const key = sessionKey(a);
                  if (load(key)?.result) sessionStorage.removeItem(key);
                  onRead(a);
                }}
              >
                {a.exam} · 第 {q.number} 题 · 上次
                {last.choice === "未作答" ? last.choice : "选 " + last.choice} ·{" "}
                {q.stem.slice(0, 28)} → 重练本篇
              </button>
            ))}
          </details>
        );
      })}
    </section>
  );
}

function Feedback({
  article,
  q,
  choice,
  locate,
}: {
  article: Article;
  q: QuestionItem;
  choice: number;
  locate: (s: Selection) => void;
}) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const body = article.paragraphs.join('\n\n');
  const literal = Array.from(reply.matchAll(/「([^「」\n]{6,180})」/g),m=>m[1]).find(t=>body.includes(t)&&body.indexOf(t)===body.lastIndexOf(t));
  const hit = evidence(article, literal ? {...q,evidence:literal} : q);
  async function explain() {
    const item = questionLayout(article).questions.find(
      (x) => x.number === q.number,
    )!;
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articleId: article.id,
          focus: {
            start: item.stemBase,
            end: item.stemBase + item.stem.length,
          },
          messages: [
            {
              role: "user",
              content:
                "请讲解第" +
                q.number +
                "题。参考答案为" +
                "ABCD"[q.answer! - 1] +
                "，我" +
                (choice ? "选了" + "ABCD"[choice - 1] : "未作答") +
                "。请先用「」逐字引用最关键的原文，再用中文逐项分析 A、B、C、D 与原文的关系，指出干扰项的陷阱。若参考答案存在疑点请说明。",
            },
          ],
        }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await res.json();
      setReply(res.ok ? data.reply : data.message || "暂时无法生成解析。");
    } catch {
      setReply("请求失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }
  const reference = article.verificationStatus === "web-supplemented-practice";
  const last = !reference && latest(loadProgress()[questionId(article, q)]);
  return (
    <div className="training-result">
      <strong>
        {q.number}　
        {!choice
          ? "未作答"
          : reference ? (choice === q.answer ? "与参考一致" : "与参考不同")
          : choice === q.answer
            ? "正确"
            : "选了 " + "ABCD"[choice - 1] + "，回答错误"}{" "}
        · 参考答案 {"ABCD"[q.answer! - 1]}
      </strong>
      <p>{q.options[q.answer! - 1]}</p>
      {last && (
        <small>下次复习　{new Date(last.due).toLocaleString("zh-CN")}</small>
      )}
      <div>
        {hit && <button onClick={() => locate(hit)}>定位{hit.source}</button>}
        <button disabled={busy} onClick={explain}>
          {busy ? "分析中…" : "AI 逐项解析"}
        </button>
      </div>
      {reply && <p className="training-reply">{reply}</p>}
    </div>
  );
}

function labelFor(article: Article, mark: Selection) {
  if (!Number.isSafeInteger(mark?.start) || !Number.isSafeInteger(mark.end) ||
      mark.start < 0 || mark.end <= mark.start || !mark.text?.trim() ||
      explainText(article).slice(mark.start,mark.end) !== mark.text ||
      /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(mark.text)) return null;
  const contains = (base: number, text: string) => mark.start >= base && mark.end <= base + text.length;
  let offset = 0;
  for (const [p,text] of article.paragraphs.entries()) {
    if (contains(offset,text)) return '正文第 ' + (p+1) + ' 段';
    offset += text.length + 2;
  }
  for (const q of questionLayout(article).questions) {
    if (contains(q.stemBase,q.stem)) return '第 '+q.number+' 题题干';
    for (const option of q.options)
      if (contains(option.textBase,option.text)) return '第 '+q.number+' 题选项 '+option.label;
  }
  return null;
}

type Session = {
  marks?: Selection[];
  start: number;
  end: number;
  choices: Record<number, number>;
  result?: { score: number; total: number; elapsed: number };
};
function sessionKey(article: Article) {
  return "jp203.timed." + (account?.id ?? "guest") + "." + article.id;
}
function load(key: string): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}
export function ReadingTraining({
  article,
  expand,
  readSelection,
  onRunning,
  locate,
}: {
  article: Article;
  expand: () => void;
  readSelection: () => Selection | null;
  onRunning: (running:boolean) => void;
  locate: (s: Selection) => void;
}) {
  const ungraded = article.verificationStatus === "ungraded";
  const reference = article.verificationStatus === "web-supplemented-practice";
  const qs = article.readingQuestions!.filter((q) => ungraded || q.answer);
  const key = sessionKey(article);
  const [session, setSession] = useState<Session | null>(() => load(key));
  const [minutes, setMinutes] = useState(qs.length * 3);
  const [now, tick] = useState(Date.now);
  const [error, setError] = useState("");
  const submitted = useRef(false);
  const running = !!session && !session.result;
  const [selection, setSelection] = useState<Selection | null>(null);
  const marks = session?.marks ?? [];
  useEffect(()=>{
    onRunning(running);
    setSelection(null);
    if (!running) return;
    const pick = () => setSelection(readSelection());
    document.addEventListener('selectionchange',pick);
    return () => {
      document.removeEventListener('selectionchange',pick);
      onRunning(false);
    };
  }, [running, onRunning, readSelection]);
  function save(s: Session | null) {
    setSession(s);
    try {
      if (s) sessionStorage.setItem(key, JSON.stringify(s));
      else sessionStorage.removeItem(key);
    } catch {
      setError("当前浏览器无法保留计时进度。");
    }
  }
  function finish(s: Session) {
    if (s.result || submitted.current) return;
    submitted.current = true;
    const at = Math.min(Date.now(), s.end || Infinity);
    const before = loadProgress();
    const { next, score, total } = grade(article, s.choices, before, at);
    try {
      if (!ungraded && !reference) saveProgress(before, next);
    } catch {
      setError("本次成绩未能保存，请检查存储空间。");
    }
    save({
      ...s,
      result: {
        score,
        total,
        elapsed: Math.max(0, Math.round((at - s.start) / 1000)),
      },
    });
  }
  useEffect(() => {
    if (!session || session.result) return;
    const update = () => {
      const t = Date.now();
      tick(t);
      if (session.end && t >= session.end) finish(session);
    };
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [session]);
  if (!qs.length) return <p>本篇暂无可靠答案，仅开放精读。</p>;
  const seconds = session
    ? Math.max(
        0,
        Math.ceil(
          (session.end ? session.end - now : now - session.start) / 1000,
        ),
      )
    : 0;
  return (
    <section className="reading-training">
      {!session && (
        <>
          <label>
            本篇训练　
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
            >
              {[...new Set([0, 1, 3, 5, qs.length * 3, 10, 15, 20])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {m ? m + " 分钟" : "不限时"}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="primary"
            onClick={() => {
              submitted.current = false;
              const start = Date.now();
              tick(start);
              save({
                start,
                end: minutes ? start + minutes * 60000 : 0,
                choices: {},
              });
              expand();
            }}
          >
            开始作答
          </button>
          <small>{ungraded ? "本场答案有冲突，交卷仅回看选项和存疑词句，不判分。"
            : reference ? "仅与补证参考答案比对，不计入复习记录。"
            : "限时结束自动交卷，未答计错。按篇记录成绩与复习时间。"}</small>
        </>
      )}
      {running && (
        <>
          <strong>
            {session.end ? "剩余" : "已用"} {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")} · 已答{" "}
            {Object.keys(session.choices).length}/{qs.length}
          </strong>
          {qs.map((q) => (
            <div className="training-row" key={q.number}>
              <button
                onClick={() => {
                  expand();
                  requestAnimationFrame(() =>
                    document
                      .getElementById("question-" + q.number)
                      ?.scrollIntoView({ block: "center" }),
                  );
                }}
              >
                第 {q.number} 题 ↑
              </button>
              {q.options.map((_, i) => (
                <button
                  key={i}
                  aria-label={q.number + " 选 " + "ABCD"[i]}
                  aria-pressed={session.choices[q.number] === i + 1}
                  onClick={() => {
                    if (session.end && Date.now() >= session.end)
                      return finish(session);
                    save({
                      ...session,
                      choices: { ...session.choices, [q.number]: i + 1 },
                    });
                  }}
                >
                  {"ABCD"[i]}
                </button>
              ))}
            </div>
          ))}
          <button className="primary" onClick={() => finish(session)}>
            {ungraded ? "交卷并复盘" : reference ? "交卷并对照参考答案" : "交卷并判分"}
          </button>
        </>
      )}
      {session && (
        <div className="timed-marks">
          {running && selection && (
            <button type="button" className="timed-save" onMouseDown={e=>e.preventDefault()} onClick={()=>{
              if (session.end && Date.now() >= session.end) return finish(session);
              if (!labelFor(article,selection)) {
                setError("请在同一段、题干或选项中划选。");
                return;
              }
              if (!marks.some(m=>m.start===selection.start && m.end===selection.end)) {
                setError("");
                save({...session,marks:[...marks,selection]});
              }
              window.getSelection()?.removeAllRanges();
              setSelection(null);
            }}>标记存疑 · {selection.text.slice(0,18)}</button>
          )}
          <details open={!!session.result && !!marks.length}>
            <summary>{running ? '存疑词句' : '词句复盘'} · {marks.length} 处</summary>
            {marks.map((mark,i)=>{
              const label = labelFor(article,mark);
              return <div key={i}>
                <button disabled={!label} onClick={()=>locate(mark)}>
                  {label || "原文已变动，保留原标记"}　<span lang="ja">{mark.text}</span>
                </button>
                {running && <button onClick={()=>save({...session,marks:marks.filter((_,j)=>j!==i)})}>取消标记</button>}
              </div>;
            })}
          </details>
          {running && <small>划选正文、题干或选项标记存疑。交卷后点标记回看原句。</small>}
        </div>
      )}
      {session?.result && (
        <>
          <strong role="status">
            {ungraded ? "已交卷 · 不判分" : (reference ? "参考结果 " : "答对 ") + session.result.score + "/" + session.result.total} · 用时{" "}
            {session.result.elapsed} 秒
          </strong>
          {ungraded ? qs.map((q) => {
            const choice = session.choices[q.number];
            return <p key={q.number}>{q.number}．{choice ? "你的选择 " + "ABCD"[choice - 1] + "　" + q.options[choice - 1] : "未作答"}</p>;
          }) : qs.map((q) => (
            <Feedback
              key={q.number}
              article={article}
              q={q}
              choice={session.choices[q.number]}
              locate={locate}
            />
          ))}
          <button onClick={() => save(null)}>重新练习</button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {session?.result && article.id === "jlpt-n2-2011-12-reading-01" && (
        <small>第 55 题沿用校正版答案 A，配套答案表为 C，两者存在分歧。</small>
      )}
      {!running && !ungraded && (
        <details className="quiz-note">
          <summary>核对参考答案</summary>
          {!session && article.id === "jlpt-n2-2011-12-reading-01" && <small>本题校正版与配套答案表存在分歧。校正版 A，配套答案表 C。</small>}
          {qs.map((q) => (
            <p key={q.number}>
              {q.number}．{"ABCD"[q.answer! - 1]}　{q.options[q.answer! - 1]}
            </p>
          ))}
          {article.notes?.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </details>
      )}
    </section>
  );
}
