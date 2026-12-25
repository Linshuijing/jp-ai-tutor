import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import type { Article, ChatFocus } from "../types";
import type { ChatMessage } from "../lib/chatStore";
import { clearMessages, loadMessages, newMessageId, saveMessages } from "../lib/chatStore";
import type { ExplainRecord } from "../lib/explainStore";
import AnalysisView from "./AnalysisView";
import CollectButton from "./CollectButton";
import { useCollectEnv } from "./collectContext";


interface Props {
  article: Article | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 来自「问 AI」「就这句追问」的引用选区 */
  focus: ChatFocus | null;
  onClearFocus: () => void;
  /** null 表示尚未探测到（/api/health 未返回） */
  modelConfigured: boolean | null;
  /** 当前文章的讲解记录，与对话合并成一条学习时间线 */
  explains: ExplainRecord[];
  onOpenExplain: (record: ExplainRecord) => void;
  onClearExplains: () => void;
  /** 对话落盘后通知外层刷新跨文章的学习记录汇总 */
  onRecordsChanged: () => void;
  /** 打开跨文章的学习记录面板 */
  onOpenHistory: () => void;
  /**
   * 外部预填的问题（如划词卡片的「问 AI 用法」）：nonce 变化时填入输入框，不自动发送，
   * 用户可以先看一眼再回车。
   */
  prefill?: { text: string; nonce: number } | null;
}


const SECTION_LABEL: Record<string, string> = { reading: "阅读", translation: "翻译", cloze: "完型" };

/** 引用单个词时的默认提问：打开面板后直接回车即可发送 */
const DEFAULT_WORD_QUESTION = "在这里的用法是什么？";

const WORD_PROMPTS = [
  "在这里的用法是什么？",
  "词性、活用和接续分别是什么？",
  "和意思相近的表达有什么区别？",
];

const SENTENCE_PROMPTS = [
  "这句话的主语和谓语分别是什么？",
  "这句话的语法结构怎么拆？",
  "把这句话翻译得再直白一点",
];

const ARTICLE_PROMPTS = ["这篇文章的主旨是什么？", "第一段里的指代关系怎么理解？", "这些题目分别考什么？"];

/** 一次最多送给服务端的消息条数（本地仍保留更多；服务端上限 24 条 / 12000 字） */
const MAX_SEND_MESSAGES = 16;

// 抽屉尺寸：桌面调宽、移动端调高；默认值取自现有的阅读舒适区
const DOCK_MIN = 340;
const DOCK_MAX = 760;
const DOCK_DEFAULT = 388;
const SHEET_MIN_RATIO = 0.45;
const SHEET_MAX_RATIO = 0.92;
const SIZE_KEY = "jp203.chat.size";


interface DockSize {
  w: number;
  h: number; // 0 表示使用 CSS 默认的 72vh
}


const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));


function readSize(): DockSize {
  try {
    const raw = localStorage.getItem(SIZE_KEY);
    if (!raw) return { w: DOCK_DEFAULT, h: 0 };
    const parsed = JSON.parse(raw) as Partial<DockSize>;
    const w = Number(parsed.w);
    const h = Number(parsed.h);
    return {
      w: Number.isFinite(w) ? clamp(Math.round(w), DOCK_MIN, DOCK_MAX) : DOCK_DEFAULT,
      h: Number.isFinite(h) && h > 0 ? Math.max(320, Math.round(h)) : 0,
    };
  } catch {
    return { w: DOCK_DEFAULT, h: 0 };
  }
}


function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 640px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const onChange = () => setMobile(mq.matches);
    setMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mobile;
}


/** 记录时间：当天只显示时分，一周内带日期，更早只显示日期 */
function formatTime(at: number): string {
  const date = new Date(at);
  const now = new Date();
  const hhmm = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (date.toDateString() === now.toDateString()) return hhmm;
  const diff = now.getTime() - at;
  if (diff > 0 && diff < 7 * 24 * 3600 * 1000) return `${date.getMonth() + 1}-${date.getDate()} ${hhmm}`;
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}


type TimelineItem =
  | { kind: "message"; at: number; message: ChatMessage }
  | { kind: "explain"; at: number; record: ExplainRecord };


export default function ChatDock({
  article,
  open,
  onOpenChange,
  focus,
  onClearFocus,
  modelConfigured,
  explains,
  onOpenExplain,
  onClearExplains,
  onRecordsChanged,
  onOpenHistory,
  prefill,
}: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  /** 当前引用：随消息一起发出，也显示在输入区上方 */
  const [quote, setQuote] = useState<ChatFocus | null>(null);
  const env = useCollectEnv();
  const lastPrefillRef = useRef(0);
  const [status, setStatus] = useState<"idle" | "loading">("idle");
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [size, setSize] = useState<DockSize>(readSize);
  const [resizing, setResizing] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const retryRef = useRef<{ text: string; quote: ChatFocus | null } | null>(null);
  const dragRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const isMobile = useIsMobile();
  const articleId = article?.id ?? "";

  // 页面右侧留白跟随抽屉宽度（桌面端）
  useEffect(() => {
    document.documentElement.style.setProperty("--dock-w", `${size.w}px`);
  }, [size.w]);

  // 尺寸落盘：拖动过程中不写，停手 250ms 后写一次
  useEffect(() => {
    if (resizing) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(SIZE_KEY, JSON.stringify(size));
      } catch {
        // 隐私模式下忽略
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [size, resizing]);

  // 视口变化后把尺寸夹回可用范围；窄屏只校高度，避免把已保存的桌面宽度改小
  useEffect(() => {
    const onResize = () => {
      if (window.matchMedia("(max-width: 640px)").matches) {
        setSize((current) => ({
          ...current,
          h:
            current.h > 0
              ? clamp(current.h, window.innerHeight * SHEET_MIN_RATIO, window.innerHeight * SHEET_MAX_RATIO)
              : 0,
        }));
        return;
      }
      setSize((current) => ({
        ...current,
        w: clamp(current.w, DOCK_MIN, Math.max(DOCK_MIN, Math.min(DOCK_MAX, window.innerWidth - 80))),
      }));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  /** 统一的写入入口：先落盘再更新 UI 之外的状态提示 */
  const persist = useCallback(
    (next: ChatMessage[], id: string) => {
      if (!id) return;
      const result = saveMessages(id, next);
      if (!result.ok || !result.storageAvailable) setStorageWarning(true);
      onRecordsChanged();
    },
    [onRecordsChanged],
  );

  // 切换文章：中止旧请求、清空引用、载入该文章的记录
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus("idle");
    setError(null);
    setInput("");
    setConfirmClear(false);
    setQuote(null);
    retryRef.current = null;
    setMessages(articleId ? loadMessages(articleId) : []);
  }, [articleId]);

  // 外部传入引用（「问 AI」「就这句追问」）：同步到输入区
  useEffect(() => {
    if (!focus) {
      setQuote(null);
      return;
    }
    setQuote(focus);
    // 只在输入框为空时填入默认问题，避免覆盖用户已经写了一半的内容
    if (focus.kind === "word") {
      setInput((prev) => (prev.trim() ? prev : DEFAULT_WORD_QUESTION));
    }
  }, [focus]);

  // 外部预填问题：同一条只填一次，覆盖输入框（调用方保证是在用户明确点了某个入口之后）
  useEffect(() => {
    if (!prefill || prefill.nonce === lastPrefillRef.current) return;
    lastPrefillRef.current = prefill.nonce;
    setInput(prefill.text);
  }, [prefill]);

  // 打开面板时聚焦输入框
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  /** 讲解记录 + 对话，按时间合并成一条学习时间线（发送中的占位消息由「正在思考」气泡承担） */
  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...messages
        .filter((message) => !message.pending)
        .map((message) => ({ kind: "message" as const, at: message.at, message })),
      ...explains.map((record) => ({ kind: "explain" as const, at: record.at, record })),
    ];
    return items.sort((a, b) => a.at - b.at);
  }, [messages, explains]);

  // 新记录后滚到底部
  useEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [timeline.length, status, open]);

  const send = useCallback(
    async (raw: string, quoteOverride?: ChatFocus | null) => {
      const id = articleId;
      const text = raw.trim();
      if (!id || !text || status === "loading") return;

      const activeQuote = quoteOverride === undefined ? quote : quoteOverride;
      const userMessage: ChatMessage = {
        id: newMessageId(),
        role: "user",
        content: text,
        at: Date.now(),
        ...(activeQuote ? { quote: activeQuote.text } : {}),
      };
      const pendingId = newMessageId();
      const history = [...messages.filter((m) => !m.pending), userMessage];
      // 只发最近若干条，避免长对话撞上服务端的条数/总字数上限
      const outgoing = history.slice(-MAX_SEND_MESSAGES);

      setMessages([...history, { id: pendingId, role: "assistant", content: "", at: Date.now(), pending: true }]);
      setStatus("loading");
      setError(null);
      setInput("");
      retryRef.current = { text, quote: activeQuote };

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            articleId: id,
            messages: outgoing.map((m) => ({
              role: m.role,
              // 引用随消息一起送给模型：每一轮都自带「问的是哪一段」，多轮追问不会串
              content: m.quote ? `「${m.quote}」\n${m.content}` : m.content,
            })),
            ...(activeQuote ? { focus: { start: activeQuote.start, end: activeQuote.end } } : {}),
          }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => null)) as
          | { reply?: string; error?: { message?: string }; truncated?: boolean }
          | null;
        if (!res.ok || data?.error) {
          throw new Error(data?.error?.message ?? `HTTP ${res.status}`);
        }
        const reply = (data?.reply ?? "").trim();
        const withReply: ChatMessage[] = [
          ...history,
          {
            id: pendingId,
            role: "assistant",
            content: reply || "（模型没有返回内容，请重试）",
            at: Date.now(),
          },
        ];
        setMessages(withReply);
        persist(withReply, id);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") {
          const restored = messages.filter((m) => !m.pending);
          setMessages(restored);
          persist(restored, id);
          return;
        }
        const failed: ChatMessage = { ...userMessage, failed: true };
        const withFailed = [...messages.filter((m) => !m.pending), failed];
        setMessages(withFailed);
        persist(withFailed, id);
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setStatus("idle");
        abortRef.current = null;
      }
    },
    [articleId, messages, persist, quote, status],
  );

  const handleClear = useCallback(() => {
    if (!articleId) return;
    clearMessages(articleId);
    onClearExplains();
    onRecordsChanged();
    setMessages([]);
    setError(null);
    setConfirmClear(false);
    retryRef.current = null;
  }, [articleId, onClearExplains, onRecordsChanged]);

  /** 取消引用：本地状态与父组件同步清空 */
  const clearQuote = useCallback(() => {
    setQuote(null);
    // 输入框若仍是划词时的默认问题，一并清掉，避免留下没有所指的提问
    setInput((prev) => (prev.trim() === DEFAULT_WORD_QUESTION ? "" : prev));
    onClearFocus();
  }, [onClearFocus]);

  const onResizerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    const rect = (event.currentTarget.parentElement as HTMLElement | null)?.getBoundingClientRect();
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      w: rect?.width ?? sizeRef.current.w,
      h: rect?.height ?? sizeRef.current.h,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
  };

  const onResizerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (isMobile) {
      const next = clamp(
        drag.h + (drag.y - event.clientY),
        window.innerHeight * SHEET_MIN_RATIO,
        window.innerHeight * SHEET_MAX_RATIO,
      );
      setSize((current) => ({ ...current, h: Math.round(next) }));
      return;
    }
    const maxWidth = Math.max(DOCK_MIN, Math.min(DOCK_MAX, window.innerWidth - 80));
    const next = clamp(drag.w + (drag.x - event.clientX), DOCK_MIN, maxWidth);
    setSize((current) => ({ ...current, w: Math.round(next) }));
  };

  const onResizerPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setResizing(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // 指针已释放时忽略
    }
  };

  const onResizerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 48 : 16;
    if (isMobile && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const base = sizeRef.current.h || window.innerHeight * 0.72;
      const next = clamp(
        base + (event.key === "ArrowUp" ? step : -step),
        window.innerHeight * SHEET_MIN_RATIO,
        window.innerHeight * SHEET_MAX_RATIO,
      );
      setSize((current) => ({ ...current, h: Math.round(next) }));
      return;
    }
    if (!isMobile && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const maxWidth = Math.max(DOCK_MIN, Math.min(DOCK_MAX, window.innerWidth - 80));
      const next = clamp(sizeRef.current.w + (event.key === "ArrowLeft" ? step : -step), DOCK_MIN, maxWidth);
      setSize((current) => ({ ...current, w: Math.round(next) }));
    }
  };

  const resetSize = () => setSize({ w: DOCK_DEFAULT, h: 0 });

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(input);
    }
  };

  if (!article) return null;

  const quickPrompts = quote
    ? quote.kind === "word"
      ? WORD_PROMPTS
      : SENTENCE_PROMPTS
    : ARTICLE_PROMPTS;

  const section = SECTION_LABEL[article.section] ?? article.section;
  const recordCount = timeline.length;

  const dockStyle = {
    "--dock-w": `${size.w}px`,
    ...(size.h > 0 ? { "--dock-h": `${size.h}px` } : {}),
  } as CSSProperties;

  return (
    <aside
      className={`chat-dock ${open ? "open" : "closed"} ${resizing ? "resizing" : ""}`}
      role="dialog"
      aria-label="AI 答疑与学习记录"
      aria-hidden={!open}
      style={dockStyle}
    >
      <div
        className="chat-resizer"
        role="separator"
        aria-orientation={isMobile ? "horizontal" : "vertical"}
        aria-label={isMobile ? "拖动调整面板高度" : "拖动调整面板宽度"}
        aria-valuenow={isMobile ? size.h || undefined : size.w}
        tabIndex={0}
        title="拖动调整大小，双击复位"
        onPointerDown={onResizerPointerDown}
        onPointerMove={onResizerPointerMove}
        onPointerUp={onResizerPointerUp}
        onPointerCancel={onResizerPointerUp}
        onDoubleClick={resetSize}
        onKeyDown={onResizerKeyDown}
      >
        <span className="chat-resizer-grip" aria-hidden="true" />
      </div>

      <header className="chat-head">
        <div className="chat-head-text">
          <span className="kicker">AI 答疑 · 学习记录</span>
          <span className="chat-meta">
            {article.year} 年 · {section} · {article.title}
          </span>
        </div>
        <div className="chat-actions">
          <button className="chat-link" onClick={onOpenHistory} title="查看所有文章的学习记录">
            全部记录
          </button>
          {recordCount > 0 && (
            <span className="chat-count" title="本篇文章讲解与问答合计条数">
              {recordCount}
            </span>
          )}
          {recordCount > 0 &&
            (confirmClear ? (
              <>
                <button className="chat-link danger" onClick={handleClear}>
                  确认清空
                </button>
                <button className="chat-link" onClick={() => setConfirmClear(false)}>
                  取消
                </button>
              </>
            ) : (
              <button className="chat-link" onClick={() => setConfirmClear(true)}>
                清空
              </button>
            ))}
          <button className="chat-close" onClick={() => onOpenChange(false)} aria-label="关闭对话">
            ×
          </button>
        </div>
      </header>

      <div className="chat-list" ref={listRef}>
        {recordCount === 0 && (
          <div className="chat-empty">
            <p>
              {quote
                ? "已引用选中的内容，可以直接提问，例如："
                : "可以就这篇文章的句子、语法、指代关系或题目选项提问。讲解与问答都会记在这里。"}
            </p>
            <div className="chat-prompts">
              {quickPrompts.map((prompt) => (
                <button key={prompt} className="chat-prompt" onClick={() => void send(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {timeline.map((item) =>
          item.kind === "explain" ? (
            <article className="rec-explain" key={`x-${item.record.id}`}>
              <header className="rec-head">
                <span className="rec-tag">讲解</span>
                <time className="rec-time">{formatTime(item.record.at)}</time>
                {item.record.mode === "demo" && <span className="rec-demo">演示</span>}
              </header>
              <blockquote className="rec-quote">{item.record.selection.text}</blockquote>
              <AnalysisView
                analysis={item.record.analysis}
                variant="compact"
                selectionText={item.record.selection.text}
              />
              <button className="rec-open" onClick={() => onOpenExplain(item.record)}>
                展开完整讲解
                <span aria-hidden="true">→</span>
              </button>
            </article>
          ) : (
            <div
              key={`m-${item.message.id}`}
              className={`chat-msg ${item.message.role} ${item.message.failed ? "failed" : ""}`}
            >
              <div className="chat-msg-col">
                {item.message.quote && (
                  <div className="chat-quote" title={item.message.quote}>
                    <span className="chat-quote-tag">引用</span>
                    <span className="chat-quote-text">{item.message.quote}</span>
                  </div>
                )}
                <div className="chat-bubble">
                  {item.message.role === "assistant"
                    ? item.message.content.replace(/\*\*/g, "")
                    : item.message.content}
                </div>
              </div>
              {item.message.failed && <div className="chat-msg-note">发送失败</div>}
            </div>
          ),
        )}

        {status === "loading" && (
          <div className="chat-msg assistant">
            <div className="chat-msg-col">
              <div className="chat-bubble pending">
                <span className="spinner" />
                正在思考
                <span className="thinking-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="chat-error">
          <span>{error}</span>
          {retryRef.current && (
            <button
              className="chat-link"
              onClick={() => {
                const retry = retryRef.current;
                if (retry) void send(retry.text, retry.quote);
              }}
            >
              重试
            </button>
          )}
        </div>
      )}

      {storageWarning && <div className="chat-warn">当前浏览器无法保存记录，刷新后会丢失。</div>}
      {modelConfigured === false && (
        <div className="chat-warn">服务器未配置模型密钥，对话暂不可用（配置 MODEL_API_KEY 后生效）。</div>
      )}

      <div className="chat-compose">
        {quote && (
          <div className="chat-compose-quote" data-testid="chat-quote">
            <span className="chat-compose-tag">{quote.kind === "word" ? "引用词语" : "引用句子"}</span>
            <span className="chat-compose-text">{quote.text}</span>
            {article.isDemo !== true && (
              <CollectButton
                className="small"
                defaultBook={quote.kind === "word" ? "vocab" : "grammar"}
                draft={{ title: quote.text, body: "", source: { articleId: article.id, start: quote.start, end: quote.end, text: quote.text } }}
                onSaved={env.onSaved}
              />
            )}
            <button className="chat-focus-clear" onClick={clearQuote} aria-label="取消引用" data-testid="chat-quote-clear">
              ×
            </button>
          </div>
        )}
        <div className="chat-input">
          <textarea
            ref={inputRef}
            value={input}
            rows={1}
            placeholder={quote ? "就引用的内容提问…" : "输入你的问题…"}
            title="Enter 发送，Shift+Enter 换行"
            onChange={(event) => {
              setInput(event.target.value);
              const el = event.currentTarget;
              el.style.height = "auto";
              el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
            }}
            onKeyDown={handleKeyDown}
            disabled={status === "loading"}
          />
          <button
            className="btn primary send-btn"
            onClick={() => void send(input)}
            disabled={status === "loading" || !input.trim()}
          >
            发送
          </button>
        </div>
      </div>
    </aside>
  );
}
