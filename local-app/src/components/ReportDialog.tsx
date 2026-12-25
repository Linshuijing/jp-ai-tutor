import { useEffect, useRef, useState } from "react";


/** 各类问题的固定选项：决定后台归类，用户仍可在正文里补充细节 */
const KINDS = [
  { key: "explain", label: "讲解错误", hint: "翻译、句子结构、语法点讲错或漏讲" },
  { key: "lexicon", label: "词典释义", hint: "划词的读音、词性、中文释义不对" },
  { key: "ui", label: "页面故障", hint: "按钮没反应、内容加载不出来、排版错乱" },
  { key: "other", label: "其他", hint: "其他问题或建议" },
] as const;

type Kind = (typeof KINDS)[number]["key"];

interface Props {
  open: boolean;
  onClose: () => void;
  /** 自动附带的页面上下文：文章、选句、当前视图等 */
  context: Record<string, unknown>;
}

interface Ticket {
  id: string | null;
  kind: string;
}


export default function ReportDialog({ open, onClose, context }: Props) {
  const [kind, setKind] = useState<Kind>("explain");
  const [message, setMessage] = useState("");
  const [includeContext, setIncludeContext] = useState(true);
  const [phase, setPhase] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  // 每次打开都从空白开始（上次已提交的内容不残留），并聚焦输入框
  useEffect(() => {
    if (!open) return;
    setPhase("idle");
    setError(null);
    setTicket(null);
    setKind("explain");
    setIncludeContext(true);
    const timer = window.setTimeout(() => areaRef.current?.focus(), 80);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phase !== "sending") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, phase, onClose]);

  if (!open) return null;

  const trimmed = message.trim();
  const canSubmit = trimmed.length >= 4 && phase !== "sending";
  const currentKind = KINDS.find((item) => item.key === kind) ?? KINDS[0];
  const articleTitle = typeof context.articleTitle === "string" ? context.articleTitle : "";
  const selection = typeof context.selection === "string" ? context.selection : "";
  const view = typeof context.view === "string" ? context.view : "";

  const submit = async () => {
    if (!canSubmit) return;
    setPhase("sending");
    setError(null);
    try {
      const response = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          message: trimmed,
          context: includeContext ? context : {},
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: { message?: string } }
        | null;
      if (!response.ok) {
        throw new Error(payload?.error?.message ?? `提交失败（HTTP ${response.status}）`);
      }
      setTicket({ id: payload?.id ?? null, kind });
      setPhase("done");
      setMessage("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase("error");
    }
  };

  return (
    <div
      className="history-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && phase !== "sending") onClose();
      }}
    >
      <div className="history-panel report-panel" role="dialog" aria-modal="true" aria-label="问题报告">
        <header className="history-head">
          <div className="history-head-text">
            <span className="kicker">问题报告</span>
            <h2>哪里不对，直接告诉我</h2>
            <p>讲解、词典、页面问题都可以报；我会按这里的描述去改。</p>
          </div>
          <button className="history-close" onClick={onClose} aria-label="关闭问题报告" disabled={phase === "sending"}>
            ×
          </button>
        </header>

        <div className="history-body report-body">
          <div className="report-meta">
            <span>
              当前页面：<b>{articleTitle || (view === "quiz" ? "选择题刷题" : view === "map" ? "考点地图" : view === "notes" ? "笔记本" : "真题精读")}</b>
            </span>
            {selection && (
              <span className="report-selection" title={selection}>
                选句：{selection.length > 48 ? `${selection.slice(0, 48)}…` : selection}
              </span>
            )}
          </div>

          <div className="report-kinds" role="group" aria-label="问题类型">
            {KINDS.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`report-kind ${kind === item.key ? "on" : ""}`}
                aria-pressed={kind === item.key}
                title={item.hint}
                onClick={() => setKind(item.key)}
                data-testid={`report-kind-${item.key}`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <label className="report-field">
            <span>具体说明</span>
            <textarea
              ref={areaRef}
              className="report-textarea"
              rows={5}
              maxLength={2000}
              placeholder={`例如：2017 年完型第 3 题的讲解把「〜」译成了……，应该是……；或者划词「書き連ねた」的解释不对。${currentKind.hint ? `（${currentKind.hint}）` : ""}`}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              disabled={phase === "sending"}
              data-testid="report-message"
            />
            <span className="report-counter">{message.length} / 2000</span>
          </label>

          <label className="report-include">
            <input
              type="checkbox"
              checked={includeContext}
              onChange={(event) => setIncludeContext(event.target.checked)}
              disabled={phase === "sending"}
            />
            附带当前页面信息（文章、年份、题型、选句），便于定位
          </label>
          <p className="report-privacy">报告会保存到这个站点的数据库，请不要填写姓名、联系方式等隐私信息。</p>

          {phase === "done" && (
            <div className="report-status ok" role="status" data-testid="report-status">
              已提交{ticket?.id ? `，编号 ${ticket.id.slice(0, 8)}` : ""}。我会按这条描述排查，改好后告诉你。
            </div>
          )}
          {phase === "error" && error && (
            <div className="report-status no" role="status" data-testid="report-status">
              {error}
            </div>
          )}
        </div>

        <footer className="history-foot report-foot">
          <button
            type="button"
            className="btn primary"
            onClick={submit}
            disabled={!canSubmit}
            data-testid="report-submit"
          >
            {phase === "sending" ? "提交中…" : "提交报告"}
          </button>
          <button type="button" className="btn" onClick={onClose} disabled={phase === "sending"}>
            {phase === "done" ? "关闭" : "取消"}
          </button>
        </footer>
      </div>
    </div>
  );
}
