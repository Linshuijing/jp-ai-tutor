import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  LETTERS,
  QUIZ_BATCH,
  buildQueue,
  loadQbank,
  optionView,
  quizPreview,
  quizStats,
  wrongIds,
  type Qbank,
  type QuizFilter,
  type QuizItem,
  type QuizMode,
  type QuizRecord,
} from "../lib/qbank";
import {
  clearWrongRecords,
  loadQuizRecords,
  quizStorageOk,
  recordAnswer,
  resetQuizRecords,
  subscribeQuiz,
} from "../lib/quizStore";
import {
  buildNoteQueue,
  generateDifficultNoteQuestions,
  generatePendingNoteQuestions,
  getNoteGeneration,
  loadNoteQuiz,
  noteQuizStorageOk,
  rateQuestion,
  appendNoteQuestions,
  requestNoteQuizExplanations,
  requestNoteQuestions,
  saveNoteQuizExplanations,
  setNoteMastered,
  subscribeNoteGeneration,
  subscribeNoteQuiz,
  toQuizItem,
  type NoteQuizBank,
  type NoteQuizMode,
} from "../lib/noteQuiz";
import { BOOKS, listNotes, subscribeNotebook, type BookKey, type Note } from "../lib/notebook";
import { activeNoteMastery, batchNoteQuizInputs, noteKey, pendingNotes } from "../../shared/note-quiz.mjs";
import type { PointTerm } from "../lib/points";


type TypeFilter = "all" | QuizItem["type"];
type SectionFilter = "all" | number;
/** 刷题范围：题库三种模式 + AI 笔记题（新题 / 错题） */
type DrillMode = QuizMode | NoteQuizMode;

/** 一轮刷题会话：队列、当前位置与判分状态 */
interface Session {
  queue: string[];
  i: number;
  sel: number;
  judged: boolean;
  n: number;
  ok: number;
  ng: number;
  missed: string[];
  /** 本轮选项乱序的种子：同一轮稳定，换一轮换顺序，避免记住「答案在第几个」 */
  seed: number;
  /** 本轮范围说明，如「顺序 · 例句挖空」 */
  label: string;
}


interface Summary {
  n: number;
  ok: number;
  ng: number;
  skipped: number;
  missed: string[];
}


interface Props {
  /** 从考点地图/考点提示带进来的考点：只刷这个考点的题 */
  focusPoint: PointTerm | null;
  onClearFocus: () => void;
  /** 打开考点地图并定位到某考点 */
  onOpenPoint: (id: string) => void;
  /** 考点 id → 名称（题库里反查到的考点要显示名字） */
  pointName: (id: string) => string;
}


const MODE_LABEL: Record<DrillMode, string> = {
  seq: "顺序",
  rand: "随机",
  wrong: "错题重练",
  notesfresh: "未刷笔记题",
  notesdone: "已刷笔记题",
  noteswrong: "笔记错题重刷",
};

const formatResumeTime = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function isNoteMode(mode: DrillMode): mode is NoteQuizMode {
  return mode === "notesfresh" || mode === "notesdone" || mode === "noteswrong";
}

function newSession(queue: string[], label: string): Session {
  return { queue, label, i: 0, sel: -1, judged: false, n: 0, ok: 0, ng: 0, missed: [], seed: newSeed() };
}

/* 键盘选项位：左手 WASD 对应 A/B/C/D，数字 1—4 同效；输入法开启时 e.key 会变成 Process，用 e.code 兜底 */
const WASD_KEY: Record<string, number> = { w: 0, a: 1, s: 2, d: 3 };
const WASD_CODE: Record<string, number> = { keyw: 0, keya: 1, keys: 2, keyd: 3 };

function pickIndex(event: KeyboardEvent): number {
  const key = String(event.key ?? "").toLowerCase();
  if (Object.prototype.hasOwnProperty.call(WASD_KEY, key)) return WASD_KEY[key];
  if (key.length === 1 && key >= "1" && key <= "9") return Number(key) - 1;
  const code = String(event.code ?? "").toLowerCase();
  if (Object.prototype.hasOwnProperty.call(WASD_CODE, code)) return WASD_CODE[code];
  return -1;
}

/** 每轮一个新种子：让选项顺序换一轮就变，同一轮内保持稳定 */
function newSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

/** 回车 / 空格：已选则提交，已判定则下一题；→ 才是跳过本题 */
function isConfirmKey(event: KeyboardEvent): boolean {
  return event.key === "Enter" || event.code === "Enter";
}

/** 空格与回车同义（提交 / 下一题）；跳过本题只用 → */
function isSkipKey(event: KeyboardEvent): boolean {
  return event.code === "Space" || event.key === " " || event.key === "Spacebar";
}


/** 题面里的挖空「＿＿＿」画成空线，〖目标〗加亮 */
function Marked({ text }: { text: string }) {
  const parts = text.split(/(＿{2,}|〖[^〗]*〗)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (/^＿{2,}$/.test(part)) return <span key={i} className="drill-gap" aria-label="空格" />;
        if (part.startsWith("〖")) return <mark key={i} className="drill-target">{part.slice(1, -1)}</mark>;
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}


/** 补全后的原句：答案加粗 */
function FullSentence({ text, answer }: { text: string; answer: string }) {
  if (!answer || !text.includes(answer)) return <span className="jp">{text}</span>;
  return (
    <span className="jp">
      {text.split(answer).map((chunk, i) => (
        <Fragment key={i}>
          {i > 0 && <b className="drill-fill">{answer}</b>}
          {chunk}
        </Fragment>
      ))}
    </span>
  );
}


export default function QuizView({ focusPoint, onClearFocus, onOpenPoint, pointName }: Props) {
  const [bank, setBank] = useState<Qbank | null>(null);
  const [failed, setFailed] = useState(false);
  const [records, setRecords] = useState<Record<string, QuizRecord>>({});
  const [storageOk, setStorageOk] = useState(true);
  const [mode, setMode] = useState<DrillMode>("seq");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [sectionFilter, setSectionFilter] = useState<SectionFilter>("all");
  const [session, setSession] = useState<Session | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [wrongOpen, setWrongOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteBank, setNoteBank] = useState<NoteQuizBank>(loadNoteQuiz);
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteBook, setNoteBook] = useState<BookKey | "all">("all");
  const [now, setNow] = useState(Date.now);
  const [explanationBusy, setExplanationBusy] = useState(false);
  const [explanationStatus, setExplanationStatus] = useState("");
  const generation = useSyncExternalStore(subscribeNoteGeneration, getNoteGeneration);
  const { questions: noteQuestions, ratings, mastery, used } = noteBank;
  /** 单题「重出」时禁用按钮，避免连点 */
  const [regenerating, setRegenerating] = useState(false);
  const [regenText, setRegenText] = useState<string | null>(null);

  /** 键盘与判分都要读「此刻」的会话，用 ref 镜像一份，避免闭包拿到旧状态 */
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  useEffect(() => {
    let cancelled = false;
    loadQbank().then((data) => {
      if (cancelled) return;
      if (data) setBank(data);
      else setFailed(true);
    });
    setRecords(loadQuizRecords());
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => subscribeQuiz(() => {
    setRecords(loadQuizRecords());
    setStorageOk(quizStorageOk);
  }), []);

  // 笔记题：题目、「已出题笔记」与评分都在 localStorage；笔记本身在 IndexedDB
  useEffect(() => {
    const sync = () => setNoteBank(loadNoteQuiz());
    sync();
    return subscribeNoteQuiz(sync);
  }, []);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      listNotes()
        .then((list) => {
          if (alive) setNotes(list);
        })
        .catch(() => {
          /* 笔记本不可用时不影响题库练习 */
        });
    };
    sync();
    const off = subscribeNotebook(sync);
    return () => {
      alive = false;
      off();
    };
  }, []);

  // 换考点或改筛选：正在进行的这一轮不再匹配范围，回到首页
  useEffect(() => {
    setSession(null);
    setSummary(null);
  }, [focusPoint?.id, typeFilter, sectionFilter]);

  const stats = useMemo(() => (bank ? quizStats(bank, records) : null), [bank, records]);
  /** 笔记题按 id 建索引：题干/选项都存在浏览器里，直接转成刷题视图认得的形状 */
  const noteById = useMemo(() => {
    const map = new Map<string, QuizItem>();
    for (const question of noteQuestions) map.set(question.id, toQuizItem(question));
    return map;
  }, [noteQuestions]);
  const noteQuestionById = useMemo(
    () => new Map(noteQuestions.map((question) => [question.id, question])),
    [noteQuestions],
  );
  const notesById = useMemo(() => new Map(notes.map((note) => [note.id, note])), [notes]);
  const activeMastery = useMemo(() => activeNoteMastery(mastery, now), [mastery, now]);
  useEffect(() => {
    setNow(Date.now());
  }, [mastery]);
  useEffect(() => {
    if (!activeMastery.size) return;
    const next = Math.min(...activeMastery.values());
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [activeMastery]);
  const pending = useMemo(() => pendingNotes(notes, used), [notes, used]);
  const pendingCount = pending.filter((note) => !activeMastery.has(note.id)).length;
  const coveredCount = notes.filter((note) => used[noteKey(note)]).length;
  const reviewableNotes = useMemo(
    () => noteQuestions.filter((question) => !activeMastery.has(question.noteId)),
    [activeMastery, noteQuestions],
  );
  const scopedNotes = useMemo(
    () => noteBook === "all" ? reviewableNotes : reviewableNotes.filter(
      (question) => (notesById.get(question.noteId)?.book ?? question.book) === noteBook,
    ),
    [noteBook, notesById, reviewableNotes],
  );
  const scopedDifficultNotes = useMemo(
    () => notes.filter((note) => !activeMastery.has(note.id) && (noteBook === "all" || note.book === noteBook)),
    [activeMastery, noteBook, notes],
  );
  const scopedWrongCount = scopedNotes.filter((question) => records[question.id]?.w).length;
  const scopedFreshCount = scopedNotes.filter((question) => !records[question.id]).length;
  const scopedDoneCount = scopedNotes.filter((question) => Boolean(records[question.id]) && !records[question.id]?.w).length;
  const difficultNoteCount = scopedDifficultNotes.length;
  const explanationPending = noteQuestions.filter((question) => question.explanationVersion !== 2).length;
  const masteredNotes = useMemo(() => {
    const titles = new Map(noteQuestions.map((question) => [question.noteId, question.noteTitle]));
    return [...activeMastery]
      .filter(([id]) => notesById.has(id) || titles.has(id))
      .sort(([, a], [, b]) => a - b)
      .map(([id, until]) => ({ id, until, title: notesById.get(id)?.title || titles.get(id) || "笔记" }));
  }, [activeMastery, noteQuestions, notesById]);
  const wrongList = useMemo(
    () => bank ? wrongIds(bank, records, noteById).filter((id) => {
      const sourceId = noteById.get(id)?.noteId;
      return !sourceId || !activeMastery.has(sourceId);
    }) : [],
    [activeMastery, bank, records, noteById],
  );
  const resolveItem = useCallback(
    (id: string): QuizItem | null => bank?.byId.get(id) ?? noteById.get(id) ?? null,
    [bank, noteById],
  );
  const current: QuizItem | null =
    bank && session && session.i < session.queue.length ? resolveItem(session.queue[session.i]) : null;
  const currentNoteQuestion = current ? noteQuestionById.get(current.id) : undefined;
  /** 选项按会话种子重排后的展示视图（避免答案位置固定） */
  const currentView = current && session ? optionView(current, session.seed) : null;
  const currentNoteId = current?.noteId;
  const currentSourceNote = currentNoteId ? notesById.get(currentNoteId) : undefined;
  const currentMastered = currentNoteId ? activeMastery.has(currentNoteId) : false;
  /** 当前这道笔记题的评分与全部高分题数 */
  const currentRating = current ? (ratings[current.id] ?? 0) : 0;
  const ratedCount = Object.keys(ratings).length;

  const scopeLabel = useCallback(
    (m: DrillMode): string => {
      if (m === "wrong") return MODE_LABEL[m];
      if (isNoteMode(m)) {
        const book = BOOKS.find((entry) => entry.key === noteBook);
        return book ? `${MODE_LABEL[m]} · ${book.label}` : MODE_LABEL[m];
      }
      const type = typeFilter === "all" ? "全部题型" : (bank?.types.find((t) => t.key === typeFilter)?.name ?? "");
      return `${MODE_LABEL[m]} · ${type}`;
    },
    [bank, noteBook, typeFilter],
  );

  const start = useCallback(
    (m: DrillMode) => {
      if (!bank) return;
      if (generation.running && (isNoteMode(m) || m === "wrong")) return;
      setMode(m);
      setSummary(null);
      setRegenText(null);
      // 笔记题走自己的队列（题目不在题库里），其余仍按章节/题型筛题库；
      // 「错题重练」把两类错题合在一起，避免笔记题错题只能从入口单独刷
      const queue =
        isNoteMode(m)
          ? buildNoteQueue(m, scopedNotes, records)
          : m === "wrong"
            ? [
                ...buildQueue(
                  { mode: m, type: typeFilter, section: sectionFilter, pointId: focusPoint?.id ?? null },
                  bank,
                  records,
                ),
                ...buildNoteQueue("noteswrong", reviewableNotes, records),
              ].slice(0, QUIZ_BATCH)
            : buildQueue(
                { mode: m, type: typeFilter, section: sectionFilter, pointId: focusPoint?.id ?? null },
                bank,
                records,
              );
      setSession(newSession(queue, scopeLabel(m)));
    },
    [bank, focusPoint?.id, generation.running, records, reviewableNotes, scopedNotes, scopeLabel, sectionFilter, typeFilter],
  );

  /** 错题本里点一行：单独练这一题（题库题与笔记题都能单独练） */
  const startOne = useCallback(
    (id: string) => {
      const question = resolveItem(id);
      if (!question || (question.noteId && (generation.running || activeMastery.has(question.noteId)))) return;
      setMode(question.noteId ? "noteswrong" : "wrong");
      setWrongOpen(false);
      setSummary(null);
      setRegenText(null);
      setSession(newSession([id], "单题重练"));
    },
    [activeMastery, generation.running, resolveItem],
  );

  const pick = useCallback((index: number) => {
    const s = sessionRef.current;
    if (!s || s.judged) return;
    // 再点一次取消选择
    setSession({ ...s, sel: s.sel === index ? -1 : index });
  }, []);

  const submit = useCallback(() => {
    const s = sessionRef.current;
    if (!s || s.judged || s.sel < 0) return;
    const q = resolveItem(s.queue[s.i]);
    if (!q) return;
    const ok = s.sel === optionView(q, s.seed).correct;
    recordAnswer(q.id, ok);
    setSession({
      ...s,
      judged: true,
      n: s.n + 1,
      ok: s.ok + (ok ? 1 : 0),
      ng: s.ng + (ok ? 0 : 1),
      missed: ok ? s.missed : [...s.missed, q.id],
    });
  }, [resolveItem]);

  const advance = useCallback(() => {
    const s = sessionRef.current;
    if (!s || regenerating) return;
    setRegenText(null);
    const i = s.i + 1;
    const queue = [...s.queue.slice(0, i), ...s.queue.slice(i).filter((id) => {
      const sourceId = noteById.get(id)?.noteId;
      return !sourceId || !activeMastery.has(sourceId);
    })];
    if (i >= queue.length) {
      setSummary({ n: s.n, ok: s.ok, ng: s.ng, skipped: queue.length - s.n, missed: s.missed });
      setSession({ ...s, queue, i, sel: -1, judged: false });
      return;
    }
    setSession({ ...s, queue, i, sel: -1, judged: false });
  }, [activeMastery, noteById, regenerating]);

  const backHome = useCallback(() => {
    setSession(null);
    setSummary(null);
    setRegenText(null);
  }, []);

  // 键盘：WASD/数字选选项，回车或空格提交（已判定则下一题），→ 跳过本题
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (wrongOpen) {
        if (event.key === "Escape") setWrongOpen(false);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("input, textarea, select, [contenteditable]") ||
          (isConfirmKey(event) && target?.closest?.("summary, [data-quiz-native]")) ||
          (isSkipKey(event) && (event.repeat || target?.closest?.("summary, [data-quiz-native]")))) return;
      const s = sessionRef.current;
      if (!s || !current) return;
      if (!s.judged) {
        const index = pickIndex(event);
        if (index >= 0 && index < current.options.length) {
          event.preventDefault();
          pick(index);
          return;
        }
        // 空格与回车同义：已选选项就提交；没选时不做动作，跳过本题交给 →
        if (isConfirmKey(event) || isSkipKey(event)) {
          event.preventDefault();
          if (s.sel >= 0) submit();
          return;
        }
        if (event.key === "ArrowRight") {
          event.preventDefault();
          advance();
        }
      } else if (isConfirmKey(event) || isSkipKey(event) || event.key === "ArrowRight") {
        event.preventDefault();
        advance();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [advance, current, pick, submit, wrongOpen]);

  /** 顶部一次性提示（清空/重置后的反馈） */
  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 2600);
  };

  /** 按新要求补一题，已有题目与作答记录继续保留。 */
  const regenerateCurrent = useCallback(async () => {
    const s = sessionRef.current;
    if (!s || regenerating || generation.running) return;
    const question = resolveItem(s.queue[s.i]);
    if (!question?.noteId || activeMastery.has(question.noteId)) return;
    const source = notesById.get(question.noteId);
    if (!source) {
      setRegenText("找不到来源笔记，这道题无法重出。");
      return;
    }
    setRegenerating(true);
    setRegenText("正在按真题难点补充新题，原题会保留……");
    try {
      const [batch] = batchNoteQuizInputs([source]);
      const avoid = noteQuestions
        .filter((item) => item.noteId === question.noteId)
        .map((item) => [item.stem, item.source || item.jp].filter(Boolean).join("｜"))
        .slice(0, 8);
      let fresh = await requestNoteQuestions(batch, avoid, "difficult");
      if (fresh.length === 0) {
        setRegenText("模型这次没有给出可用题目，可以再点一次。");
        return;
      }
      let result = appendNoteQuestions(source, fresh);
      if (result.added === 0) {
        // 模型仍给出同一道题：把新题也加进避免列表，再要一次
        const stronger = [...avoid, ...fresh.map((item) => [item.stem, item.source || item.jp].filter(Boolean).join("｜"))].slice(0, 10);
        fresh = await requestNoteQuestions(batch, stronger, "difficult");
        if (fresh.length > 0) result = appendNoteQuestions(source, fresh);
      }
      if (fresh.length === 0 || result.added === 0) {
        setRegenText("新题与已有题目重复，可以再点一次。");
        return;
      }
      const bankNow = loadNoteQuiz().questions;
      const next = fresh.find((item) => bankNow.some((entry) => entry.id === item.id));
      if (!next) return;
      setMode("notesfresh");
      setSummary(null);
      setSession(newSession([next.id], "重出题"));
      setRegenText("已换成一道新题。");
    } catch (error) {
      setRegenText(`重出失败（${error instanceof Error ? error.message : String(error)}）`);
    } finally {
      setRegenerating(false);
    }
  }, [activeMastery, generation.running, noteQuestions, notesById, regenerating, resolveItem]);

  const upgradeExplanations = useCallback(async () => {
    if (explanationBusy) return;
    const pending = noteQuestions.filter((question) => question.explanationVersion !== 2);
    if (!pending.length) return;
    setExplanationBusy(true);
    setExplanationStatus("");
    let updated = 0;
    let failed = "";
    const retry: typeof pending = [];
    try {
      for (let start = 0; start < pending.length; start += 3) {
        const batch = pending.slice(start, start + 3);
        setExplanationStatus(`正在完善解析 · 第 ${Math.floor(start / 3) + 1} / ${Math.ceil(pending.length / 3)} 批`);
        try {
          const explanations = await requestNoteQuizExplanations(batch, notesById);
          updated += saveNoteQuizExplanations(explanations);
          const completed = new Set(explanations.map((item) => item.id));
          retry.push(...batch.filter((question) => !completed.has(question.id)));
        } catch (error) {
          failed = error instanceof Error ? error.message : String(error);
          retry.push(...batch);
        }
      }
      for (const [index, question] of retry.entries()) {
        setExplanationStatus(`正在逐题重试解析 · ${index + 1} / ${retry.length}`);
        try {
          updated += saveNoteQuizExplanations(await requestNoteQuizExplanations([question], notesById));
        } catch (error) {
          failed = error instanceof Error ? error.message : String(error);
        }
      }
    } finally {
      const remaining = loadNoteQuiz().questions.filter((question) => question.explanationVersion !== 2).length;
      setExplanationBusy(false);
      setExplanationStatus(`已完善 ${updated} 道题的解析${remaining ? `，还有 ${remaining} 道待完善` : "，全部完成"}${failed ? `。${failed}` : "。可再次点击继续"}`);
    }
  }, [explanationBusy, noteQuestions, notesById]);

  if (failed) {
    return (
      <section className="drill">
        <div className="error-box">题库加载失败：请刷新重试（接口 /api/qbank 未返回数据）。</div>
      </section>
    );
  }

  if (!bank || !stats) {
    return <div className="empty-years">正在加载题库……</div>;
  }

  const focusIds = focusPoint ? (bank.byPoint[focusPoint.id] ?? []) : [];
  const noteRound = isNoteMode(mode);
  const roundMissed = summary?.missed.filter((id) => {
    const sourceId = noteById.get(id)?.noteId;
    return sourceId && !activeMastery.has(sourceId) && records[id]?.w;
  }) ?? [];
  const scopeCount = focusPoint
    ? focusIds.length
    : bank.items.filter(
        (q) =>
          (sectionFilter === "all" || q.sec === sectionFilter) &&
          (typeFilter === "all" || q.type === typeFilter),
      ).length;

  return (
    <section className="drill" data-testid="quiz-view">
      <header className="drill-head">
        <div className="drill-head-text">
          <span className="kicker">选择题刷题</span>
          <h2>{focusPoint ? `考点练习 · ${focusPoint.name}` : "按考点巩固的选择题"}</h2>
        </div>
        <div className="drill-stats" data-testid="drill-stats">
          <span>
            题库 <b>{stats.total}</b>
          </span>
          <span>
            已练 <b>{stats.covered}</b>
          </span>
          <span>
            正确率 <b>{stats.rate}%</b>
          </span>
          <button type="button" className="drill-wb-btn" onClick={() => setWrongOpen(true)} data-testid="drill-wrong-open">
            错题本 <b>{wrongList.length}</b>
          </button>
        </div>
      </header>

      {notice && (
        <div className="selection-hint" role="status">
          {notice}
        </div>
      )}
      {!storageOk && (
        <div className="selection-hint" role="status">
          当前浏览器无法保存刷题记录，本次答题只在页面内有效。
        </div>
      )}

      {focusPoint && (
        <div className="drill-focus" data-testid="drill-focus">
          <span>
            正在练考点「{focusPoint.name}」· 可刷 <b>{focusIds.length}</b> 题
          </span>
          <button type="button" className="btn" onClick={() => onOpenPoint(focusPoint.id)}>
            看考点分布
          </button>
          <button type="button" className="btn" onClick={onClearFocus} data-testid="drill-focus-clear">
            回到全部题库
          </button>
        </div>
      )}

      {summary && !current && (
        <div className="drill-card drill-sum" data-testid="drill-summary">
          <h3 className="drill-title">这一轮完成</h3>
          <div className="drill-nums">
            <div>
              <b>{summary.n}</b>
              <span>答题</span>
            </div>
            <div className="ok">
              <b>{summary.ok}</b>
              <span>答对</span>
            </div>
            <div className={summary.ng ? "no" : ""}>
              <b>{summary.ng}</b>
              <span>答错</span>
            </div>
            <div>
              <b>{summary.n ? Math.round((summary.ok / summary.n) * 100) : 0}%</b>
              <span>正确率</span>
            </div>
            <div>
              <b>{summary.skipped}</b>
              <span>跳过</span>
            </div>
          </div>
          <p className="drill-line">
            {noteRound
              ? `${session?.label} · 当前范围可练 ${scopedNotes.length} 题`
              : `题库已练 ${stats.covered} / ${stats.total} 题 · 总正确率 ${stats.rate}% · 错题 ${stats.wrong} 题`}
          </p>
          <div className="drill-actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => start(mode)}
              disabled={noteRound
                ? generation.running || (mode === "noteswrong" ? scopedWrongCount : scopedNotes.length) === 0
                : mode === "wrong" ? generation.running || !wrongList.length : scopeCount === 0}
            >
              继续下一批
            </button>
            {noteRound ? (
              <button
                type="button"
                className="btn"
                disabled={generation.running || !roundMissed.length}
                onClick={() => {
                  setSummary(null);
                  setSession(newSession(roundMissed, "本轮笔记错题"));
                }}
              >
                重练本轮错题（{roundMissed.length}）
              </button>
            ) : (
              <button type="button" className="btn" onClick={() => start("wrong")} disabled={generation.running || !wrongList.length}>
                错题重练
              </button>
            )}
            <button type="button" className="btn" onClick={backHome}>
              回到首页
            </button>
          </div>
        </div>
      )}

      {!summary && session && session.queue.length === 0 && (
        <div className="drill-card drill-empty">
          <h3 className="drill-title">{session.label === MODE_LABEL.wrong ? "当前没有错题" : "这个范围暂时没有题"}</h3>
          <p className="drill-line">
            {session.label === MODE_LABEL.wrong
              ? "错题都清空了，继续顺序或随机练习吧。"
              : focusPoint
                ? "这个考点在题库里没有对应的选择题，去考点地图看它的真题分布，或换个考点。"
                : "换一个章节或题型，再重新开始。"}
          </p>
          <div className="drill-actions">
            {session.label === MODE_LABEL.wrong && (
              <button type="button" className="btn primary" onClick={() => start("seq")}>
                顺序练习
              </button>
            )}
            <button type="button" className="btn" onClick={backHome}>
              回到首页
            </button>
          </div>
        </div>
      )}

      {current && (
        <div className="drill-card" data-testid="drill-card">
          <div className="drill-qhead">
            <span className="badge">{current.typeName}</span>
            <span className="badge drill-sec">{current.secName}</span>
            {current.noteTitle && (current.type !== "note" || session!.judged) && (
              <span className="badge drill-nq-src" title={`来自笔记：${current.noteTitle}`}>
                笔记 · {current.noteTitle}
              </span>
            )}
            {currentRating === 1 && <span className="badge drill-rated">★ 高分题</span>}
            {current.type === "note" && (
              <button
                type="button"
                className="drill-regen"
                onClick={regenerateCurrent}
                disabled={regenerating || generation.running || currentMastered}
                data-quiz-native
                title="用这条笔记重新生成一道不同的题，替换当前题目"
                data-testid="drill-regen"
              >
                {regenerating ? "重出中…" : "重出这道题"}
              </button>
            )}
            {bank.pointsOf.get(current.id)?.map((id) => (
              <button key={id} type="button" className="drill-point-link" onClick={() => onOpenPoint(id)} title="在考点地图里查看这个考点">
                考点：{pointName(id)} ↗
              </button>
            ))}
            <span className="drill-no">
              第 {session!.i + 1} / {session!.queue.length} 题
            </span>
          </div>
          <div className="drill-progress" aria-hidden="true">
            <i style={{ width: `${Math.round((session!.i / Math.max(1, session!.queue.length)) * 100)}%` }} />
          </div>
          {regenText && <p className="drill-nq-status" role="status">{regenText}</p>}
          {current.stem && (
            <p className="drill-stem">
              <Marked text={current.stem} />
            </p>
          )}
          {current.jp && (
            <p className="drill-jp jp" lang="ja">
              <Marked text={current.jp} />
            </p>
          )}
          {current.sourceZh && <p className="drill-stem" lang="zh-CN">{current.sourceZh}</p>}
          {current.cn && current.type !== "note" && <div className="drill-cn">{current.cn}</div>}
          <div className="drill-opts" data-testid="drill-options">
            {currentView!.options.map((option, i) => {
              let cls = "drill-opt";
              if (session!.judged) {
                if (i === currentView!.correct) cls += " correct";
                else if (i === session!.sel) cls += " wrong";
                else cls += " dim";
              } else if (i === session!.sel) {
                cls += " picked";
              }
              return (
                <button
                  key={i}
                  type="button"
                  className={cls}
                  disabled={session!.judged}
                  aria-pressed={i === session!.sel}
                  onClick={() => pick(i)}
                  data-testid={`drill-opt-${i}`}
                >
                  <span className="drill-key">{LETTERS[i] ?? String(i + 1)}</span>
                  <span className={current.optionLang ? undefined : "jp"} lang={current.optionLang}>{option}</span>
                  {session!.judged && i === currentView!.correct && <span className="drill-mark">✓</span>}
                  {session!.judged && i === session!.sel && i !== currentView!.correct && <span className="drill-mark">✗</span>}
                </button>
              );
            })}
          </div>
          {session!.judged ? (
            <div className="drill-feedback" data-testid="drill-feedback">
              <div className={`drill-verdict ${session!.sel === currentView!.correct ? "ok" : "no"}`}>
                {session!.sel === currentView!.correct ? "✓ 回答正确" : "✗ 回答错误"}
              </div>
              <div className="drill-ans">
                正确答案：<b>{LETTERS[currentView!.correct]}. {current.ansText}</b>
                {session!.sel !== currentView!.correct && (
                  <>
                    {" "}
                    · 你选的是 <b>{LETTERS[session!.sel]}</b>
                  </>
                )}
              </div>
              {current.cn && current.type === "note" && <div className="drill-cn">{current.cn}</div>}
              {current.explain && (
                <div className="drill-explain">
                  <span className="drill-explain-tag">解析</span>
                  {current.explain}
                </div>
              )}
              {current.full && current.full !== current.jp && (
                <div className="drill-full">
                  原句：<FullSentence text={current.full} answer={current.ansText} />
                </div>
              )}
              {current.type === "note" ? (
                <>
                  {currentNoteQuestion?.sourceRef && (
                    <details className="drill-nq-source" key={`${current.id}-exam-source`}>
                      <summary>
                        {currentNoteQuestion.sourceRef.relation === "quoted" ? "本题引用的真题原句" : "本题参考的真题原句"}
                      </summary>
                      <p className="drill-nq-source-title">
                        {currentNoteQuestion.sourceRef.year} 年 · {currentNoteQuestion.sourceRef.title}
                      </p>
                      <p className="note-body">{currentNoteQuestion.sourceRef.text}</p>
                    </details>
                  )}
                  {currentSourceNote && (
                    <details className="drill-nq-source" key={current.id}>
                      <summary>回看来源笔记</summary>
                      <p className="drill-nq-source-title">{currentSourceNote.title}</p>
                      {(currentSourceNote.body || currentSourceNote.source?.text) &&
                        <p className="note-body">{currentSourceNote.body || currentSourceNote.source?.text}</p>}
                    </details>
                  )}
                  <div className="drill-rate" data-testid="drill-rate">
                    <span className="drill-rate-label">这道题出得好吗？</span>
                    <button
                      type="button"
                      className={`btn ${currentRating ? "primary" : ""}`}
                      onClick={() => {
                        rateQuestion(current.id, 1);
                        advance();
                      }}
                      disabled={regenerating}
                      data-testid="drill-rate-good"
                    >
                      ★ 高分
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={advance}
                      disabled={regenerating}
                      data-testid="drill-rate-skip"
                    >
                      不打分
                    </button>
                    <span className="drill-rate-hint">空格 = 不打分，进入下一题</span>
                  </div>
                  <div className="drill-actions">
                    {currentNoteId && (session!.sel === currentView!.correct || currentMastered) && (
                      <button
                        type="button"
                        className="btn"
                        disabled={regenerating}
                        onClick={() => setNoteMastered(currentNoteId, !currentMastered)}
                        data-quiz-native
                      >
                        {currentMastered ? "已掌握 · 恢复练习" : "标记已掌握 · 3 天后再练"}
                      </button>
                    )}
                    <button type="button" className="btn quiet" onClick={backHome} disabled={regenerating} data-quiz-native>
                      回到首页
                    </button>
                  </div>
                </>
              ) : (
                <div className="drill-actions">
                  <button type="button" className="btn primary" onClick={advance} data-testid="drill-next">
                    {session!.i + 1 >= session!.queue.length ? "完成本轮" : "下一题"}
                  </button>
                  <button type="button" className="btn" onClick={backHome}>
                    回到首页
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="drill-actions">
              <button
                type="button"
                className="btn primary"
                disabled={session!.sel < 0 || regenerating}
                onClick={submit}
                data-testid="drill-submit"
              >
                提交答案
              </button>
              <button type="button" className="btn" onClick={advance} disabled={regenerating} data-testid="drill-skip">
                跳过
              </button>
            </div>
          )}
          <p className="drill-keyhint">
            键盘：<kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> 或 <kbd>1</kbd>–<kbd>4</kbd> 选选项 · <kbd>Enter</kbd>/<kbd>空格</kbd> 提交或下一题 · <kbd>→</kbd> 跳过本题
          </p>
        </div>
      )}

      {!summary && !session && (
        <div className="drill-card drill-start" data-testid="drill-start">
          <h3 className="drill-title">选择题练习</h3>
          <p className="drill-line">
            题库共 <b>{stats.total}</b> 题 · {bank.types.length} 种题型 · {bank.sections.length} 个章节。已练{" "}
            <b>{stats.covered}</b> 题，累计作答 <b>{stats.answered}</b> 次，正确率 <b>{stats.rate}%</b>
            {stats.wrong ? (
              <>
                ，错题 <b>{stats.wrong}</b> 题
              </>
            ) : null}
            。
          </p>
          <div className="drill-actions">
            <button type="button" className="btn primary" onClick={() => start("seq")} disabled={scopeCount === 0} data-testid="drill-start-seq">
              顺序练习
            </button>
            <button type="button" className="btn" onClick={() => start("rand")} disabled={scopeCount === 0} data-testid="drill-start-rand">
              随机 {QUIZ_BATCH} 题
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => start("wrong")}
              disabled={generation.running || wrongList.length === 0}
              data-testid="drill-start-wrong"
            >
              错题重练（{wrongList.length}）
            </button>
          </div>

          {!focusPoint && (
            <>
              <div className="drill-filters">
                <label className="drill-filter">
                  题型
                  <select className="picker" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}>
                    <option value="all">全部题型</option>
                    {bank.types.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.name}（{t.count}）
                      </option>
                    ))}
                  </select>
                </label>
                <label className="drill-filter">
                  章节
                  <select
                    className="picker"
                    value={String(sectionFilter)}
                    onChange={(e) => setSectionFilter(e.target.value === "all" ? "all" : Number(e.target.value))}
                  >
                    <option value="all">全部章节</option>
                    {bank.sections.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.name}（{s.count}）
                      </option>
                    ))}
                  </select>
                </label>
                <span className="drill-scope">
                  当前范围 <b>{scopeCount}</b> 题
                </span>
              </div>
              <div className="drill-chips" aria-label="章节题数">
                {bank.sections.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={`drill-chip ${sectionFilter === s.key ? "on" : ""}`}
                    aria-pressed={sectionFilter === s.key}
                    onClick={() => setSectionFilter(sectionFilter === s.key ? "all" : s.key)}
                  >
                    {s.name} <b>{s.count}</b>
                  </button>
                ))}
              </div>
            </>
          )}

          <p className="drill-line drill-note">
            每批 {QUIZ_BATCH} 题，答错自动进错题本，答对一次即移出。语法部分按考研 203 的高频考点重写：
            「同用法例句」题的四个选项都含题干里的助词或语法形式，「用法指认」题的四个选项都是同一个词的不同用法，
            不靠陌生选项凑数。题目为自编，不逐字照搬真题。
            想针对精读里遇到的考点练习，去「考点地图」选一个考点，或划选完型题目看考点提示。
          </p>
          <p className="drill-keyhint">
            键盘：<kbd>W</kbd>
            <kbd>A</kbd>
            <kbd>S</kbd>
            <kbd>D</kbd> 或 <kbd>1</kbd>–<kbd>4</kbd> 选选项 · <kbd>Enter</kbd>/<kbd>空格</kbd> 提交或下一题 · <kbd>→</kbd> 跳过本题
          </p>
        </div>
      )}

      {!summary && !session && (
        <div className="drill-card drill-nq" data-testid="drill-note-quiz">
          <h3 className="drill-title">AI 笔记测试题</h3>
          <p className="drill-line">
            为新加或改过的笔记生成练习，以整句翻译为主。生成时笔记标题与正文会发给已配置的模型。
          </p>
          <div className="drill-nq-stats" data-testid="drill-nq-stats">
            <span>
              笔记 <b>{notes.length}</b>
            </span>
            <span>
              已出题 <b>{coveredCount}</b> 条
            </span>
            <span>
              待出题 <b>{pendingCount}</b> 条
            </span>
            <span>
              笔记题 <b>{noteQuestions.length}</b>
            </span>
            <span>
              高分 <b>{ratedCount}</b>
            </span>
          </div>
          <button
            type="button"
            className="btn primary"
            onClick={() => void generatePendingNoteQuestions(notes)}
            disabled={generation.running || regenerating || pendingCount === 0}
            data-testid="drill-nq-generate"
          >
            {generation.running ? "AI 出题中…" : `生成全部待出题笔记（${pendingCount} 条）`}
          </button>
          <div className="drill-actions drill-nq-practice">
            <button
              type="button"
              className="btn"
              onClick={() => void generateDifficultNoteQuestions(scopedDifficultNotes)}
              disabled={generation.running || regenerating || difficultNoteCount === 0}
              data-testid="drill-nq-difficult"
            >
              {`补充真题难点题（${difficultNoteCount} 条）`}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void upgradeExplanations()}
              disabled={generation.running || regenerating || explanationBusy || explanationPending === 0}
              data-testid="drill-nq-upgrade-explanations"
            >
              {explanationBusy ? "解析完善中…" : `完善存量解析（${explanationPending} 道）`}
            </button>
          </div>
          {explanationStatus && <p className="drill-line drill-note" role="status">{explanationStatus}</p>}
          {generation.message && (
            <div className="drill-nq-status">
              <div role="status" data-testid="drill-nq-status">
                {generation.message}
                {generation.running && <span> · 已生成 {generation.added} 题，覆盖 {generation.covered} 条</span>}
              </div>
              {generation.running && (
                <div className="drill-nq-progress">
                  <progress aria-label="笔记出题进度" value={generation.processed} max={generation.total} />
                  <span>{generation.processed} / {generation.total} 条</span>
                </div>
              )}
            </div>
          )}
          {!noteQuizStorageOk && (
            <p className="drill-line drill-note" role="status">浏览器无法保存笔记题的最新变更，刷新页面会丢失这些变更。</p>
          )}
          {notes.length === 0 && noteQuestions.length === 0 && (
            <p className="drill-line drill-note">先到「笔记本」添加词汇、语法或固定搭配，再回来生成题目。</p>
          )}
          <div className="drill-actions drill-nq-practice">
            <label className="drill-filter">
              练习范围
              <select className="picker" value={noteBook} onChange={(event) => setNoteBook(event.target.value as BookKey | "all")}>
                <option value="all">全部笔记本</option>
                {BOOKS.map((book) => (
                  <option key={book.key} value={book.key}>{book.label}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => start("notesfresh")}
              disabled={generation.running || scopedFreshCount === 0}
              data-testid="drill-nq-fresh"
            >
              未刷（{scopedFreshCount}）
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => start("notesdone")}
              disabled={generation.running || scopedDoneCount === 0}
              data-testid="drill-nq-done"
            >
              已刷（{scopedDoneCount}）
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => start("noteswrong")}
              disabled={generation.running || scopedWrongCount === 0}
              data-testid="drill-nq-wrong"
            >
              笔记错题重刷（{scopedWrongCount}）
            </button>
          </div>
          <details className="drill-nq-mastery">
            <summary>最近已掌握（{masteredNotes.length}）</summary>
            <p className="drill-line drill-note">答对后可标记来源笔记为已掌握，相关题目暂停 3 天，到期自动恢复。</p>
            {masteredNotes.length > 0 && (
              <ul className="drill-nq-mastery-list">
                {masteredNotes.map(({ id, until, title }) => (
                  <li key={id}>
                    <div>
                      <b>{title}</b>
                      <span><time dateTime={new Date(until).toISOString()}>{formatResumeTime.format(until)}</time> 恢复</span>
                    </div>
                    <button type="button" className="btn" onClick={() => setNoteMastered(id, false)}>现在恢复</button>
                  </li>
                ))}
              </ul>
            )}
          </details>
        </div>
      )}

      {wrongOpen && (
        <div
          className="history-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setWrongOpen(false);
          }}
        >
          <div className="history-panel drill-wb" role="dialog" aria-modal="true" aria-label="选择题错题本">
            <header className="history-head">
              <div className="history-head-text">
                <span className="kicker">错题本</span>
                <h2>最近答错的选择题</h2>
                <p>
                  共 {wrongList.length} 题 · 只收最近一次答错的题，答对一次即移出
                </p>
              </div>
              <button className="history-close" onClick={() => setWrongOpen(false)} aria-label="关闭错题本">
                ×
              </button>
            </header>
            <div className="history-body">
              {wrongList.length === 0 ? (
                <div className="history-empty">
                  <p>错题本是空的。</p>
                  <p>答错的题会自动进来；点「错题重练」可以把它们集中刷一遍。</p>
                </div>
              ) : (
                <table className="drill-wb-table">
                  <thead>
                    <tr>
                      <th>题目</th>
                      <th>题型</th>
                      <th>正确答案</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wrongList.map((id) => {
                      const q = resolveItem(id);
                      if (!q) return null;
                      return (
                        <tr key={id} onClick={() => startOne(id)}>
                          <td className="drill-wb-q">
                            <button
                              type="button"
                              className="drill-wb-question"
                              disabled={Boolean(q.noteId && generation.running)}
                              title="单独练这道题"
                            >
                              {quizPreview(q)}
                            </button>
                          </td>
                          <td>{q.typeName}</td>
                          <td className="jp">{q.ansText}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <footer className="history-foot drill-wb-foot">
              <button
                type="button"
                className="btn primary"
                disabled={generation.running || wrongList.length === 0}
                onClick={() => {
                  setWrongOpen(false);
                  start("wrong");
                }}
              >
                开始重练
              </button>
              <button
                type="button"
                className="btn"
                disabled={wrongList.length === 0}
                onClick={() => {
                  clearWrongRecords();
                  flash("已清空错题本，作答统计保留");
                }}
              >
                清空错题本
              </button>
              {confirmReset ? (
                <>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      resetQuizRecords();
                      setConfirmReset(false);
                      flash("刷题记录已重置");
                    }}
                  >
                    确认重置
                  </button>
                  <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
                    取消
                  </button>
                </>
              ) : (
                <button type="button" className="btn" disabled={stats.answered === 0} onClick={() => setConfirmReset(true)}>
                  重置刷题记录
                </button>
              )}
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
