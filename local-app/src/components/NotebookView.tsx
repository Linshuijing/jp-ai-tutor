import { account } from "../account/store";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent } from "react";
import {
  BOOKS,
  addImage,
  bookLabel,
  collect,
  countDuplicateNotes,
  deleteNote,
  exportNotebook,
  imageDataUrl,
  imageUrl,
  importNotebook,
  listNotes,
  newNoteId,
  notebookMemoryOnly,
  saveNote,
  subscribeNotebook,
  type BookKey,
  type Note,
  type NoteImage,
} from "../lib/notebook";
import { noteFrequency, sortNotesByFrequency, type NoteStatHit } from "../lib/noteStats";
import { extractNotes } from "../lib/noteExtract";
import NoteStatsBadge from "./NoteStatsBadge";
import PhoneUploadPanel from "./PhoneUploadPanel";
import { useCollectEnv } from "./collectContext";


interface Props {
  postgraduate:boolean;
  initialNote?:Note;
  /** 点笔记的来源跳回原文 */
  onJump: (articleId: string, start: number, end: number) => void;
  /** 文章 id → 「2019 年 · 完型 · 第 1 篇」 */
  labelOf: (articleId: string) => string;
  /** 去考点地图看某个考点的完整命中 */
  onOpenPoint: (id: string) => void;
  /** 某条笔记的字面出现明细（展开时按需现算） */
  statHitsOf: (note: Note) => NoteStatHit[] | null;
  /** 当前语料指纹：与笔记快照不一致时提示「数据已更新」 */
  currentStamp?: string;
  /** 补算 / 重算旧笔记的统计快照 */
  onBackfill: (mode?: "missing" | "all") => void;
  /** 补算进度（null = 空闲） */
  backfill: { running: boolean; done: number; total: number } | null;
  /** 把同辞书形 / 同考点的重复笔记并成一条 */
  onMergeDuplicates: () => Promise<void>;
}


/** AI 识图产出的可编辑草稿：用户可以先改再入库 */
interface AiDraft {
  id: string;
  book: BookKey;
  title: string;
  body: string;
  include: boolean;
}


function blankNote(book: BookKey): Note {
  const now = Date.now();
  return { id: newNoteId(), book, title: "", body: "", images: [], createdAt: now, updatedAt: now, source: null };
}


/**
 * 笔记本：词汇辨析 / 语法辨析 / 固定搭配三个本子。
 * 每条笔记 = 标题 + 自由文字 + 图片 + 来源链接；可手动新建，也可从划词、讲解、对话里收藏进来。
 */
export default function NotebookView({
  postgraduate,initialNote,
  onJump,
  labelOf,
  onOpenPoint,
  statHitsOf,
  currentStamp,
  onBackfill,
  backfill,
  onMergeDuplicates,
}: Props) {
  const env = useCollectEnv();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [book, setBook] = useState<BookKey>(initialNote?.book??"vocab");
  const [query, setQuery] = useState(initialNote?.title??"");
  const [editing, setEditing] = useState<Note | null>(null);
  /** 正在编辑的是新建的还是已有的笔记，只影响标题文案 */
  const [editorNew, setEditorNew] = useState(false);
  /** 进入编辑时的图片列表：保存时据此清理被删掉的图片数据 */
  const initialImagesRef = useRef<NoteImage[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [confirmMerge, setConfirmMerge] = useState(false);
  /** AI 识图：提示词、运行状态、错误与可编辑草稿 */
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDrafts, setAiDrafts] = useState<AiDraft[] | null>(null);
  const aiListRef = useRef<HTMLDivElement | null>(null);
  /** 编辑器里的「手机扫码上传」面板是否展开 */
  const [phoneOpen, setPhoneOpen] = useState(false);
  /** 每个本子各自记住排序方式：最近更新 / 常考次数 */
  const [sortBy, setSortBy] = useState<Record<BookKey, "recent" | "freq">>({
    vocab: "recent",
    grammar: "recent",
    collocation: "recent",
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [memoryOnly, setMemoryOnly] = useState(false);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const flash = (message: string) => {
    setNotice(message);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3200);
  };

  const refresh = async () => {
    const list = await listNotes();
    setNotes(list);
    setMemoryOnly(notebookMemoryOnly());
  };

  useEffect(() => {
    void refresh();
    return subscribeNotebook(() => void refresh());
  }, []);

  // 图片地址：按需从 IndexedDB 取 Blob 生成 object URL（只在本次会话有效）
  const visibleImages = useMemo(() => {
    const set = new Map<string, NoteImage>();
    for (const note of editing ? [editing] : notes ?? []) {
      for (const image of note.images) set.set(image.id, image);
    }
    return [...set.values()];
  }, [notes, editing]);

  useEffect(() => {
    let cancelled = false;
    for (const image of visibleImages) {
      if (urls[image.id]) continue;
      void imageUrl(image.id).then((url) => {
        if (!cancelled && url) setUrls((prev) => ({ ...prev, [image.id]: url }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [visibleImages, urls]);

  useEffect(() => () => {
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
  }, []);

  const openEditor = (note: Note, isNew: boolean) => {
    setAiDrafts(null);
    setAiError(null);
    setPhoneOpen(false);
    initialImagesRef.current = note.images;
    setEditorNew(isNew);
    setEditing({ ...note, images: [...note.images] });
  };

  const save = async () => {
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) {
      flash("先给这条笔记写个标题（单词、语法或搭配本身）");
      titleRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const removed = initialImagesRef.current.filter((image) => !editing.images.some((i) => i.id === image.id));
      await saveNote({ ...editing, title, body: editing.body }, removed);
      setNotice(`已保存到「${bookLabel(editing.book)}」`);
      setEditing(null);
    } catch (e) {
      flash(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    await deleteNote(id);
    setConfirmDelete(null);
    flash("已删除这条笔记");
  };

  /** AI 识图：把当前编辑器里的图片交给服务端整理成多条笔记草稿 */
  const runAiExtract = async () => {
    if (!editing || aiBusy) return;
    const images = editing.images.slice(0, 4);
    if (images.length === 0) {
      flash("先把要识别的图片插到上面（一次最多 4 张）");
      return;
    }
    setAiBusy(true);
    setAiError(null);
    try {
      const urls: string[] = [];
      for (const image of images) {
        const url = await imageDataUrl(image.id);
        if (url) urls.push(url);
      }
      if (urls.length === 0) throw new Error("图片读取失败，请重新插入图片");
      const notes = await extractNotes({ images: urls, instruction: aiPrompt });
      if (notes.length === 0) throw new Error("AI 没有整理出可用的笔记，可以在提示词里说明要整理什么");
      setAiDrafts(notes.map((note, index) => ({ id: `ai-${Date.now()}-${index}`, ...note, include: true })));
      // 结果在表单下方，生成后滚到可见处，避免用户以为没反应
      window.setTimeout(() => aiListRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
      // 结果在表单下方，生成后滚到可见处，避免用户以为没反应
      window.setTimeout(() => aiListRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
      if (editing.images.length > 4) flash("一次最多识别 4 张，本次用了前 4 张");
    } catch (e) {
      setAiError(e instanceof Error ? e.message : String(e));
    } finally {
      setAiBusy(false);
    }
  };

  const patchDraft = (id: string, patch: Partial<AiDraft>) => {
    setAiDrafts((list) => (list ? list.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)) : list));
  };

  /** 把勾选的草稿逐条入库（走 collect，同名会并入、并顺带写入考频快照） */
  const saveAiDrafts = async () => {
    const chosen = (aiDrafts ?? []).filter((draft) => draft.include && draft.title.trim() && draft.body.trim());
    if (chosen.length === 0) {
      flash("至少勾选一条有标题和内容的笔记");
      return;
    }
    setAiSaving(true);
    let saved = 0;
    try {
      for (const draft of chosen) {
        const title = draft.title.trim();
        const meta = await env.resolveCollectMeta({ title, book: draft.book });
        await collect({ book: draft.book, title, body: draft.body.trim(), source: null, ...meta });
        saved += 1;
      }
      flash(`已加入 ${saved} 条笔记`);
      // 不关弹层：图片和这条笔记还在，用户可以继续补标题/说明后再保存
      setAiDrafts(null);
    } catch (e) {
      flash(`保存失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setAiSaving(false);
    }
  };

  const includedCount = (aiDrafts ?? []).filter((draft) => draft.include).length;

  /**
   * 把新图片并进正在编辑的笔记。用函数式更新：手机扫码的图片是异步到达的，
   * 直接读闭包里的 editing 会把用户刚改的标题/正文覆盖掉。
   */
  const appendImages = (added: NoteImage[]) => {
    if (added.length === 0) return;
    setEditing((current) => (current ? { ...current, images: [...current.images, ...added] } : current));
  };

  const addImages = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (list.length === 0) return;
    const added: NoteImage[] = [];
    for (const file of list) {
      try {
        added.push(await addImage(file, file.name || "图片"));
      } catch {
        flash(`「${file.name}」读取失败，换一张试试`);
      }
    }
    appendImages(added);
  };

  const onPickImages = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) void addImages(event.target.files);
    event.target.value = "";
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files ?? []);
    if (files.some((f) => f.type.startsWith("image/"))) {
      event.preventDefault();
      void addImages(files);
    }
  };

  const onExport = async () => {
    try {
      const blob = await exportNotebook();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const date = new Date();
      link.href = url;
      link.download = `知読笔记本-${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      flash("备份已导出：请妥善保存这个文件");
    } catch (e) {
      flash(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const onImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const result = await importNotebook(file);
      const parts = [`${result.notes} 条笔记`, `${result.images} 张图片`];
      const { quiz, explain, chat, noteQuiz } = result.learning;
      if (quiz || explain || chat) parts.push(`刷题 ${quiz} 题、讲解 ${explain} 条、对话 ${chat} 条`);
      if (noteQuiz) parts.push(`AI 笔记题 ${noteQuiz} 道`);
      flash(`导入完成：${parts.join("、")}`);
      // 旧备份里没有考频快照，导入后补算一次（没有可补的条目会直接返回）
      onBackfill("missing");
    } catch (e) {
      flash(`导入失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const counts = useMemo(() => {
    const map: Record<BookKey, number> = { vocab: 0, grammar: 0, collocation: 0 };
    for (const note of notes ?? []) map[note.book] += 1;
    return map;
  }, [notes]);

  /**
   * 还没有统计快照、或快照语料指纹已过期的笔记数（固定搭配不做统计）。
   * 注意区分「从未算过」（stats === undefined）与「算过但不适用」（stats === null，
   * 句子/搭配类），否则后者会被永久当成待补算。
   */
  const pendingStats = useMemo(
    () =>
      (notes ?? []).filter(
        (note) =>
          note.stats === undefined ||
          Boolean(note.stats && currentStamp && note.stats.dataStamp !== currentStamp),
      ).length,
    [notes, currentStamp],
  );

  /** 与同键笔记重复的条数（同一词的不同活用形曾各建一条） */
  const duplicates = useMemo(() => countDuplicateNotes(notes ?? []), [notes]);

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = (notes ?? [])
      .filter((note) => note.book === book)
      .filter((note) =>
        needle
          ? [note.title, note.body, note.source?.text ?? ""].join("\n").toLowerCase().includes(needle)
          : true,
      );
    // 默认是 store 给的 updatedAt 降序；选「常考次数」时按统计快照重排，没有统计的沉到最后
    return sortBy[book] === "freq" ? sortNotesByFrequency(list) : list;
  }, [notes, book, query, sortBy]);

  /** 当前本子里还没有统计快照的条数（按常考次数排序时会沉到末尾） */
  const shownUnranked = useMemo(
    () => shown.filter((note) => noteFrequency(note.stats) < 0).length,
    [shown],
  );

  if (!notes) return <div className="empty-years">正在打开笔记本……</div>;

  const current = BOOKS.find((b) => b.key === book);

  return (
    <section className="notes" data-testid="notebook-view">
      <header className="drill-head">
        <div className="drill-head-text">
          <span className="kicker">共用笔记本</span>
          <h2>词汇辨析 · 语法辨析 · 固定搭配</h2>
          <p className="notes-sub">
            {account ? "笔记与图片随当前账号同步，也可以导出一份本地备份。" : "游客笔记只保存在这台设备的浏览器里，换设备前请导出备份。"}
          </p>
        </div>
        <div className="drill-actions">
          {backfill?.running && (
            <span className="notes-backfill" role="status">
              补算中 {backfill.done}/{backfill.total}
            </span>
          )}
          {postgraduate && !backfill?.running && pendingStats > 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => onBackfill("missing")}
              title="按词表与考点重算这些笔记的历年出现次数"
              data-testid="notes-backfill"
            >
              补算统计 {pendingStats} 条
            </button>
          )}
          {duplicates > 0 && !confirmMerge && (
            <button type="button" className="btn" onClick={() => setConfirmMerge(true)} data-testid="notes-merge">
              合并重复 {duplicates} 条
            </button>
          )}
          {duplicates > 0 && confirmMerge && (
            <>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setConfirmMerge(false);
                  void onMergeDuplicates();
                }}
                data-testid="notes-merge-confirm"
              >
                确认合并
              </button>
              <button type="button" className="btn" onClick={() => setConfirmMerge(false)}>
                取消
              </button>
            </>
          )}
          <button type="button" className="btn" onClick={() => void onExport()} disabled={(notes ?? []).length === 0} data-testid="notes-export">
            导出备份
          </button>
          <button type="button" className="btn" onClick={() => importRef.current?.click()} data-testid="notes-import">
            导入备份
          </button>
          <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={onImport} />
          <button type="button" className="btn primary" onClick={() => openEditor(blankNote(book), true)} data-testid="notes-new">
            新建
          </button>
        </div>
      </header>

      {notice && (
        <div className="selection-hint" role="status">
          {notice}
        </div>
      )}
      {memoryOnly && (
        <div className="selection-hint" role="status">
          当前浏览器无法持久保存笔记本，关闭页面后会丢失；可用「导出备份」先把内容存成文件。
        </div>
      )}

      <div className="notes-tabs" role="tablist" aria-label="选择本子">
        {BOOKS.map((b) => (
          <button
            key={b.key}
            type="button"
            role="tab"
            aria-selected={book === b.key}
            className={`notes-tab ${book === b.key ? "on" : ""}`}
            onClick={() => {
              setBook(b.key);
              setQuery("");
            }}
            data-testid={`notes-tab-${b.key}`}
          >
            {b.label}
            <span>{counts[b.key]}</span>
          </button>
        ))}
        <input
          className="notes-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜标题、笔记内容或原句…"
          aria-label="搜索笔记本"
        />
      </div>
      <div className="notes-hint-row">
        <p className="notes-hint">
          {current?.hint}。点「新建」可以自己录入知识点，写文字、贴图都行。
          {postgraduate && (notes ?? []).length > 0 && !backfill?.running && (
            <button type="button" className="notes-link" onClick={() => onBackfill("all")} data-testid="notes-recompute">
              重算全部统计
            </button>
          )}
          {sortBy[book] === "freq" && shownUnranked > 0 && (
            <span className="notes-hint-extra">（{shownUnranked} 条还没有统计，排在最后）</span>
          )}
        </p>
        {postgraduate && <div className="notes-sort" role="group" aria-label="排序方式" data-testid="notes-sort">
          <span>排序</span>
          <button
            type="button"
            className={sortBy[book] === "recent" ? "on" : ""}
            aria-pressed={sortBy[book] === "recent"}
            onClick={() => setSortBy((prev) => ({ ...prev, [book]: "recent" }))}
            data-testid="notes-sort-recent"
          >
            最近更新
          </button>
          <button
            type="button"
            className={sortBy[book] === "freq" ? "on" : ""}
            aria-pressed={sortBy[book] === "freq"}
            title="按历年真题里的常考次数排序：单词看出现处数，语法看考点考查处数，固定搭配看出现处数"
            onClick={() => setSortBy((prev) => ({ ...prev, [book]: "freq" }))}
            data-testid="notes-sort-freq"
          >
            常考次数
          </button>
        </div>}
      </div>

      {shown.length === 0 ? (
        <div className="drill-card drill-empty">
          <h3 className="drill-title">{query ? "没有搜到相关笔记" : `「${current?.label}」还是空的`}</h3>
          <p className="drill-line">
            {query
              ? "换个关键词试试。"
              : "划选单词或句子点「☆ 收藏」会收进这里；也可以点「新建」手动录入一条。"}
          </p>
          {!query && (
            <div className="drill-actions">
              <button type="button" className="btn primary" onClick={() => openEditor(blankNote(book), true)}>
                新建一条
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="notes-list">
          {shown.map((note) => (
            <article className="note-card" key={note.id} data-testid="note-card">
              <header className="note-head">
                <h3 className="jp">{note.title}</h3>
                {postgraduate && <NoteStatsBadge
                  note={note}
                  onJump={onJump}
                  onOpenPoint={onOpenPoint}
                  statHitsOf={statHitsOf}
                  currentStamp={currentStamp}
                />}
                <div className="note-actions">
                  {confirmDelete === note.id ? (
                    <>
                      <button type="button" className="btn" onClick={() => void remove(note.id)}>
                        确认删除
                      </button>
                      <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>
                        取消
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn" onClick={() => openEditor(note, false)} data-testid="note-edit">
                        编辑
                      </button>
                      <button type="button" className="btn" onClick={() => setConfirmDelete(note.id)}>
                        删除
                      </button>
                    </>
                  )}
                </div>
              </header>
              {note.source && (
                <button
                  type="button"
                  className="note-source"
                  onClick={() => onJump(note.source!.articleId, note.source!.start, note.source!.end)}
                  title="回到原文定位"
                  data-testid="note-source"
                >
                  {labelOf(note.source.articleId)}
                  {note.source.text.length <= 60 ? ` · ${note.source.text}` : ` · ${note.source.text.slice(0, 60)}…`} ↗
                </button>
              )}
              {note.body && <p className="note-body">{note.body}</p>}
              {note.images.length > 0 && (
                <div className="note-images">
                  {note.images.map((image) =>
                    urls[image.id] ? (
                      <a key={image.id} href={urls[image.id]} target="_blank" rel="noreferrer" title={image.name}>
                        <img src={urls[image.id]} alt={image.name} />
                      </a>
                    ) : (
                      <span key={image.id} className="note-image-loading">
                        图片加载中…
                      </span>
                    ),
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {editing && (
        <div
          className="history-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(null);
          }}
        >
          <div className="history-panel note-editor" role="dialog" aria-modal="true" aria-label="编辑笔记">
            <header className="history-head">
              <div className="history-head-text">
                <span className="kicker">{editorNew ? "新建笔记" : "编辑笔记"}</span>
                <h2>{editorNew ? "记一条自己的知识点" : "补充、修改这条笔记"}</h2>
              </div>
              <button className="history-close" onClick={() => setEditing(null)} aria-label="关闭编辑">
                ×
              </button>
            </header>
            <div className="history-body note-form">
              <label className="note-field">
                放进哪个本子
                <select
                  className="picker"
                  value={editing.book}
                  onChange={(e) => setEditing({ ...editing, book: e.target.value as BookKey })}
                >
                  {BOOKS.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="note-field">
                标题
                <input
                  ref={titleRef}
                  autoFocus
                  type="text"
                  value={editing.title}
                  placeholder="单词、语法或搭配，例如：ために"
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  data-testid="note-title"
                />
              </label>
              <label className="note-field">
                笔记内容
                <textarea
                  rows={7}
                  value={editing.body}
                  placeholder="写辨析、例句、易错点……也可以直接把截图粘贴到这里"
                  onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                  onPaste={onPaste}
                  data-testid="note-body"
                />
              </label>
              <div className="note-field">
                图片
                <div className="note-edit-images">
                  {editing.images.map((image) => (
                    <span key={image.id} className="note-edit-image">
                      {urls[image.id] ? <img src={urls[image.id]} alt={image.name} /> : <span>…</span>}
                      <button
                        type="button"
                        aria-label={`移除图片 ${image.name}`}
                        onClick={() => setEditing({ ...editing, images: editing.images.filter((i) => i.id !== image.id) })}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <button type="button" className="btn" onClick={() => fileInputRef.current?.click()} data-testid="note-add-image">
                    插入图片
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setPhoneOpen((open) => !open)}
                    aria-expanded={phoneOpen}
                    data-testid="note-phone-upload"
                  >
                    手机扫码上传
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/*" multiple hidden onChange={onPickImages} />
                </div>
                <span className="note-field-hint">图片会排在文字后面；过大的图会自动压缩到最长边 1280。</span>
                {phoneOpen && (
                  <PhoneUploadPanel onImages={(files) => void addImages(files)} onClose={() => setPhoneOpen(false)} />
                )}
              </div>

              <div className="note-field note-ai" data-testid="note-ai">
                <span>AI 识图转笔记</span>
                <p className="note-field-hint">
                  插好讲义或笔记截图后，让 AI 读图并按语法点拆成多条笔记；一条语法一条，生成后可以逐条修改再入库。
                </p>
                <textarea
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="可选：先写一段要求，例如「只整理语法点，每条给出接续和两个例句」「标题统一写成 ～てしまう 这种形式」「单词表按词条拆，动词要标词性」"
                  data-testid="note-ai-prompt"
                />
                <div className="note-ai-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void runAiExtract()}
                    disabled={aiBusy || editing.images.length === 0}
                    data-testid="note-ai-run"
                  >
                    {aiBusy ? "识别中…" : `AI 整理成笔记${editing.images.length > 0 ? `（${Math.min(editing.images.length, 4)} 张图）` : ""}`}
                  </button>
                  {aiDrafts && (
                    <button type="button" className="btn" onClick={() => setAiDrafts(null)}>
                      清空结果
                    </button>
                  )}
                  {editing.images.length === 0 && <span className="note-field-hint">先插入图片才能识图</span>}
                  {aiError && (
                    <span className="note-ai-error" role="alert">
                      {aiError}
                    </span>
                  )}
                </div>

                {aiDrafts && aiDrafts.length > 0 && (
                  <div className="note-ai-list" ref={aiListRef} data-testid="note-ai-drafts">
                    <div className="note-ai-list-head">
                      <span>
                        识别出 <b>{aiDrafts.length}</b> 条，已勾选 <b>{includedCount}</b> 条；改完点右侧「加入笔记本」（不是弹层底部的「保存」）。
                      </span>
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => void saveAiDrafts()}
                        disabled={aiSaving || includedCount === 0}
                        data-testid="note-ai-save-top"
                      >
                        {aiSaving ? "保存中…" : `加入笔记本（${includedCount} 条）`}
                      </button>
                    </div>
                    {aiDrafts.map((draft) => (
                      <div className={`note-ai-card${draft.include ? "" : " off"}`} key={draft.id}>
                        <div className="note-ai-card-head">
                          <label className="note-ai-include">
                            <input
                              type="checkbox"
                              checked={draft.include}
                              onChange={(e) => patchDraft(draft.id, { include: e.target.checked })}
                            />
                            收录
                          </label>
                          <select
                            className="picker"
                            value={draft.book}
                            onChange={(e) => patchDraft(draft.id, { book: e.target.value as BookKey })}
                            aria-label="放进哪个本子"
                          >
                            {BOOKS.map((b) => (
                              <option key={b.key} value={b.key}>
                                {b.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setAiDrafts((list) => (list ? list.filter((d) => d.id !== draft.id) : list))}
                          >
                            删除
                          </button>
                        </div>
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => patchDraft(draft.id, { title: e.target.value })}
                          placeholder="标题（语法形式/词条）"
                          data-testid="note-ai-title"
                        />
                        <textarea
                          rows={5}
                          value={draft.body}
                          onChange={(e) => patchDraft(draft.id, { body: e.target.value })}
                          placeholder="接续、意义、例句、翻译……"
                          data-testid="note-ai-body"
                        />
                      </div>
                    ))}
                    <div className="note-ai-save">
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => void saveAiDrafts()}
                        disabled={aiSaving || includedCount === 0}
                        data-testid="note-ai-save"
                      >
                        {aiSaving ? "保存中…" : `加入笔记本（${includedCount} 条）`}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <footer className="history-foot note-form-foot">
              <button type="button" className="btn" onClick={() => setEditing(null)} disabled={saving}>
                取消
              </button>
              <button type="button" className="btn primary" onClick={() => void save()} disabled={saving} data-testid="note-save">
                {saving ? "保存中…" : "保存"}
              </button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}
