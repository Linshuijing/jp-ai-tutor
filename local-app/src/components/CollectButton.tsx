import { useEffect, useRef, useState } from "react";
import { BOOKS, collect, type BookKey, type CollectDraft } from "../lib/notebook";
import { useCollectEnv, type CollectMeta } from "./collectContext";


interface Props {
  /** 收藏内容：标题、正文、来源（来源可为空：手动整理的条目） */
  draft: Omit<CollectDraft, "book">;
  /** 默认收入哪个本子：单词 → 词汇辨析，句子/语法 → 语法辨析 */
  defaultBook: BookKey;
  /** 保存后通知外层（弹提示、刷新计数） */
  onSaved: (book: BookKey, title: string, created: boolean) => void;
  /** 语法点绑定的考点 id：用于按考点归并并统计考频 */
  pointId?: string | null;
  label?: string;
  className?: string;
}


/**
 * 收藏按钮：点一下展开三个本子，选一个收入笔记本。
 * 固定搭配没有自动判据，所以统一走「选本子」这一步，默认本子排在第一个。
 * 按钮按下时不抢走正文选区（与划词卡片同理）。
 */
export default function CollectButton({ draft, defaultBook, onSaved, pointId = null, label = "收藏", className }: Props) {
  const env = useCollectEnv();
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // 点到菜单外面、按 Esc 都收起菜单
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const pick = async (book: BookKey) => {
    if (busy) return;
    setBusy(true);
    try {
      // 先解析归并键与考频快照；失败也让收藏照常完成，只是没有统计标记
      let meta: CollectMeta = { key: draft.title.trim(), kind: "text", stats: null };
      try {
        meta = await env.resolveCollectMeta({
          title: draft.title,
          book,
          pointId,
          selection: draft.source
            ? { text: draft.source.text, start: draft.source.start, end: draft.source.end }
            : null,
          sourceArticleId: draft.source?.articleId ?? null,
        });
      } catch {
        /* 统计是附加信息，不能拦住收藏 */
      }
      const { created } = await collect({ ...draft, book, ...meta });
      onSaved(book, draft.title, created);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`collect ${className ?? ""}`} ref={rootRef}>
      <button
        type="button"
        className="collect-btn"
        aria-expanded={open}
        aria-haspopup="menu"
        title="收入笔记本"
        data-testid="collect-btn"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true">☆</span> {label}
      </button>
      {open && (
        <span className="collect-menu" role="menu" data-testid="collect-menu">
          <span className="collect-menu-title">收入哪个本子</span>
          {BOOKS.map((book) => (
            <button
              key={book.key}
              type="button"
              role="menuitem"
              className={book.key === defaultBook ? "default" : ""}
              disabled={busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => void pick(book.key)}
              data-testid={`collect-${book.key}`}
            >
              {book.label}
              {book.key === defaultBook ? <em>默认</em> : null}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
