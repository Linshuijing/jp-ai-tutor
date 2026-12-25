import { account } from "../account/store";
import { useEffect, useRef } from "react";
import type { HistoryEntry } from "../lib/history";
import { formatClock, groupByDay } from "../lib/history";


interface Props {
  open: boolean;
  entries: HistoryEntry[];
  /** 文章 id → 「2020 年 · 阅读 · 第 1 篇」这类短标签 */
  labelOf: (articleId: string) => string;
  onClose: () => void;
  onPick: (entry: HistoryEntry) => void;
}


/**
 * 学习记录面板：跨文章查看讲解与提问，点任意一条跳回对应文章。
 * 只读汇总，不修改任何存储。
 */
export default function HistoryPanel({ open, entries, labelOf, onClose, onPick }: Props) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // 打开时把焦点移进面板、锁定背景滚动，Esc 关闭；关闭后焦点回到触发按钮
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.({ preventScroll: true });
    };
  }, [open, onClose]);

  if (!open) return null;

  const groups = groupByDay(entries);

  return (
    <div
      className="history-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} className="history-panel" role="dialog" aria-modal="true" aria-label="学习记录">
        <header className="history-head">
          <div className="history-head-text">
            <span className="kicker">学习记录</span>
            <h2>最近学过什么</h2>
            <p>
              共 {entries.length} 条 · {account ? "随账号同步" : "只保存在这台设备的浏览器里"}
            </p>
          </div>
          <button ref={closeRef} className="history-close" onClick={onClose} aria-label="关闭学习记录">
            ×
          </button>
        </header>

        {entries.length === 0 ? (
          <div className="history-empty">
            <p>还没有记录。</p>
            <p>划选句子点「讲解本句」，或者点「问 AI」提问，都会记在这里。</p>
          </div>
        ) : (
          <div className="history-body">
            {groups.map((group) => (
              <section className="history-group" key={group.key}>
                <h3 className="history-day">
                  {group.label}
                  <span>{group.items.length}</span>
                </h3>
                <div className="history-items">
                  {group.items.map((item) => (
                    <button
                      type="button"
                      className={`history-item ${item.kind}`}
                      key={item.key}
                      onClick={() => onPick(item)}
                      title={item.kind === "explain" ? "回到原文并展开这条讲解" : "回到这篇文章继续追问"}
                    >
                      <span className="history-row">
                        <span className="history-kind">{item.kind === "explain" ? "讲解" : "提问"}</span>
                        <span className="history-time">{formatClock(item.at)}</span>
                        <span className="history-article">{labelOf(item.articleId)}</span>
                      </span>
                      {item.quote && <span className="history-quote">{item.quote}</span>}
                      <span className="history-text">{item.text}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <footer className="history-foot">换设备或清理浏览器数据后记录不可恢复</footer>
      </div>
    </div>
  );
}
