import "./jlpt/passage.css";
import { ReadingTraining } from "./jlpt/ReadingTraining";
import "./platform.css";
import {TrailHeader,season} from "./fuji/TrailHeader";
import {account as trailUser} from "./account/store";
import {Passages,ReadSeal} from "./fuji/Journey";
import "./fuji/site.css";
import "./n2/platform-extension.css";
import {sectionOf,sections,sharedPage,type StudyPage} from "./studyRoutes";
import {Settings,defaultTarget} from "./account/Settings";
import { studyStore } from "./account/store";
import { AccountBar } from "./account/Account";
import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Article, ChatFocus, ExamAnswersData, ExplainResponse, Selection } from "./types";
import {
  bodyLength,
  explainText,
  isWordSelection,
  questionLayout,
  questionsOf,
  quizStart,
} from "./types";
import ResultPanel from "./components/ResultPanel";
import ExamAnswerPanel from "./components/ExamAnswerPanel";
import ExamAnalysis from "./components/ExamAnalysis";
import { buildExamItems, type ExamItem } from "./lib/exam";
import { useExamRecords } from "./lib/useExamRecords";
import ChatDock from "./components/ChatDock";
import HistoryPanel from "./components/HistoryPanel";
import ReportDialog from "./components/ReportDialog";
import PointMap from "./components/PointMap";
import QuizView from "./components/QuizView";
import NotebookView from "./components/NotebookView";
import QuestionPointCard from "./components/QuestionPointCard";
import WordPopover, { type WordCardState } from "./components/WordPopover";
import { CollectEnvContext, type CollectMetaInput } from "./components/collectContext";
import {
  MAX_WORD_CHARS,
  MAX_WORD_TOKENS,
  loadLexicon,
  type Lexicon,
  type LexiconContext,
  type LexiconHit,
} from "./lib/lexicon";
import { findOccurrences, type Occurrence } from "./lib/occurrences";
import {
  bookLabel,
  listNotes,
  mergeNotesByKey,
  notifyNotebook,
  patchNote,
  subscribeNotebook,
  type BookKey,
  type Note,
  type NoteKind,
} from "./lib/notebook";
import { grammarStats, phraseStats, statHits, stampOf, wordStats, type StatContext } from "./lib/noteStats";
import {
  buildPointLookup,
  fetchPointMap,
  fetchQuestionPoints,
  findPointsInText,
  sectionLabel,
  type PointListItem,
  type PointTerm,
  type QuestionPointsPayload,
} from "./lib/points";
import { splitUnderlines } from "./lib/underline";
import { clearExplains, loadExplains, newExplainId, saveExplain, type ExplainRecord } from "./lib/explainStore";
import { buildHistoryEntries, type HistoryEntry } from "./lib/history";
import { articleStatusLabel, articleStatusNotice, articleStatusTone } from "./jlpt/article-status";


type YearKey = string; // "2009"..."2026" | "demo"
type SectionKey = "reading" | "translation" | "cloze";
const Reader = lazy(() => import("./reader/Reader"));
const Fuji = lazy(() => import("./fuji/Fuji"));
const sampleId = "203-2014-reading-04";
const StudyWorkspace = lazy(() => import("./StudyWorkspace"));
const GradedReading = lazy(() => import("./jlpt/GradedReading"));
const LearningCenter = lazy(() => import("./jlpt/LearningCenter"));
const JlptExamPicker = lazy(() => import("./jlpt/JlptExamPicker"));
type ViewKey = StudyPage | "settings" | "read" | "map" | "quiz" | "notes" | "exam" | "analysis" | "203" | "n2" | "jlpt" | "home" | "insights";
const MAX_SELECTION_CHARS = 500;
/** 语法点的形式长度上限：超过这个长度或带句读的标题是句子，不是语法点 */
const MAX_GRAMMAR_CHARS = 16;

const SECTION_LABELS: Record<string, string> = { reading: "阅读", translation: "翻译", cloze: "完型" };

const VIEW_KEYS: ViewKey[] = ["settings","mock","network","library","cards","review","reading","mastery","read", "map", "quiz", "notes", "exam", "analysis", "203", "n2", "jlpt", "home", "insights"];

function isViewKey(value: string | null): value is ViewKey {
  return VIEW_KEYS.includes(value as ViewKey);
}

const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: "reading", label: "阅读" },
  { key: "translation", label: "翻译" },
  { key: "cloze", label: "完型" },
];


/**
 * 正文渲染：段落之间补 "\n\n"，段内按下划线区间切成普通 / <u> 片段。
 * 输出文本与 `paragraphs.join("\n\n")` 逐字一致，选区偏移不受影响。
 */
function renderArticleBody(article: Article) {
  const byParagraph = new Map<number, { start: number; end: number }[]>();
  for (const u of article.underlines ?? []) {
    const list = byParagraph.get(u.p) ?? [];
    list.push({ start: u.start, end: u.end });
    byParagraph.set(u.p, list);
  }
  return article.paragraphs.map((text, pi) => {
    const ranges = byParagraph.get(pi) ?? [];
    const marked = (part: string, base = 0) =>
      splitUnderlines(part, ranges.filter(r => r.start >= base && r.end <= base + part.length)
        .map(r => ({ start: r.start - base, end: r.end - base }))).map((seg, i) =>
          seg.marked ? <u key={i} className="orig-underline">{seg.text}</u> : <Fragment key={i}>{seg.text}</Fragment>);
    const table = article.tables?.find(t => t.p === pi);
    let cursor = 0;
    const content = table ? <span role="table" className="passage-table">
      {text.split("\n").map((row, r) => <Fragment key={r}>{r > 0 && "\n"}<span role="row">
        {row.split("\t").map((cell, c) => {
          const base = cursor;
          cursor += cell.length + 1;
          return <Fragment key={c}>{c > 0 && "\t"}<span role="cell">{marked(cell, base)}</span></Fragment>;
        })}
      </span></Fragment>)}
    </span> : article.annotations?.includes(pi)
      ? <span className="passage-note">{marked(text)}</span> : marked(text);
    return <Fragment key={pi}>{pi > 0 && "\n\n"}{content}</Fragment>;
  });
}


type Phase =
  | { kind: "idle" }
  | { kind: "loading"; selection: Selection }
  | { kind: "success"; response: Extract<ExplainResponse, { analysis: unknown }> }
  | { kind: "error"; code: string; message: string; selection: Selection };


export function App() {
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [examAnswers, setExamAnswers] = useState<ExamAnswersData | null>(null);
  const [examFailed, setExamFailed] = useState(false);
  const examStore = useExamRecords();
  const articles203 = useMemo(() => (articles ?? []).filter((a) => !a.id.startsWith("jlpt-")), [articles]);
  const examItems = useMemo(() => examAnswers ? buildExamItems(articles203, examAnswers) : [], [articles203, examAnswers]);
  const examYears = useMemo(() => [...new Set(examItems.map(item => item.article.year))], [examItems]);
  const [examYear, setExamYear] = useState<number | null>(null);
  const selectedYear = examYear ?? examYears[0];
  const [examTarget, setExamTarget] = useState<{ item: ExamItem; from: ViewKey; scroll: number } | null>(null);
  const [visitedExam, setVisitedExam] = useState(false);
  const [visitedAnalysis, setVisitedAnalysis] = useState(false);
  const [analysisRequest, setAnalysisRequest] = useState(0);
  /** 视图可通过 ?view=map / quiz / notes 直接进入，便于分享链接 */
  const [view, setView] = useState<ViewKey>(() => {
    try {
      const key = new URLSearchParams(window.location.search).get("view");
      if(key==="n2" && location.hash==="#reading")return "reading";
      return isViewKey(key) ? key : defaultTarget()==="203" ? "203" : "home";
    } catch {
      return "read";
    }
  });
  const [track203,setTrack203]=useState(()=>{
    const track=new URLSearchParams(location.search).get("track");
    return track?track==="203":defaultTarget()==="203";
  });
  const shared=sharedPage(view)||view==="settings";
  const [articleId, setArticleId] = useState<string>(() => {
    const id = new URLSearchParams(location.search).get("passage") ?? "";
    return view === "read" && /^jlpt-n[123]-20\d{2}-(07|12)-reading-\d{2}$/.test(id) ? id : sampleId;
  });
  const jlptPassage = view === "read" && articleId.startsWith("jlpt-n");
  const is203=jlptPassage ? false : shared?track203:["203","read","exam","analysis","map","quiz"].includes(view);
  useEffect(()=>{if(!shared)setTrack203(is203)},[shared,is203]);
  const sectionKey=sectionOf(view);
  const active=sectionKey??view;
  /** 刷题视图  /** 刷题视图正在练的考点（从考点地图或考点提示带入） */
  const [quizPoint, setQuizPoint] = useState<PointTerm | null>(null);
  /** 要求考点地图定位到某个考点；nonce 变化才触发，同一个考点可以反复跳回 */
  const [mapRequest, setMapRequest] = useState<{ id: string; nonce: number } | null>(null);
  /** 考点清单（含字面形式与可刷题数）：划词时反查「这属于哪个考点」 */
  const [pointList, setPointList] = useState<PointListItem[]>([]);
  /** 考点数据版本：并进笔记本统计指纹，数据换了能提示「可重算」 */
  const [pointVersion, setPointVersion] = useState(0);
  /** 旧笔记补算进度（null = 空闲） */
  const [backfill, setBackfill] = useState<{ running: boolean; done: number; total: number } | null>(null);
  const [noteTarget,focusNote]=useState<Note>();
  const [notebookCount, setNotebookCount] = useState(0);
  /** 收藏后的全局提示 */
  const [toast, setToast] = useState<string | null>(null);
  /** 带历年句子去问 AI 时预填的问题 */
  const [chatPrefill, setChatPrefill] = useState<{ text: string; nonce: number } | null>(null);
  /** 划到某道题时查到的考点提示 */
  const [questionPoints, setQuestionPoints] = useState<{
    key: string;
    number: number;
    payload: QuestionPointsPayload | null;
    error: string | null;
  } | null>(null);
  /** 用户关掉的考点提示（换一道题后重新出现） */
  const [dismissedQuestion, setDismissedQuestion] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [year, setYear] = useState<YearKey>(jlptPassage ? articleId.slice(8, 12) : "2014");
  const [night,setNight]=useState(()=>localStorage.getItem("fuji.dark")!=="no");
  useEffect(()=>{document.documentElement.classList.toggle("night",night);document.documentElement.dataset.season=season;localStorage.setItem("fuji.dark",night?"yes":"no")},[night]);

  const [classic, setClassic] = useState(false);
  const [section, setSection] = useState<SectionKey>("reading");
  const [training, setTraining] = useState(false);
  const [savedSelection, setSavedSelection] = useState<Selection | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [quizOpen, setQuizOpen] = useState(false);
  const [selectionHint, setSelectionHint] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  /** 同文章内重复跳转时 articleId 不变，用自增计数触发定位 effect */
  const [jumpNonce, setJumpNonce] = useState(0);
  const [chatFocus, setChatFocus] = useState<ChatFocus | null>(null);
  /** 当前文章的讲解记录，与对话记录在面板里合并成一条学习时间线 */
  const [explains, setExplains] = useState<ExplainRecord[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 问题报告弹层 */
  const [reportOpen, setReportOpen] = useState(false);
  /** 记录流版本号：讲解/问答落盘后自增，驱动跨文章汇总重算 */
  const [historyVersion, setHistoryVersion] = useState(0);
  const [modelConfigured, setModelConfigured] = useState<boolean | null>(null);
  const [lexicon, setLexicon] = useState<Lexicon | null>(null);
  const [wordCard, setWordCard] = useState<WordCardState | null>(null);
  /** 「历年出现」展开后卡片钉住：点外部 / 滚页面都不收起，只由 ×、Esc 或再点一次收起 */
  const [wordCardPinned, setWordCardPinned] = useState(false);
  /** 当前选区可查到的词条（决定是否显示「翻译」按钮） */
  const [wordPreview, setWordPreview] = useState<LexiconHit[] | null>(null);
  /** 当前选区里出现的考点（随划词卡片一起保存，重新打开卡片时还要用） */
  const [selectionPoints, setSelectionPoints] = useState<PointTerm[]>([]);
  const [lexiconOn, setLexiconOn] = useState<boolean>(() => {
    try {
      return studyStore.getItem("jp203.lexicon.on") !== "0";
    } catch {
      return true;
    }
  });


  const textRef = useRef<HTMLDivElement | null>(null);  const bodyRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const savedSelectionRef = useRef<Selection | null>(null);
  /**
   * 同步保存最近一次有效选区：点按钮常发生在 200ms 防抖之前，
   * 只看 savedSelection 会把「刚划的新句子」错送到上一个选区（定位漂移）。
   */
  const latestSelectionRef = useRef<{ articleId: string; selection: Selection } | null>(null);
  /** 可讲解文本缓存：selectionchange 触发频繁，避免每次都重新拼正文 */
  const fullTextRef = useRef<{ id: string; text: string } | null>(null);
  /** 钉住状态的事件内读取版本（selectionchange / scroll 回调不在 React 渲染里读 state） */
  const wordCardPinnedRef = useRef(false);
  const articleRef = useRef<Article | null>(null);
  /** 程序化恢复选区时暂时屏蔽划词卡片，避免「讲解本句」后卡片又弹出来 */
  const suppressCardUntilRef = useRef(0);
  /** 最近一次有效选区的视口矩形：选区被点击清空后，仍可用来定位卡片 */
  const selectionRectRef = useRef<WordCardState["rect"] | null>(null);
  /** 提示过「该年份无词表」的年份，避免反复打扰 */
  const hintYearRef = useRef("");
  /** 从学习记录跳转时暂存的讲解，等目标文章渲染完成再展开 */
  const pendingRevealRef = useRef<{ articleId: string; record: ExplainRecord } | null>(null);
  /** 从考点地图跳转时暂存的命中句，等目标文章渲染完成再定位高亮 */
  const pendingJumpRef = useRef<{ articleId: string; selection: Selection } | null>(null);
  /** 考点提示的查询结果缓存（按 文章:题号） */
  const questionCacheRef = useRef(new Map<string, QuestionPointsPayload>());
  const toastTimerRef = useRef<number | null>(null);
  savedSelectionRef.current = savedSelection;
  wordCardPinnedRef.current = wordCardPinned;
  const [load203,enable203]=useState(is203||view==="notes"||view==="jlpt"||view==="read");
  useEffect(()=>{if(is203||view==="notes"||view==="jlpt"||view==="read")enable203(true)},[is203,view]);
  articleRef.current = articles?.find((a) => a.id === articleId) ?? null;


  useEffect(() => {
    let cancelled = false;
    if(!load203)return;
    fetch("/api/articles")
      .then(async (res) => {
        if (!res.ok) throw new Error(`加载文章列表失败（${res.status}）`);
        const data = (await res.json()) as { articles: Article[] };
        if (!cancelled) setArticles(data.articles);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      });
    // 答案数据单独加载：接口缺失时静默降级，不影响正文阅读与划词讲解
    fetch("/api/exam-answers")
      .then(async (res) => (res.ok ? ((await res.json()) as ExamAnswersData) : null))
      .then((data) => {
        if (cancelled) return;
        if (data) setExamAnswers(data);
        else setExamFailed(true);
      })
      .catch(() => {
        if (!cancelled) setExamFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [load203]);


  // 视图写回地址栏（replaceState，不新增历史记录）：刷新与分享都能落到同一个视图
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (shared && is203!==(defaultTarget()==="203")) url.searchParams.set("track",is203?"203":"jlpt");
      else url.searchParams.delete("track");
      if(url.hash==="#reading")url.hash="";
      if (view === "home" && defaultTarget()!=="203") url.searchParams.delete("view");
      else url.searchParams.set("view", view);
      if (view !== "jlpt") url.searchParams.delete("lesson");
      if (jlptPassage) url.searchParams.set("passage", articleId);
      else url.searchParams.delete("passage");
      if (view !== "read" || classic || articleId!==sampleId) url.searchParams.delete("grammar");
      window.history.replaceState(null, "", url);
    } catch {
      // 地址栏不可写时忽略（如沙箱 iframe）
    }
  }, [view,classic,articleId,is203,shared]);


  // 考点清单：划词时反查考点、考点提示里查可刷题数都要用，只拉一次
  useEffect(() => {
    const controller = new AbortController();
    if(!load203)return;
    fetchPointMap(controller.signal)
      .then((payload) => {
        setPointList(payload.sections.flatMap((s) => s.points));
        setPointVersion(payload.version);
      })
      .catch(() => {
        // 清单拿不到时只是少了考点链接，不影响阅读与讲解
      });
    return () => controller.abort();
  }, [load203]);


  // 笔记本计数：工具栏上的入口要显示三个本子合计多少条
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const count = (await listNotes()).length;
      if (!cancelled) setNotebookCount(count);
    };
    void refresh();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () =>
      subscribeNotebook(() => {
        void listNotes().then((list) => setNotebookCount(list.length));
      }),
    [],
  );


  // 探测服务端是否配置了模型，用于对话面板的可用性提示
  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then(async (res) => (res.ok ? ((await res.json()) as { modelConfigured?: boolean }) : null))
      .then((data) => {
        if (!cancelled && data) setModelConfigured(Boolean(data.modelConfigured));
      })
      .catch(() => {
        // 忽略：仅影响提示文案
      });
    return () => {
      cancelled = true;
    };
  }, []);


  // 划词词表：进入页面时拉一次，之后全部本地查表
  useEffect(() => {
    let cancelled = false;
    loadLexicon().then((data) => {
      if (!cancelled) setLexicon(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);


  const byYear = useMemo(() => {
    const map = new Map<YearKey, Article[]>();
    map.set("demo", []);
    for (const a of articles ?? []) {
      if (a.id.startsWith("jlpt-")) continue;
      if (a.isDemo) {
        map.get("demo")!.push(a);
        continue;
      }
      const key = String(a.year);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(a);
    }
    return map;
  }, [articles]);


  const yearKeys = useMemo(
    () => [...byYear.keys()].filter((k) => k !== "demo").sort(),
    [byYear],
  );


  /** 每个年份各题型的篇数，用于题型切换按钮的计数与禁用态 */
  const sectionCounts = useMemo(() => {
    const map = new Map<YearKey, Record<SectionKey, number>>();
    for (const [key, list] of byYear) {
      const counts: Record<SectionKey, number> = { reading: 0, translation: 0, cloze: 0 };
      for (const a of list) {
        if (a.section === "reading" || a.section === "translation" || a.section === "cloze") counts[a.section] += 1;
      }
      map.set(key, counts);
    }
    return map;
  }, [byYear]);


  const yearArticles = useMemo(
    () => (byYear.get(year) ?? []).filter((a) => a.section === section),
    [byYear, year, section],
  );


  const article = useMemo(
    () => articles?.find((a) => a.id === articleId) ?? null,
    [articles, articleId],
  );


  const jlptUnits = useMemo(() => (articles ?? []).filter((a) => Boolean(a.readingKind)), [articles]);


  const articleById = useMemo(() => {
    const map = new Map<string, Article>();
    for (const a of articles ?? []) map.set(a.id, a);
    return map;
  }, [articles]);


  /** 考点字面形式查找表；清单里交叉引用的考点会出现两次，按 id 去重后再查名字与题数 */
  const pointLookup = useMemo(() => buildPointLookup(pointList), [pointList]);
  const pointIndex = useMemo(() => {
    const map = new Map<string, PointListItem>();
    for (const point of pointList) if (!map.has(point.id)) map.set(point.id, point);
    return map;
  }, [pointList]);
  const pointsInText = useCallback((text: string) => findPointsInText(text, pointLookup), [pointLookup]);
  const pointNameOf = useCallback((id: string) => pointIndex.get(id)?.name ?? id, [pointIndex]);
  const quizCountOf = useCallback((id: string) => pointIndex.get(id)?.quizCount ?? 0, [pointIndex]);


  /** 跨文章的学习记录流（讲解 + 提问）：讲解或问答落盘后由 version 触发重算 */
  const historyEntries = useMemo(
    () => buildHistoryEntries(),
    [historyVersion, articleId, explains],
  );


  const historyLabel = useCallback(
    (id: string) => {
      const art = articleById.get(id);
      if (!art) return "文章已下线";
      if (art.isDemo) return "演示文章";
      const section = SECTION_LABELS[art.section] ?? art.section;
      return `${art.year} 年 · ${section} · 第 ${art.passageIndex} 篇`;
    },
    [articleById],
  );


  useEffect(() => {
    if (!articles || articleId) return;
    const first = yearArticles[0];
    if (first) setArticleId(first.id);
  }, [articles, year, articleId, yearArticles]);


  // 讲解记录：随文章切换载入（写入在 requestExplain 成功后）
  useEffect(() => {
    setExplains(articleId ? loadExplains(articleId) : []);
  }, [articleId]);


  // 当前年份没有该题型时：本年还有别的题型就切题型，否则切到第一个有文章的年份
  useEffect(() => {
    if (!articles || year === "demo") return;
    if (yearArticles.length > 0) return;
    const counts = sectionCounts.get(year);
    const fallback = SECTIONS.find((s) => (counts?.[s.key] ?? 0) > 0);
    if (fallback) {
      setSection(fallback.key);
      return;
    }
    if (yearKeys.length > 0) setYear(yearKeys[0]);
  }, [articles, year, yearArticles, sectionCounts, yearKeys]);


  // 切换年份或文章时：终止旧请求、清空选区与结果
  const switchArticle = useCallback((id: string) => {
    setClassic(false);
    abortRef.current?.abort();
    seqRef.current++;
    setArticleId(id);
    setExamTarget(null);
    setSavedSelection(null);
    latestSelectionRef.current = null;
    setPhase({ kind: "idle" });
    setQuizOpen(false);
    setSelectionHint(null);
    setChatFocus(null);
    setWordCard(null);
  }, []);


  const switchYear = useCallback(
    (y: YearKey) => {
      setYear(y);
      const list = byYear.get(y) ?? [];
      const sameSection = list.filter((a) => a.section === section);
      if (sameSection.length > 0) {
        switchArticle(sameSection[0].id);
        return;
      }
      // 该年没有当前题型：回退到该年第一个有内容的题型
      const fallback = SECTIONS.find((s) => list.some((a) => a.section === s.key));
      if (!fallback) return;
      setSection(fallback.key);
      const first = list.find((a) => a.section === fallback.key);
      if (first) switchArticle(first.id);
    },
    [byYear, section, switchArticle],
  );


  const switchSection = useCallback(
    (s: SectionKey) => {
      const list = byYear.get(year) ?? [];
      const first = list.find((a) => a.section === s);
      if (first) {
        if (s === section) return;
        setSection(s);
        switchArticle(first.id);
        return;
      }
      // 当前年份没有这个题型（2009/2010 没有完型）：跳到最近的、有该题型的年份，
      // 否则点了以后正文保持不变，看起来像「文章没了」
      const yearsWith = yearKeys.filter((y) => (byYear.get(y) ?? []).some((a) => a.section === s));
      if (yearsWith.length === 0) return;
      const target = yearsWith.find((y) => y >= year) ?? yearsWith[0];
      setSection(s);
      setYear(target);
      const art = (byYear.get(target) ?? []).find((a) => a.section === s);
      if (art) switchArticle(art.id);
    },
    [byYear, year, yearKeys, section, switchArticle],
  );


  /**
   * 把 DOM 端点换算成「可讲解文本」中的 UTF-16 偏移。
   * 正文是单一文本节点，用前缀长度；题目区靠每个片段的 data-base。
   */
  const offsetAt = useCallback((node: Node, offset: number, bias: "start" | "end"): number | null => {
    const bodyEl = bodyRef.current;
    if (!bodyEl) return null;

    if (bodyEl.contains(node)) {
      const pre = document.createRange();
      pre.selectNodeContents(bodyEl);
      try {
        pre.setEnd(node, offset);
      } catch {
        return null;
      }
      return pre.toString().length;
    }

    // 题目区：每个可选中片段带 data-base。
    // 端点可能是文本节点，也可能是片段元素本身（双击/三击或 selectNodeContents）。
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null);
    const holder = element?.closest<HTMLElement>("[data-base]") ?? null;
    if (holder) {
      const base = Number(holder.dataset.base);
      if (!Number.isFinite(base)) return null;
      if (node.nodeType === Node.TEXT_NODE) return base + offset;
      return base + (offset <= 0 ? 0 : (holder.textContent?.length ?? 0));
    }

    // 端点落在容器元素上（如整块选中）：取就近的片段边界
    if (!element) return null;
    const frags = Array.from(element.querySelectorAll<HTMLElement>("[data-base]"));
    if (frags.length === 0) return null;
    const pick = bias === "start" ? frags[0] : frags[frags.length - 1];
    const base = Number(pick.dataset.base);
    if (!Number.isFinite(base)) return null;
    return bias === "start" ? base : base + (pick.textContent?.length ?? 0);
  }, []);


  /** 从当前浏览器选区计算可讲解文本上的 UTF-16 偏移 */
  const readSelection = useCallback((): Selection | null => {
    const el = textRef.current;
    const art = articleRef.current;
    if (!el || !art) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return null;
    if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) {
      return null; // 容器外选区
    }
    const start = offsetAt(range.startContainer, range.startOffset, "start");
    const end = offsetAt(range.endContainer, range.endOffset, "end");
    if (start === null || end === null) return null;

    const full = fullTextRef.current?.id === art.id ? fullTextRef.current.text : explainText(art);
    if (fullTextRef.current?.id !== art.id) fullTextRef.current = { id: art.id, text: full };
    if (start < 0 || end > full.length || end <= start) return null;
    const text = full.slice(start, end);
    if (text.trim().length === 0) return null; // 纯空白
    if (text.length > MAX_SELECTION_CHARS) {
      setSelectionHint(`选区过长（${text.length} 字，最多 ${MAX_SELECTION_CHARS} 字），请分句划选。`);
      return null;
    }
    return { text, start, end };
  }, [offsetAt]);


  /**
   * 点击时取「此刻」的选区：优先读浏览器当前选区，读不到（点按钮会清空选区）
   * 再用 selectionchange 同步存下的最近一次有效选区，最后才退回防抖状态。
   */
  const selectionNow = useCallback((): Selection | null => {
    const fresh = readSelection();
    if (fresh) return fresh;
    const art = articleRef.current;
    const cached = latestSelectionRef.current;
    if (cached && art && cached.articleId === art.id) return cached.selection;
    return savedSelectionRef.current;
  }, [readSelection]);


  /** 浏览器选区的视口矩形（取最后一行，卡片贴在划词结束处） */
  const currentSelectionRect = useCallback((): WordCardState["rect"] | null => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (range.collapsed) return null;
    const rects = range.getClientRects();
    const rect = rects.length > 0 ? rects[rects.length - 1] : range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return null;
    return {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };
  }, []);


  /**
   * 选区两侧的同句上下文（各≤12 字）。划词时经常少选开头一个假名，例如真题里的
   * 「はこばれる」被划成「こばれる」；把前文交给词表做跨边界匹配才能命中「はこば」。
   * 遇到标点就截断，避免把相邻句子的词拉进卡片。
   */
  const lexContextOf = useCallback((art: Article, s: Selection): LexiconContext => {
    const full = explainText(art);
    const WINDOW = 12;
    const BREAK = /[。．！!？?、，,；;：:\n]/;
    let left = Math.max(0, s.start - WINDOW);
    const before = full.slice(left, s.start);
    for (let i = before.length - 1; i >= 0; i -= 1) {
      if (BREAK.test(before[i])) {
        left += i + 1;
        break;
      }
    }
    let right = Math.min(full.length, s.end + WINDOW);
    const after = full.slice(s.end, right);
    const cut = after.search(BREAK);
    if (cut >= 0) right = s.end + cut;
    return { before: full.slice(left, s.start), after: full.slice(s.end, right) };
  }, []);

  /**
   * 选区能否直接查词：短选区（≤24 字、≤4 个词形）返回词表命中，否则返回 null。
   * 长选区交给「讲解本句」；命中全部未收录时也不弹卡片，避免无信息干扰。
   */
  const resolveHits = useCallback(
    (s: Selection): LexiconHit[] | null => {
      const art = articleRef.current;
      if (!lexiconOn || !lexicon || !art || art.isDemo) return null;
      const year = Number(art.year);
      if (year < lexicon.range[0] || year > lexicon.range[1]) return null;
      if (s.text.length > MAX_WORD_CHARS) return null;
      // 超过 MAX_WORD_TOKENS 个词形视为短语或句子，避免卡片刷屏
      const hits = lexicon.scan(s.text, MAX_WORD_TOKENS + 1, lexContextOf(art, s));
      if (hits.length === 0 || hits.length > MAX_WORD_TOKENS) return null;
      if (hits.every((h) => !h.entry)) return null;
      return hits;
    },
    [lexContextOf, lexicon, lexiconOn],
  );


  const updateSelectionFromBrowser = useCallback(() => {
    const s = readSelection();
    if (!s) {
      // 点空白会清掉浏览器选区；「历年出现」展开后卡片是钉住的，不能被这一步带走
      if (!wordCardPinnedRef.current) setWordCard(null);
      return;
    }
    setSelectionHint(null);
    setSavedSelection(s); // 无效/空选区不覆盖已保存选区（保证点击按钮不丢内容）

    const rect = currentSelectionRect();
    if (rect) selectionRectRef.current = rect;

    const hits = resolveHits(s);
    setWordPreview(hits);
    const points = pointsInText(s.text);
    setSelectionPoints(points);

    // 词表范围之外的年份：给一次可见提示，避免「选了没反应」
    const art = articleRef.current;
    if (!hits && lexicon && art && !art.isDemo) {
      const year = Number(art.year);
      const outOfRange = year < lexicon.range[0] || year > lexicon.range[1];
      if (outOfRange && s.text.length <= MAX_WORD_CHARS && hintYearRef.current !== String(year)) {
        hintYearRef.current = String(year);
        setSelectionHint(
          `${year} 年暂未收录划词词表（当前覆盖 ${lexicon.range[0]}—${lexicon.range[1]} 年），可用「讲解本句」查看释义。`,
        );
      }
    }

    if (hits && rect && Date.now() >= suppressCardUntilRef.current) {
      setWordCard({ selection: s, text: s.text, hits, points, rect });
    } else {
      setWordCard(null);
    }
  }, [currentSelectionRect, lexicon, pointsInText, readSelection, resolveHits]);


  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (training) {
      setSavedSelection(null); setWordCard(null); setChatOpen(false); setSelectionHint(null);
      latestSelectionRef.current = null;
      return;
    }
    const onSelectionChange = () => {
      // 先同步记下选区：点「问 AI／讲解本句」可能就在防抖等待期内
      const s = readSelection();
      if (s) latestSelectionRef.current = { articleId: articleRef.current?.id ?? "", selection: s };
      if (timer) clearTimeout(timer);
      timer = setTimeout(updateSelectionFromBrowser, 150);
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", onSelectionChange);
      if (timer) clearTimeout(timer);
    };
  }, [training, readSelection, updateSelectionFromBrowser]);


  /** 划词卡片：点空白、按 Esc、滚动页面都收起（卡片用视口坐标定位，滚动后会脱位）；展开「历年出现」后例外 */
  useEffect(() => {
    if (!wordCard) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".word-pop")) return;
      if (wordCardPinned) return; // 展开历年出现后钉住，靠 × / Esc / 再点一次收起
      setWordCard(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setWordCard(null);
    };
    const onScroll = (event: Event) => {
      // 卡片自己的滚动区（历年出现列表）滚起来不算页面滚动
      const target = event.target as Element | null;
      if (target instanceof Element && target.closest(".word-pop")) return;
      if (wordCardPinned) return; // 钉住时由 WordPopover 跟着页面滚动重新贴位
      setWordCard(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [wordCard, wordCardPinned]);


  /** 划词开关：关掉后不再弹卡片，原有「讲解本句」流程不受影响 */
  const toggleLexicon = useCallback(() => {
    const next = !lexiconOn;
    setLexiconOn(next);
    if (!next) setWordCard(null);
    try {
      studyStore.setItem("jp203.lexicon.on", next ? "1" : "0");
    } catch {
      // 隐私模式下忽略
    }
  }, [lexiconOn]);


  /** 可讲解文本偏移 → DOM 文本位置（题目区折叠时先展开） */
  const locateOffset = useCallback((offset: number, edge: "start" | "end"): { node: Text; offset: number } | null => {
    const bodyEl = bodyRef.current;
    const art = articleRef.current;
    if (!bodyEl || !art) return null;

    const bodyLen = bodyLength(art);
    if (offset <= bodyLen) {
      // 正文不是单一文本节点：原卷下划线会把段落切成「文本 + <u> + 文本」。
      // 按文本节点顺序累加长度定位，累加结果与 paragraphs.join("\n\n") 逐字一致。
      const walker = document.createTreeWalker(bodyEl, NodeFilter.SHOW_TEXT);
      let acc = 0;
      let last: { node: Text; offset: number } | null = null;
      while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        const length = node.data.length;
        if (offset < acc + length || (edge === "end" && offset === acc + length)) return { node, offset: Math.max(0, offset - acc) };
        acc += length;
        last = { node, offset: length };
      }
      return last;
    }

    const frags = Array.from(textRef.current?.querySelectorAll<HTMLElement>("[data-base]") ?? []);
    let fallback: { node: Text; offset: number } | null = null;
    for (const frag of frags) {
      const base = Number(frag.dataset.base);
      const textNode = frag.firstChild;
      if (!Number.isFinite(base) || !textNode || textNode.nodeType !== Node.TEXT_NODE) continue;
      const length = (textNode as Text).data.length;
      if (offset < base) break;
      if (offset < base + length || (edge === "end" && offset === base + length)) return { node: textNode as Text, offset: offset - base };
      fallback = { node: textNode as Text, offset: length };
    }
    return fallback;
  }, []);


  /** 点击讲解时把已保存选区恢复为浏览器高亮 */
  const restoreHighlight = useCallback(
    (s: Selection) => {
      const art = articleRef.current;
      if (!art) return;
      const apply = () => {
        // An option label ends at the same offset where its text begins. Anchor the start
        // in the text node to avoid copying a layout newline from the preceding label.
        const head = locateOffset(s.start,"start");
        const tail = locateOffset(s.end,"end");
        if (!head || !tail) return;
        try {
          const r = document.createRange();
          r.setStart(head.node, head.offset);
          r.setEnd(tail.node, tail.offset);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(r);
          // 程序化改选区同样会触发 selectionchange，短暂屏蔽划词卡片
          suppressCardUntilRef.current = Date.now() + 900;
          setWordCard(null);
        } catch {
          // 恢复失败不影响请求
        }
      };
      if (s.start >= quizStart(art) && !quizOpen) {
        setQuizOpen(true);
        requestAnimationFrame(apply); // 等题目区渲染完成
        return;
      }
      apply();
    },
    [locateOffset, quizOpen],
  );


  const requestExplain = useCallback(
    async (a: Article, s: Selection) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const mySeq = ++seqRef.current;
      setPhase({ kind: "loading", selection: s });
      try {
        const res = await fetch("/api/explain", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ articleId: a.id, selection: s }),
          signal: controller.signal,
        });
        const data = (await res.json()) as ExplainResponse;
        if (seqRef.current !== mySeq) return; // 旧请求，丢弃
        if (!res.ok || "error" in data) {
          const err = "error" in data ? data.error : { code: "UNKNOWN", message: `HTTP ${res.status}` };
          setPhase({ kind: "error", code: err.code, message: err.message, selection: s });
          return;
        }
        setPhase({ kind: "success", response: data });
        // 讲解结果同时写入学习记录，面板里可与问答按时间回看
        saveExplain(a.id, {
          id: newExplainId(),
          at: Date.now(),
          selection: data.selection,
          mode: data.mode,
          analysis: data.analysis,
        });
        setExplains(loadExplains(a.id));
      } catch (e) {
        if (seqRef.current !== mySeq) return;
        if (e instanceof DOMException && e.name === "AbortError") return;
        setPhase({
          kind: "error",
          code: "NETWORK",
          message: e instanceof Error ? e.message : String(e),
          selection: s,
        });
      }
    },
    [],
  );


  const handleExplainClick = useCallback(() => {
    const s = savedSelectionRef.current;
    const a = articleRef.current;
    if (!s || !a) return;
    restoreHighlight(s);
    void requestExplain(a, s);
  }, [requestExplain, restoreHighlight, selectionNow]);


  /** 选区 → 对话引用：词/句判据只影响默认提问与快捷问题，不进入服务端校验 */
  const toFocus = useCallback(
    (selection: Selection): ChatFocus => ({
      ...selection,
      kind: isWordSelection(selection.text) ? "word" : "sentence",
    }),
    [],
  );


  /**
   * 就选区问 AI：把选区作为引文带进对话抽屉。
   * 右下角「问 AI」、划词卡片「问 AI」、讲解面板「就这句追问」共用。
   */
  const handleAsk = useCallback(
    (selection: Selection) => {
      setWordCard(null);
      setChatFocus(toFocus(selection));
      setChatOpen(true);
    },
    [toFocus],
  );


  /** 划词卡片上的「AI 详解」：复用同一套讲解流程（走模型，含读音/活用/结构） */
  const handleExplainFromCard = useCallback(() => {
    setWordCard(null);
    handleExplainClick();
  }, [handleExplainClick]);


  /** 划词卡片「历年出现」展开/收起：展开后卡片钉住，点外部与滚动都不收起 */
  const handleWordCardPinned = useCallback((pinned: boolean) => setWordCardPinned(pinned), []);


  /** 划词卡片上的「问 AI」：把选中的词或短语作为引文打开对话 */
  const handleAskFromCard = useCallback(
    (selection: Selection) => {
      // 卡片可能被「历年出现」钉住而停在旧位置；以当前选区为准，避免引用了别的「と」
      handleAsk(selectionNow() ?? selection);
    },
    [handleAsk, selectionNow],
  );


  /** 右下角「翻译」按钮：为最近一次选区重新打开划词卡片 */
  const handleTranslateClick = useCallback(() => {
    const s = selectionNow();
    if (!s || !wordPreview) return;
    const rect = currentSelectionRect() ?? selectionRectRef.current;
    if (!rect) return;
    setWordCard({ selection: s, text: s.text, hits: wordPreview, points: selectionPoints, rect });
  }, [currentSelectionRect, selectionNow, selectionPoints, wordPreview]);


  /** 演示模式：固定文章 + 固定选区 */
  const handleDemoClick = useCallback(() => {
    const demo = byYear.get("demo")?.[0];
    if (!demo) return;
    abortRef.current?.abort();
    seqRef.current++;
    setYear("demo");
    setSection("reading");
    setArticleId(demo.id);
    setPhase({ kind: "idle" });
    setQuizOpen(false);
    const s = demo.demoSelection;
    if (!s) return;
    setSavedSelection(s);
    // 等待正文渲染后恢复高亮并发起请求
    setTimeout(() => {
      restoreHighlight(s);
      void requestExplain(demo, s);
    }, 50);
  }, [byYear, requestExplain, restoreHighlight]);


  const handleRetry = useCallback(() => {
    const s = savedSelectionRef.current;
    const a = articleRef.current;
    if (!s || !a) return;
    void requestExplain(a, s);
  }, [requestExplain]);


  const handleCancel = useCallback(() => {
    abortRef.current?.abort();
    seqRef.current++;
    setPhase({ kind: "idle" });
  }, []);


  /** 对话抽屉的关闭/换文章都可能清掉引用，交给 ChatDock 自己维护 */
  const clearChatFocus = useCallback(() => setChatFocus(null), []);


  /** 展开某条讲解：写入面板并恢复原文高亮 */
  const revealRecord = useCallback(
    (articleId: string, record: ExplainRecord) => {
      setPhase({
        kind: "success",
        response: { articleId, selection: record.selection, mode: record.mode, analysis: record.analysis },
      });
      restoreHighlight(record.selection);
    },
    [restoreHighlight],
  );


  /** 回看历史讲解：恢复原文高亮并展开讲解面板 */
  const handleOpenExplain = useCallback(
    (record: ExplainRecord) => {
      const art = articleRef.current;
      if (!art) return;
      revealRecord(art.id, record);
      // 移动端抽屉是底部弹层，会挡住讲解面板，先收起
      if (window.matchMedia("(max-width: 640px)").matches) setChatOpen(false);
    },
    [revealRecord],
  );


  // 从学习记录跳到另一篇文章：等文章切换渲染完成后再展开讲解
  useEffect(() => {
    const pending = pendingRevealRef.current;
    if (!pending || pending.articleId !== articleId) return;
    pendingRevealRef.current = null;
    const timer = setTimeout(() => revealRecord(pending.articleId, pending.record), 80);
    return () => clearTimeout(timer);
  }, [articleId, revealRecord]);


  /**
   * 考点地图 → 真题原句：切到对应文章，把命中句写成选区。
   * 命中偏移由服务端基于 `paragraphs.join("\n\n")` 计算，与可讲解文本正文段一致，
   * 因此可以直接拿去恢复高亮；文本由本地文章数据切出，不信任接口回传的文本。
   */
  const handlePointJump = useCallback(
    (id: string, start: number, end: number) => {
      const art = articleById.get(id);
      if (!art) return;
      const text = explainText(art).slice(start, end);
      if (!text) return;
      const selection: Selection = { text, start, end };
      setView("read");
      setYear(art.isDemo ? "demo" : String(art.year));
      setSection((art.section as SectionKey) ?? "reading");
      switchArticle(id);
      setClassic(true);
      setSavedSelection(selection);
      pendingJumpRef.current = { articleId: id, selection };
      setJumpNonce((nonce) => nonce + 1);
    },
    [articleById, switchArticle],
  );


  // 命中句高亮：等文章渲染完成，再滚到句子所在位置
  useEffect(() => {
    const pending = pendingJumpRef.current;
    if (!pending || pending.articleId !== articleId) return;
    pendingJumpRef.current = null;
    const timer = setTimeout(() => {
      restoreHighlight(pending.selection);
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (rect.top < 96 || rect.bottom > window.innerHeight - 96) {
        window.scrollBy({ top: rect.top - window.innerHeight / 3, behavior: "smooth" });
      }
    }, 90);
    return () => clearTimeout(timer);
  }, [articleId, jumpNonce, restoreHighlight]);


  const openHistory = useCallback(() => {
    setHistoryVersion((version) => version + 1); // 顺带拾取其它标签页写入的记录
    setHistoryOpen(true);
  }, []);


  /** 点学习记录里的某一条：切到对应文章，讲解直接展开，提问打开对话 */
  const handleHistoryPick = useCallback(
    (entry: HistoryEntry) => {
      const art = articleById.get(entry.articleId);
      if (!art) return;
      setHistoryOpen(false);
      setYear(art.isDemo ? "demo" : String(art.year));
      setSection((art.section as SectionKey) ?? "reading");
      switchArticle(art.id);
      setClassic(true);

      if (entry.kind === "explain" && entry.record) {
        setChatOpen(false);
        if (art.id === articleRef.current?.id) {
          revealRecord(art.id, entry.record);
        } else {
          pendingRevealRef.current = { articleId: art.id, record: entry.record };
        }
        return;
      }
setChatOpen(true);
    },
    [selectionNow, toFocus],
  );


  /** 对话落盘后刷新跨文章汇总（对话记录由 ChatDock 自己持有） */
  const handleChatRecordsChanged = useCallback(() => {
    setHistoryVersion((version) => version + 1);
  }, []);


  /** 去考点地图并定位到某考点（划词卡片、讲解面板、刷题视图、考点提示共用） */
  const openPoint = useCallback((id: string) => {
    setView("map");
    setMapRequest({ id, nonce: Date.now() });
  }, []);


  /** 去刷题视图练某个考点的选择题 */
  const drillPoint = useCallback((point: PointTerm) => {
    setQuizPoint(point);
    setView("quiz");
    window.scrollTo({ top: 0 });
  }, []);


  /** 收藏成功后的提示：新建了一条，还是并进了已有的同名笔记 */
  const handleCollectSaved = useCallback((book: BookKey, title: string, created: boolean) => {
    setToast(
      created ? `已收入「${bookLabel(book)}」：${title}` : `「${bookLabel(book)}」里已有「${title}」，已把新内容并进去`,
    );
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  useEffect(() => () => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
  }, []);


  /**
   * 笔记本考频统计的语料上下文：文章 + 词表 + 考点版本。
   * 快照在收藏时算好；明细在展开时按需现算，两者都用同一个上下文。
   */
  const statContext = useMemo<StatContext>(
    () => ({
      articles: articles203,
      lexicon,
      pointsVersion: pointVersion,
      articleId: article && !article.isDemo ? article.id : undefined,
    }),
    [articles203, lexicon, pointVersion, article],
  );

  const dataStamp = useMemo(() => stampOf(statContext), [statContext]);

  /** 笔记明细：展开时才调用，按快照里的词形现算（纯本地字符串检索） */
  const noteStatHits = useCallback((note: Note) => statHits(statContext, note.stats), [statContext]);

  /**
   * 划词「历年出现」：在 2009—2026 全部真题（正文 + 题目块）里找这个词的各种词形。
   * 纯本地字符串检索，文章与词表都已在内存里，不发请求。
   * 词表没收录时退回用选区原文检索；单假名没有查阅价值，不检索。
   */
  const occurrencesOf = useCallback(
    (text: string, selection: Selection): Occurrence[] | null => {
      if (!articles) return null;
      const art = articleRef.current;
      const trimmed = text.trim();
      let forms = art && lexicon ? lexicon.formsOf(trimmed, lexContextOf(art, selection)) : [];
      if (forms.length === 0 && trimmed.length >= 2) forms = [trimmed];
      return findOccurrences(art?.readingKind ? articles.filter((a) => a.readingKind && a.id.slice(0,7) === art.id.slice(0,7)) : articles203, forms, { articleId: art?.id, textOf: explainText });
    },
    [articles, articles203, lexContextOf, lexicon],
  );


  /** 「问 AI 用法」：引用这个词，并把检索到的历年句子写进问题一起发给模型 */
  const handleAskUsage = useCallback(
    (word: string, hits: Occurrence[]) => {
      const selection = selectionNow();
      if (!selection) return;
      setWordCard(null);
      setChatFocus(toFocus(selection));
      const lines = hits
        .slice(0, 8)
        .map((hit) => `・${hit.year} 年${sectionLabel(hit.section)}：${hit.sentence}`);
      setChatPrefill({
        text: `「${word}」在历年真题里的用法是什么？\n\n历年出现：\n${lines.join("\n")}\n\n请结合上面这些句子说明它的用法。`,
        nonce: Date.now(),
      });
      setChatOpen(true);
    },
    [toFocus],
  );


  /**
   * 收藏前解析归并键与考频快照：
   * - 单词 → 辞书形为键，统计「辞书形 + 全部活用形」的历年出现；
   * - 语法 → 绑定到考点（按 `point:<id>` 归并），同时给出考查处数与字面出现次数；
   * - 句子 / 搭配 / 超长文本 → 不统计（kind=text）。
   * 任何异常都降级为 text，绝不让统计逻辑拦住收藏。
   */
  const resolveCollectMeta = useCallback(
    async (input: CollectMetaInput) => {
      const title = input.title.trim();
      const fallback = { key: title, kind: "text" as NoteKind, stats: null };
      if (!articles || !title) return fallback;
      const art = input.sourceArticleId
        ? articles.find((a) => a.id === input.sourceArticleId) ?? null
        : articleRef.current;
      const context = art && input.selection ? lexContextOf(art, input.selection) : undefined;
      try {
        if (input.book === "vocab") {
          // 超过划词长度上限的是句子，不是单词，不进词频统计
          if (title.length > MAX_WORD_CHARS) return fallback;
          const stats = wordStats(statContext, title, context);
          return stats ? { key: stats.key, kind: "word" as NoteKind, stats } : fallback;
        }
        // 只有短表达式才可能是语法点/搭配：整句收藏不能被绑到句子里出现的某个考点上
        const looksLikeSentence = /[。．！？!?]/.test(title) || title.length > MAX_GRAMMAR_CHARS;
        if (input.book === "collocation") {
          // 搭配只算字面出现，不绑考点；长句、含句读的不统计
          if (/[。．！？!?]/.test(title) || title.length > MAX_WORD_CHARS) return fallback;
          const stats = phraseStats(statContext, title);
          return stats ? { key: stats.key, kind: "text" as NoteKind, stats } : fallback;
        }
        const point =
          input.pointId && !looksLikeSentence
            ? pointList.find((p) => p.id === input.pointId) ?? null
            : null;
        // 没绑定考点、又不像是语法形式的（长句），按句子处理
        if (!point && (looksLikeSentence || title.length > MAX_WORD_CHARS)) return fallback;
        const stats = grammarStats(statContext, { expression: title, point });
        return { key: stats.key, kind: "grammar" as NoteKind, stats };
      } catch {
        return fallback;
      }
    },
    [articles, lexContextOf, pointList, statContext],
  );


  /**
   * 补算 / 重算旧笔记的统计快照。串行 + 让出主线程，单条失败只跳过。
   * mode=missing 只补没有快照或指纹过期的；mode=all 全部重算。
   */
  const handleBackfill = useCallback(
    async (mode: "missing" | "all" = "missing") => {
      if (backfill?.running) return;
      const notes = await listNotes();
      // stats === undefined 是「从未算过」；null 是「算过但不适用」（句子/搭配），不再重复补算
      const todo = notes.filter(
        (note) =>
          mode === "all" ||
          note.stats === undefined ||
          (note.stats && note.stats.dataStamp !== dataStamp),
      );
      if (todo.length === 0) {
        setToast("没有需要补算的笔记");
        return;
      }
      setBackfill({ running: true, done: 0, total: todo.length });
      let done = 0;
      for (const note of todo) {
        try {
          const pointId =
            note.stats?.pointId ??
            (note.book === "grammar" ? pointsInText(note.title)[0]?.id ?? null : null);
          const meta = await resolveCollectMeta({
            title: note.title,
            book: note.book,
            pointId,
            selection: note.source
              ? { text: note.source.text, start: note.source.start, end: note.source.end }
              : null,
            sourceArticleId: note.source?.articleId ?? null,
          });
          await patchNote(
            note.id,
            { key: meta.key, kind: meta.kind, stats: meta.stats },
            { base: note, silent: true },
          );
        } catch {
          /* 单条失败不影响其余笔记 */
        }
        done += 1;
        setBackfill({ running: true, done, total: todo.length });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      setBackfill(null);
      notifyNotebook();
      setToast(`已补算 ${done} 条笔记的历年统计`);
    },
    [backfill, dataStamp, pointsInText, resolveCollectMeta],
  );


  /** 把同一辞书形 / 同一考点下重复的旧笔记并成一条 */
  const handleMergeDuplicates = useCallback(async () => {
    const { merged, absorbed } = await mergeNotesByKey();
    setToast(absorbed > 0 ? `已把 ${absorbed} 条重复笔记并入 ${merged} 条` : "没有可合并的重复笔记");
  }, []);


  /** 收藏所需的环境：讲解面板、对话抽屉、划词卡片里的「☆ 收藏」都从这里取 */
  const collectEnv = useMemo(
    () => ({
      articleId: is203 && article && !article.isDemo ? article.id : null,
      sourceOf: (selection: Selection) => {
        const art = articleRef.current;
        return is203 && art && !art.isDemo
          ? { articleId: art.id, start: selection.start, end: selection.end, text: selection.text }
          : null;
      },
      onSaved: handleCollectSaved,
      pointsInText,
      onOpenPoint: openPoint,
      onDrill: drillPoint,
      resolveCollectMeta,
    }),
    [is203, article, drillPoint, handleCollectSaved, openPoint, pointsInText, resolveCollectMeta],
  );


  const handleClearExplains = useCallback(() => {
    const art = articleRef.current;
    if (!art) return;
    clearExplains(art.id);
    setExplains([]);
  }, []);


  // 状态变化后把结果面板滚到可见位置（移动端正文较长）
  useEffect(() => {
    if (phase.kind === "idle") return;
    const t = setTimeout(() => {
      document
        .querySelector(".result-panel")
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
    return () => clearTimeout(t);
  }, [phase]);


  const showDemoNotice = article?.isDemo === true;
  const statusTone = article ? articleStatusTone(article) : "unknown";
  const statusNotice = article && !article.isDemo ? articleStatusNotice(article) : null;
  const currentCounts = sectionCounts.get(year);

  useEffect(() => {
    if (view === "exam") setVisitedExam(true);
    if (view === "analysis") setVisitedAnalysis(true);
  }, [view]);

  function openView(key: ViewKey) {
    if(key==="map")setMapRequest(null);
    focusNote(undefined);

    if(key!=="n2" && location.hash==="#reading")history.replaceState(null,"",location.pathname+location.search);
    if (key === "exam" && view === "read" && !examTarget && examYears.includes(Number(year))) {
      setExamYear(Number(year));
    }
    if (sectionOf(key) || key==="settings" || key === "exam" || key === "analysis" || key === "203" || key === "n2" || key === "jlpt" || key === "home" || key === "insights") {
      setChatOpen(false);
      setExamTarget(null);
      window.scrollTo(0, 0);
    }
    setView(key);
  }

  function showLatestAnalysis() {
    setAnalysisRequest(value => value + 1);
    openView("analysis");
  }

  function jumpToExam(item: ExamItem) {
    const art = item.article;
    switchArticle(art.id);
    setClassic(true);
    setYear(String(art.year));
    setSection(art.section as SectionKey);
    setView("read");
    setQuizOpen(true);
    setExamTarget({ item, from: view, scroll: window.scrollY });
  }

  useEffect(() => {
    if (!examTarget || !quizOpen || view !== "read" || articleId !== examTarget.item.article.id) return;
    const target = document.getElementById("question-" + examTarget.item.q.number);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }, [examTarget, articleId, quizOpen, view]);

  /** 当前文章的题目（完型或阅读）与其在可讲解文本中的坐标 */
  const questions = useMemo(() => (article ? questionsOf(article) : []), [article]);
  const layout = useMemo(
    () => (article ? questionLayout(article) : { start: 0, questions: [] }),
    [article],
  );

  /** 选区起点落在哪道题里；正文里划到含空位的句子也会关联到对应完型题 */
  const selectedQuestion = useMemo(() => {
    if (view !== "read" || !article || article.readingKind || article.isDemo || !savedSelection) return null;

    if (layout.questions.length > 0 && savedSelection.start >= layout.start) {
      const index = layout.questions.findIndex((q, i) => {
        const next = layout.questions[i + 1];
        return savedSelection.start >= q.numberBase && (!next || savedSelection.start < next.numberBase);
      });
      if (index < 0) return null;
      const q = layout.questions[index];
      return { key: `${article.id}:${q.number}`, articleId: article.id, number: q.number };
    }

    // 完型正文：划选含「（N）」的句子时，关联到第 N 题，直接给考点提示
    if (article.section === "cloze" && savedSelection.start < layout.start) {
      const full = explainText(article);
      const start = Math.max(0, savedSelection.start);
      const end = Math.min(full.length, savedSelection.end);
      const before = Math.max(full.lastIndexOf("。", start - 1), full.lastIndexOf("\n", start - 1));
      const after = full.indexOf("。", end);
      const sentence = full.slice(before + 1, after >= 0 ? after + 1 : Math.min(full.length, end + 40));
      const direct = savedSelection.text.match(/（\s*(\d{1,2})\s*）/);
      const nearby = sentence.match(/（\s*(\d{1,2})\s*）/);
      const number = Number(direct?.[1] ?? nearby?.[1] ?? "");
      if (Number.isInteger(number) && number > 0 && layout.questions.some((q) => q.number === number)) {
        return { key: `${article.id}:${number}`, articleId: article.id, number };
      }
    }
    return null;
  }, [view, article, savedSelection, layout]);

  /** 问题报告自动附带的上下文：换个视图/文章后跟着变，避免报错时还要手打位置 */
  const reportContext = useMemo<Record<string, unknown>>(
    () => ({
      view,
      articleId: article?.id ?? null,
      articleTitle: article?.title ?? null,
      year: article?.year ?? null,
      section: article?.section ?? null,
      selection: savedSelection?.text ?? null,
      question: questionPoints?.number ?? null,
      url: typeof window === "undefined" ? null : window.location.href,
    }),
    [view, article, savedSelection, questionPoints],
  );

  // 考点提示：划到某道题就反查它考了什么（结果按 文章:题号 缓存，同一道题不重复请求）
  useEffect(() => {
    if (!selectedQuestion || dismissedQuestion === selectedQuestion.key) {
      setQuestionPoints(null);
      return;
    }
    const { key, articleId, number } = selectedQuestion;
    const cached = questionCacheRef.current.get(key);
    if (cached) {
      setQuestionPoints({ key, number, payload: cached, error: null });
      return;
    }
    const controller = new AbortController();
    setQuestionPoints({ key, number, payload: null, error: null });
    fetchQuestionPoints(articleId, number, controller.signal)
      .then((payload) => {
        questionCacheRef.current.set(key, payload);
        setQuestionPoints({ key, number, payload, error: null });
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setQuestionPoints({ key, number, payload: null, error: e instanceof Error ? e.message : String(e) });
      });
    return () => controller.abort();
  }, [selectedQuestion, dismissedQuestion]);


  const [oldScreen,setOldScreen]=useState(false)
  useEffect(()=>{setOldScreen(false)},[view])
  const fujiPoints=useMemo(()=>Array.from(pointIndex.values()),[pointIndex])
  if((view==="203"||view==="map")&&!oldScreen) return <Suspense fallback={<p>正在打开知読…</p>}>
    <Fuji key={view} map={view==="map"} points={fujiPoints} articles={articles203} go={openView}
      read={art=>{setYear(String(art.year));setSection("reading");switchArticle(art.id);setClassic(true);openView("read")}}
      error={loadError} request={mapRequest?.id} jump={handlePointJump} drill={p=>drillPoint(p)}
      classic={()=>{setMapRequest(null);setOldScreen(true)}}/>
  </Suspense>
  const readingSample = view === "read" && article?.id === sampleId && !classic;
  return (
    <CollectEnvContext.Provider value={collectEnv}>
    <div className="fuji trailNav"><TrailHeader noteCount={notebookCount} track={is203} active={active} go={key=>{if(oldScreen&&key===view)setOldScreen(false);else openView(key)}} extra={<>
    {!jlptPassage&&<button onClick={()=>location.assign('./reading.html')}>四主题精读</button>}
    <button aria-pressed={night} onClick={()=>setNight(!night)}>{night?'浅色阅读':'深色阅读'}</button>
    </>}/></div>
    <div data-view={view} className={`page ${chatOpen ? "chat-open" : ""} ${readingSample ? "zd-page" : ""}`}>
      {readingSample && article ? <Suspense fallback={<p>正在打开精读样篇…</p>}>
        <Reader article={article} ask={handleAsk}
          navigate={key=>{ setChatOpen(false); openView(key); window.scrollTo(0,0); }}
          classic={quiz=>{
            setClassic(true);
            setQuizOpen(quiz);
            if (quiz) requestAnimationFrame(()=>{
              const list = document.getElementById("quiz-list");
              const toolbar = document.querySelector(".page > .toolbar");
              if (list) window.scrollBy(0, list.getBoundingClientRect().top - (toolbar?.clientHeight ?? 0) - 16);
            });
            else window.scrollTo(0,0);
          }}/>
      </Suspense> : <>
      {oldScreen&&<button className="chip" onClick={()=>setOldScreen(false)}>返回登山版</button>}
      <AccountBar><span className="pageLabel">{sectionKey?sections[sectionKey].title:({home:"学习首页","203":"考研首页",jlpt:"分级精读",insights:"学习报告",settings:"设置",read:"真题精读",exam:"考研日语 203",analysis:"考研日语 203",map:"考点地图",quiz:"专项刷题"} as Record<string,string>)[view]}</span></AccountBar>

      <div className="toolbar">
        {view==="read"&&!jlptPassage&&<button className="chip active" onClick={()=>{
          setYear("2014"); setSection("reading"); switchArticle(sampleId);
          setChatOpen(false); openView("read"); window.scrollTo(0,0);
        }}>知読 · 精读样篇</button>}
        {view === "read" && (
          <>
            {jlptPassage ? <>
              <button className="chip" onClick={() => openView("jlpt")}>返回选卷</button>
              {!training && <a className="chip" href={"/reading.html#"+articleId}>四主题精读与收藏</a>}
              <select className="picker" aria-label={"选择 " + articleId.slice(5, 7).toUpperCase() + " 阅读篇目"} value={articleId} onChange={(e) => switchArticle(e.target.value)}>
                {jlptUnits.filter((a) => a.paperId === article?.paperId).map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              </select>
            </> : <>
            <select
              className="picker"
              value={year}
              onChange={(e) => switchYear(e.target.value)}
              aria-label="选择年份"
            >
              {yearKeys.map((y) => (
                <option key={y} value={y}>
                  {y} 年
                </option>
              ))}
            </select>
            {year !== "demo" && (
              <div className="chips section-chips" role="group" aria-label="题型筛选">
                {SECTIONS.map((s) => {
                  const count = currentCounts?.[s.key] ?? 0;
                  return (
                    <button
                      key={s.key}
                      className={`chip ${section === s.key ? "active" : ""} ${count === 0 ? "is-empty" : ""}`}
                      onClick={() => switchSection(s.key)}
                      aria-pressed={section === s.key}
                      title={
                        count === 0
                          ? `该年份没有${s.label}，点击跳到最近有${s.label}的年份`
                          : `${s.label} ${count} 篇`
                      }
                    >
                      {s.label}
                      {count > 0 ? ` ${count}` : ""}
                    </button>
                  );
                })}
              </div>
            )}
            {year !== "demo" && (
              <select
                className="picker"
                value={articleId}
                onChange={(e) => switchArticle(e.target.value)}
                aria-label="选择文章"
              >
                {yearArticles.length === 0 && <option value="">（暂无文章）</option>}
                {yearArticles.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            )}
            </>}
            <button
              className={`chip lexicon-chip ${lexiconOn ? "active" : ""}`}
              onClick={toggleLexicon}
              disabled={!lexicon}
              aria-pressed={lexiconOn}
              title={
                lexicon
                  ? `划选单词即刻显示读音与释义（覆盖 ${lexicon.range[0]}—${lexicon.range[1]} 年）`
                  : "词表加载中……"
              }
            >
              {lexiconOn ? "划词翻译 开" : "划词翻译 关"}
            </button>
            <button
              className={`chip demo-chip ${year === "demo" ? "active" : ""}`}
              onClick={handleDemoClick}
            >
              演示模式
            </button>
          </>
        )}
        {is203 && !shared && view!=="203" && <>
        <button
          className={`chip history-chip ${historyOpen ? "active" : ""}`}
          onClick={openHistory}
          title="查看所有文章的讲解与提问记录"
          data-testid="history-chip"
        >
          学习记录{historyEntries.length > 0 ? ` ${historyEntries.length}` : ""}
        </button>
        <button
          className="chip report-chip"
          onClick={() => setReportOpen(true)}
          title="讲解、词典或页面问题都可以提交，会自动带上当前文章与选句"
          data-testid="report-chip"
        >
          问题报告
        </button>
        </>}
      </div>


      {(view === "home" || view === "insights" || view === "203") && <Suspense fallback={<p>正在整理学习记录…</p>}>
        <LearningCenter key={view} postgraduate={view==="203"} diagnostic={view === "insights"} examRecords={examStore.records} examItems={examItems}
          go={(destination,lesson)=>{
            if (lesson) {
              const url = new URL(location.href);
              url.searchParams.set("lesson",lesson);
              history.replaceState(null,"",url);
            }
            openView(destination);
            window.scrollTo(0,0);
          }}/>
      </Suspense>}
      {view==="settings" && <Settings postgraduate={is203} change={target=>openView(target==="203"?"203":"home")}/>}
      {sectionKey && <nav className="sectionTabs" aria-label={sections[sectionKey].title}>
        {Object.entries(sections[sectionKey].tabs).map(([id,label])=><button key={id} aria-current={view===id?"page":undefined} onClick={()=>openView(id as StudyPage)}>{label}</button>)}
      </nav>}
      {sectionKey && view!=="notes" && <Suspense fallback={<p>正在加载学习内容…</p>}>
        <StudyWorkspace page={view as Exclude<StudyPage,"notes">} navigate={openView} showNote={n=>{openView("notes");focusNote(n)}}/>
      </Suspense>}
      {view === "jlpt" && <Suspense fallback={<p>正在加载真题…</p>}>
        <JlptExamPicker units={jlptUnits} current={article} onRead={(a) => {
          setYear(String(a.year)); setSection("reading"); switchArticle(a.id);
          openView("read"); window.scrollTo(0, 0);
        }} />
        <GradedReading modelConfigured={modelConfigured} diagnose={()=>openView("insights")} />
      </Suspense>}
      {(is203 || jlptPassage || view === "jlpt") && !shared && loadError && <div className="error-box">{loadError}</div>}
      {view === "read" && !articles && !loadError && (
        <div className="empty-years">正在加载文章列表……</div>
      )}


      {(view === "exam" || view === "analysis") && !loadError && !examItems.length && (
        <div className="empty-years">{examFailed || (examAnswers && articles) ? "参考答案暂不可用，请刷新重试。" : "正在加载试题和参考答案……"}</div>
      )}
      {examAnswers && examItems.length > 0 && (visitedExam || view === "exam") && (
        <section className="exam-block" hidden={view !== "exam"}>
          <div className="exam-heading">
            <h2>整卷批改</h2>
            <select className="picker" aria-label="批改年份" value={selectedYear}
              onChange={e => setExamYear(Number(e.target.value))}>
              {examYears.map(y => <option key={y} value={y}>{y} 年真题</option>)}
            </select>
          </div>
          {selectedYear === 2011 && <p className="exam-small">2011 年仅收录完型 1–20 题。</p>}
          <ExamAnswerPanel key={selectedYear} items={examItems.filter(item => item.article.year === selectedYear)}
            data={examAnswers} store={examStore} onAnalyze={showLatestAnalysis} onJump={jumpToExam} />
        </section>
      )}
      {examItems.length > 0 && (visitedAnalysis || view === "analysis") && (
        <div hidden={view !== "analysis"}>
          <ExamAnalysis key={analysisRequest} items={examItems} store={examStore} onJump={jumpToExam} onSheet={() => openView("exam")} />
        </div>
      )}
      {view === "map" && (
        <PointMap onJump={handlePointJump} request={mapRequest} onDrill={(id, name) => drillPoint({ id, name })} />
      )}

      {view==="quiz"&&articles&&<Passages owner={trailUser?.id??"guest"} articles={articles203} items={examItems} records={examStore.records} open={a=>{setYear(String(a.year));setSection(a.section as SectionKey);switchArticle(a.id);setClassic(true);openView("read");setQuizOpen(true)}}/>}
      {view === "quiz" && (
        <QuizView
          focusPoint={quizPoint}
          onClearFocus={() => setQuizPoint(null)}
          onOpenPoint={openPoint}
          pointName={pointNameOf}
        />
      )}

      {view === "notes" && (
        <NotebookView postgraduate={is203} initialNote={noteTarget}
          onJump={handlePointJump}
          labelOf={historyLabel}
          onOpenPoint={openPoint}
          statHitsOf={noteStatHits}
          currentStamp={dataStamp}
          onBackfill={handleBackfill}
          backfill={backfill}
          onMergeDuplicates={handleMergeDuplicates}
        />
      )}


      {view === "read" && article && (
        <article className="paper">
          <div className="meta">
            <h2>{article.title}</h2>
            {showDemoNotice && <span className="badge demo">演示文章 · 非真题</span>}
            {article && statusTone !== "unknown" && <span className={`badge ${statusTone === "review" ? "needs_review" : statusTone}`}>{articleStatusLabel(article)}</span>}
          </div>
          {showDemoNotice && (
            <div className="notice demo">
              这是演示用的原创短文，不是考研真题。演示模式下只有固定例句有预置讲解；配置模型密钥后可对任意句子进行真实讲解。
            </div>
          )}
          {statusNotice && <div className={`notice ${statusTone === "review" || statusTone === "unknown" ? "warn" : "machine"}`}>{statusNotice}</div>}
          <div ref={textRef} className="explain-text">
            <div ref={bodyRef} className="article-body" data-testid="article-body">
              {renderArticleBody(article)}
            </div>
            {questions.length > 0 && (
              <div className="quiz">
                <button
                  type="button"
                  className="quiz-toggle"
                  aria-expanded={quizOpen}
                  aria-controls="quiz-list"
                  onClick={() => setQuizOpen((v) => !v)}
                  data-testid="quiz-toggle"
                >
                  共 {questions.length} 道题 · {training ? "划选题干或选项可标记" : jlptPassage ? "题干和选项均可划选精读" : "展开题目可划选讲解"}
                </button>
                {quizOpen && (
                  <div className="quiz-list" id="quiz-list" data-testid="quiz-list">
                    {layout.questions.map((q) => (
                      <div className="quiz-item" key={q.number} id={"question-" + q.number} tabIndex={-1}
                        data-target={examTarget?.item.id === article.id + ":" + q.number || undefined}>
                        {examTarget?.item.id === article.id + ":" + q.number && (
                          <div className="exam-jump">
                            <b>{article.year} 年 · {examTarget.item.skill} · 参考答案 {examTarget.item.ans.letter}</b>
                            <button className="exam-link" onClick={() => {
                              setView(examTarget.from);
                              setExamTarget(null);
                              requestAnimationFrame(() => window.scrollTo(0, examTarget.scroll));
                            }}>{examTarget.from === "analysis" ? "返回考情分析" : "返回答题卡"} ↩</button>
                          </div>
                        )}
                        <p className="quiz-stem">
                          <span className="quiz-no" data-base={q.numberBase}>
                            {q.numberText}
                          </span>
                          <span data-base={q.stemBase}>{q.stem}</span>
                        </p>
                        <ul className="quiz-options">
                          {q.options.map((option, i) => (
                            <li key={i}>
                              <span className="opt-key" data-base={option.labelBase}>
                                {option.label}
                              </span>
                              <span className="opt-text" data-base={option.textBase}>
                                {option.text}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {(article.underlines?.length ?? 0) > 0 && (
            <p className="underline-note" data-testid="underline-note">
              带下划线处为原卷设问所指的句子或短语（日译汉为待译句子），可直接划选讲解。
            </p>
          )}
          {!training && questions.length > 0 && quizOpen && (
            <p className="quiz-note">
              题干与选项可直接划选，点击「讲解本句」获得拆解。
            </p>
          )}
          {jlptPassage && <ReadingTraining key={article.id} article={article} readSelection={readSelection} onRunning={setTraining} expand={() => setQuizOpen(true)}
            locate={(hit) => {
              restoreHighlight(hit);
              requestAnimationFrame(()=>{
              const sel = window.getSelection();
              if (sel?.rangeCount) window.scrollBy({ top: sel.getRangeAt(0).getBoundingClientRect().top - innerHeight * 0.35, behavior: "smooth" });
              });
            }} />}
          {quizOpen && !jlptPassage && !article.isDemo && examAnswers && questions.length > 0 && (
            <ExamAnswerPanel
              key={article.id}
              items={examItems.filter(item => item.article.id === article.id)}
              data={examAnswers}
              store={examStore}
              onJump={jumpToExam}
              onFull={() => { openView("exam"); setExamYear(article.year); }}
              onAnalyze={showLatestAnalysis}
            />
          )}
          <div className="hint">
            {jlptPassage ? (training ? "作答中仅可标记词句，交卷后可以划选精读。" : "划选正文、题干和选项，或在四主题精读中收藏词句。") : <>用鼠标或长按划选正文中的日语句子（展开题目后也可划选题干与选项），然后点击「讲解本句」。
            只划一个词或短语（≤{MAX_WORD_CHARS} 字）时，会先弹出本地词表的读音与释义，无需等待 AI。
            想追问某个词或句子，点右下角「问 AI」，选区会作为引文带进提问。
            讲解与问答都会按时间记入「AI 答疑」，可随时回看。
            划到题目区的某道题，会弹出它的考点提示：考了哪个考点、同考点还考过哪里，可直接去刷题。</>}
          </div>
          {!article.isDemo&&<ReadSeal owner={trailUser?.id??"guest"} id={article.id}/>}
        </article>
      )}

      {view === "read" && questionPoints &&
        (questionPoints.payload === null ||
          questionPoints.payload.points.length > 0 ||
          questions.some((q) => q.number === questionPoints.number)) && (
        <QuestionPointCard
          number={questionPoints.number}
          payload={questionPoints.payload}
          error={questionPoints.error}
          question={questions.find((q) => q.number === questionPoints.number) ?? null}
          quizCountOf={quizCountOf}
          onClose={() => setDismissedQuestion(questionPoints.key)}
          onOpenPoint={openPoint}
          onDrill={drillPoint}
          onJump={handlePointJump}
        />
      )}


      {view === "read" && !training && phase.kind === "loading" && (
        <div className="result-panel" data-testid="loading-panel">
          <div className="loading-box">
            <span className="spinner" />
            <span>正在生成讲解……</span>
            <button className="btn" onClick={handleCancel}>
              取消
            </button>
          </div>
          <div className="selected-quote">{phase.selection.text}</div>
        </div>
      )}


      {view === "read" && !training && phase.kind === "error" && (
        <div className="result-panel">
          <div className="error-box">
            <div>讲解失败：{phase.message}</div>
            <div className="code">错误码：{phase.code}</div>
          </div>
          <div className="btn-row">
            <button className="btn primary" onClick={handleRetry}>
              重试
            </button>
            <button
              className="btn"
              onClick={() => setPhase({ kind: "idle" })}
            >
              关闭
            </button>
          </div>
          <div className="selected-quote">{phase.selection.text}</div>
        </div>
      )}


      {view === "read" && !training && phase.kind === "success" && (
        <ResultPanel
          response={phase.response}
          onClose={() => setPhase({ kind: "idle" })}
          onAsk={handleAsk}
        />
      )}


      {view === "read" && selectionHint && (
        <div className="selection-hint" role="status">
          {selectionHint}
        </div>
      )}

      {view === "read" && !training && (
        <div className="fab-stack">
          {savedSelection && wordPreview && (
            <button
              className="translate-fab"
              onClick={handleTranslateClick}
              onMouseDown={(event) => event.preventDefault()}
              data-testid="translate-fab"
            >
              <span>翻译</span>
              <span className="sel-preview">{wordPreview.map((hit) => hit.surface).join(" ").slice(0, 20)}</span>
            </button>
          )}
          {savedSelection && (
            <button
              className="explain-fab"
              onClick={handleExplainClick}
              onMouseDown={(event) => event.preventDefault()}
              data-testid="explain-fab"
            >
              <span>讲解本句</span>
              <span className="sel-preview">{savedSelection.text.slice(0, 40)}</span>
            </button>
          )}
          {!chatOpen && (
            <button
              className="chat-fab"
              onClick={() => {
                const s = selectionNow();
                if (s) handleAsk(s);
                else setChatOpen(true);
              }}
              onMouseDown={(event) => event.preventDefault()}
              title={savedSelection ? "把选中的词或句子引用进提问" : "打开 AI 答疑"}
              data-testid="chat-fab"
            >
              <span>问 AI</span>
              {savedSelection && <span className="sel-preview">{savedSelection.text.slice(0, 20)}</span>}
            </button>
          )}
        </div>
      )}


      {view === "read" && (
        <WordPopover
          card={wordCard}
          onExplain={handleExplainFromCard}
          onAsk={handleAskFromCard}
          onClose={() => setWordCard(null)}
          occurrencesOf={occurrencesOf}
          onJump={handlePointJump}
          onAskUsage={handleAskUsage}
          onPinnedChange={handleWordCardPinned}
        />
      )}

      </>}
      {toast && (
        <div className="app-toast" role="status" data-testid="app-toast">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => {
              setToast(null);
              setView("notes");
            }}
          >
            打开笔记本
          </button>
        </div>
      )}

      {!training && view !== "n2" && view !== "jlpt" && view !== "home" && view !== "insights" && <ChatDock
        article={article}
        open={chatOpen}
        onOpenChange={setChatOpen}
        focus={chatFocus}
        onClearFocus={clearChatFocus}
        modelConfigured={modelConfigured}
        explains={explains}
        onOpenExplain={handleOpenExplain}
        onClearExplains={handleClearExplains}
        onRecordsChanged={handleChatRecordsChanged}
        onOpenHistory={openHistory}
        prefill={chatPrefill}
      />}

      <HistoryPanel
        open={historyOpen}
        entries={historyEntries}
        labelOf={historyLabel}
        onClose={() => setHistoryOpen(false)}
        onPick={handleHistoryPick}
      />

      <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} context={reportContext} />
    </div>
    </CollectEnvContext.Provider>
  );
}
