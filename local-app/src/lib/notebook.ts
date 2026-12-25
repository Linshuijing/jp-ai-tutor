import { account, byPrefix, studyStore } from "../account/store";
/**
 * 笔记本：三个本子（词汇辨析 / 语法辨析 / 固定搭配）的浏览器本地存储。
 *
 * 游客模式存在 IndexedDB（`jp203-notebook`）：笔记在 `notes`，图片以 Blob 存在 `assets`，
 * 图片不进 localStorage（那里放不下几张贴图）。登录后按账号存入 SQLite ——
 * 数据跟着「浏览器 + 网址」走，所以提供导出 / 导入备份文件。
 *
 * IndexedDB 不可用（隐私模式等）时退回内存态：本次会话可用，刷新丢失，界面会提示。
 */

import { duplicateNoteGroups, mergeNoteGroup, noteIdentity } from "../../shared/note-merge.mjs";
import { importLearning, readLearning, type LearningCounts } from "./learning";

export type BookKey = "vocab" | "grammar" | "collocation";

/**
 * 笔记的语义类型：
 * - word：词表收录的单词，按**辞书形**归并（食べた / 食べる 是同一条）
 * - grammar：绑定到考点的语法点，按 `point:<id>` 归并
 * - text：句子、搭配等不做考频统计的条目
 */
export type NoteKind = "word" | "grammar" | "text";

/** 一面的统计：处数 / 覆盖篇数 / 分年计数 */
export interface NoteStatSide {
  total: number;
  articleCount: number;
  byYear: Record<string, number>;
}

/**
 * 统计快照：收藏那一刻算好写进笔记，打开笔记本不用再扫 18 万字语料。
 * 明细（原句、年份、篇目）不存快照，展开时按需现算，避免笔记库膨胀。
 */
export interface NoteStats {
  v: 1;
  kind: NoteKind;
  /** word → 辞书形；grammar → `point:<考点 id>`；text → 标题 */
  key: string;
  /** 语料指纹（文章数/年份/词表/考点版本），用于提示快照是否过期 */
  dataStamp: string;
  computedAt: number;
  /** 检索用词形（单词：辞书形 + 活用形） */
  forms?: string[];
  pointId?: string;
  /** 语法点的字面形式快照（无字面形式的考点为空） */
  patterns?: string[];
  /** 字面出现（与划词「历年出现」同口径） */
  occur?: NoteStatSide | null;
  /** 考点考查处数（同句/同题只计一次，来自考点索引） */
  point?: NoteStatSide | null;
}


export const BOOKS: { key: BookKey; label: string; hint: string }[] = [
  { key: "vocab", label: "词汇辨析", hint: "划词收藏的单词自动进这里" },
  { key: "grammar", label: "语法辨析", hint: "讲解里的语法点、收藏的句子进这里" },
  { key: "collocation", label: "固定搭配", hint: "手动选择收进来的搭配与词组" },
];

export const bookLabel = (key: BookKey): string => BOOKS.find((b) => b.key === key)?.label ?? key;

export interface NoteImage {
  id: string;
  name: string;
  type: string;
}

/** 收藏来源：哪篇文章的哪一段，可跳回原文 */
export interface NoteSource {
  articleId: string;
  start: number;
  end: number;
  text: string;
}

export interface Note {
  id: string;
  book: BookKey;
  title: string;
  body: string;
  images: NoteImage[];
  createdAt: number;
  updatedAt: number;
  source: NoteSource | null;
  /** 合并键（辞书形 / `point:<id>`）；旧笔记没有，退回标题 */
  key?: string;
  kind?: NoteKind;
  /** 收藏时写入的考频快照；旧笔记为 undefined，补算后填充 */
  stats?: NoteStats | null;
}

/** 收藏时带入的内容：标题、正文、来源，以及可选的归并键与统计快照 */
export interface CollectDraft {
  book: BookKey;
  title: string;
  body: string;
  source: NoteSource | null;
  key?: string;
  kind?: NoteKind;
  stats?: NoteStats | null;
}

const DB_NAME = "jp203-notebook";
const DB_VERSION = 1;
const STORE_NOTES = "notes";
const STORE_ASSETS = "assets";
/** 单张图片最长边 */
const IMAGE_MAX_SIDE = 1280;
const IMAGE_QUALITY = 0.82;
/** 小于这个体积的 JPEG/PNG 原样保存，不重新编码 */
const IMAGE_KEEP_BYTES = 250 * 1024;

let dbPromise: Promise<IDBDatabase | null> | null = null;
/** 内存态回退（IndexedDB 不可用时） */
const memoryNotes = new Map<string, Note>();
const memoryAssets = new Map<string, Blob>();
let memoryMode = false;
const urlCache = new Map<string, string>();
const listeners = new Set<() => void>();

export function notebookMemoryOnly(): boolean {
  return memoryMode;
}

export function subscribeNotebook(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch {
        resolve(null);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NOTES)) db.createObjectStore(STORE_NOTES, { keyPath: "id" });
        if (!db.objectStoreNames.contains(STORE_ASSETS)) db.createObjectStore(STORE_ASSETS, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB 请求失败"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB 事务失败"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB 事务中止"));
  });
}

export const newNoteId = (): string =>
  `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

function sortByUpdated(list: Note[]): Note[] {
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** 全部笔记（新→旧）。结构不合法的条目直接丢弃，避免历史坏数据把面板打挂。 */
export async function listNotes(): Promise<Note[]> {
  if (account) return sortByUpdated(byPrefix("note/").map(([, value]) => coerceNote(JSON.parse(value)))
    .filter((note): note is Note => note !== null));
  if (memoryMode) return sortByUpdated([...memoryNotes.values()]);
  const db = await openDb();
  if (!db) {
    memoryMode = true;
    return sortByUpdated([...memoryNotes.values()]);
  }
  const tx = db.transaction(STORE_NOTES, "readonly");
  const all = (await requestToPromise(tx.objectStore(STORE_NOTES).getAll())) as unknown[];
  return sortByUpdated(all.map(coerceNote).filter((n): n is Note => n !== null));
}

function isStatSide(value: unknown): value is NoteStatSide {
  if (!value || typeof value !== "object") return false;
  const side = value as NoteStatSide;
  return (
    typeof side.total === "number" &&
    typeof side.articleCount === "number" &&
    Boolean(side.byYear) &&
    typeof side.byYear === "object" &&
    Object.values(side.byYear).every((n) => typeof n === "number")
  );
}

function isValidStats(value: unknown): value is NoteStats {
  if (!value || typeof value !== "object") return false;
  const stats = value as NoteStats;
  const kinds: NoteKind[] = ["word", "grammar", "text"];
  return (
    stats.v === 1 &&
    kinds.includes(stats.kind) &&
    typeof stats.key === "string" &&
    typeof stats.dataStamp === "string" &&
    typeof stats.computedAt === "number" &&
    (stats.occur === undefined || stats.occur === null || isStatSide(stats.occur)) &&
    (stats.point === undefined || stats.point === null || isStatSide(stats.point)) &&
    (stats.forms === undefined || Array.isArray(stats.forms)) &&
    (stats.patterns === undefined || Array.isArray(stats.patterns))
  );
}

function isValidNote(value: unknown): value is Note {
  if (!value || typeof value !== "object") return false;
  const note = value as Note;
  return (
    typeof note.id === "string" &&
    BOOKS.some((b) => b.key === note.book) &&
    typeof note.title === "string" &&
    typeof note.body === "string" &&
    Array.isArray(note.images) &&
    typeof note.createdAt === "number" &&
    typeof note.updatedAt === "number"
  );
}

/**
 * 读入时归一化：基础字段不合法才丢弃整条；
 * `key / kind / stats` 只是附加信息，坏了就剥掉，不能让整条笔记消失。
 */
function coerceNote(value: unknown): Note | null {
  if (!isValidNote(value)) return null;
  const note: Note = { ...value, source: value.source ?? null };
  if (note.key !== undefined && typeof note.key !== "string") delete note.key;
  if (note.kind !== undefined && !["word", "grammar", "text"].includes(note.kind)) delete note.kind;
  if (note.stats !== undefined && note.stats !== null && !isValidStats(note.stats)) note.stats = null;
  return note;
}

/** 底层写入：不触碰 updatedAt（补算 / 合并整理时用）。 */
async function putNote(note: Note): Promise<void> {
  if (account) return studyStore.setItem("note/" + note.id, JSON.stringify(note));
  if (memoryMode) {
    memoryNotes.set(note.id, note);
    return;
  }
  const db = await openDb();
  if (!db) {
    memoryMode = true;
    memoryNotes.set(note.id, note);
    return;
  }
  const tx = db.transaction(STORE_NOTES, "readwrite");
  tx.objectStore(STORE_NOTES).put(note);
  await txDone(tx);
}

/** 新建或更新一条笔记；被移除的图片连同数据一起清掉。 */
export async function saveNote(note: Note, removedImages: NoteImage[] = []): Promise<void> {
  const next: Note = { ...note, updatedAt: Date.now() };
  for (const image of removedImages) await deleteAsset(image.id);
  await putNote(next);
  notify();
}

/**
 * 只补写派生字段（合并键 / 类型 / 统计快照），保留 updatedAt。
 * 补算若走了 saveNote，旧笔记会被顶到列表最前，把用户的排序打乱。
 */
export async function patchNote(
  id: string,
  patch: { key?: string; kind?: NoteKind; stats?: NoteStats | null },
  options: { base?: Note; silent?: boolean } = {},
): Promise<Note | null> {
  const existing =
    options.base && options.base.id === id ? options.base : (await listNotes()).find((n) => n.id === id);
  if (!existing) return null;
  const next: Note = { ...existing };
  if (patch.key !== undefined) next.key = patch.key;
  if (patch.kind !== undefined) next.kind = patch.kind;
  if (patch.stats !== undefined) next.stats = patch.stats;
  await putNote(next);
  if (!options.silent) notify();
  return next;
}

/** 批量补写后统一通知订阅者：补算几十条时不必每条都刷新一次列表 */
export function notifyNotebook(): void {
  notify();
}

export async function deleteNote(id: string): Promise<void> {
  if (account) {
    const note = (await listNotes()).find(n => n.id === id);
    for (const image of note?.images ?? []) await deleteAsset(image.id);
    return deleteNoteRecord(id);
  }
  if (memoryMode) {
    const note = memoryNotes.get(id);
    for (const image of note?.images ?? []) memoryAssets.delete(image.id);
    memoryNotes.delete(id);
  } else {
    const db = await openDb();
    if (!db) {
      memoryMode = true;
      const note = memoryNotes.get(id);
      for (const image of note?.images ?? []) memoryAssets.delete(image.id);
      memoryNotes.delete(id);
    } else {
      const tx = db.transaction([STORE_NOTES, STORE_ASSETS], "readwrite");
      const store = tx.objectStore(STORE_NOTES);
      const existing = (await requestToPromise(store.get(id))) as Note | undefined;
      for (const image of existing?.images ?? []) tx.objectStore(STORE_ASSETS).delete(image.id);
      store.delete(id);
      await txDone(tx);
    }
  }
  notify();
}

/**
 * 收藏：同一个本子里已有同一合并键的笔记就并进去（正文逐行去重追加、图片与来源保留），
 * 否则新建。返回「是否新建」。
 *
 * 合并键（key）：单词用辞书形，语法点用 `point:<id>`，其余用标题。
 * 因此「食べた」后再收藏「食べる」会并入同一条，考频也按同一个词统一统计。
 */
export async function collect(draft: CollectDraft): Promise<{ note: Note; created: boolean }> {
  const all = await listNotes();
  const title = draft.title.trim();
  const key = (draft.key ?? title).trim();
  const identity = `${draft.book}\u0000${key}`;
  const existing = all.find((n) => noteIdentity(n) === identity);
  const body = draft.body.trim();
  if (existing) {
    const lines = existing.body.split("\n").map((l) => l.trim()).filter(Boolean);
    for (const line of body.split("\n").map((l) => l.trim()).filter(Boolean)) {
      if (!lines.includes(line)) lines.push(line);
    }
    const note: Note = {
      ...existing,
      body: lines.join("\n"),
      key: existing.key ?? key,
      kind: existing.kind ?? draft.kind,
      stats: draft.stats ?? existing.stats ?? null,
      source: existing.source ?? draft.source,
    };
    await saveNote(note);
    return { note, created: false };
  }
  const now = Date.now();
  const note: Note = {
    id: newNoteId(),
    book: draft.book,
    title,
    body,
    images: [],
    createdAt: now,
    updatedAt: now,
    source: draft.source,
    key,
    kind: draft.kind ?? "text",
    stats: draft.stats ?? null,
  };
  await saveNote(note);
  return { note, created: true };
}

/** 只删笔记记录，不动 `assets` 里的图片（合并时被吸收的图片已并入新笔记）。 */
export async function deleteNoteRecord(id: string): Promise<void> {
  if (account) {
    studyStore.removeItem("note/" + id);
    notify();
    return;
  }
  if (memoryMode) {
    memoryNotes.delete(id);
  } else {
    const db = await openDb();
    if (!db) {
      memoryMode = true;
      memoryNotes.delete(id);
    } else {
      const tx = db.transaction(STORE_NOTES, "readwrite");
      tx.objectStore(STORE_NOTES).delete(id);
      await txDone(tx);
    }
  }
  notify();
}

/** 当前有多少条笔记与同键笔记重复（补算后调用，用于界面提示）。 */
export function countDuplicateNotes(notes: Note[]): number {
  let extra = 0;
  for (const group of duplicateNoteGroups(notes)) extra += group.length - 1;
  return extra;
}

/**
 * 把同键的重复笔记并成一条（存量数据修复：同一词的不同活用形曾各建一条）。
 * 图片并集保留，只删被吸收的笔记记录、不删图片资源。
 */
export async function mergeNotesByKey(): Promise<{ merged: number; absorbed: number }> {
  const all = await listNotes();
  let merged = 0;
  let absorbed = 0;
  for (const group of duplicateNoteGroups(all)) {
    const result = mergeNoteGroup(group) as { note: Note; absorbedIds: string[] };
    await putNote(result.note);
    for (const id of result.absorbedIds) {
      await deleteNoteRecord(id);
      absorbed += 1;
    }
    merged += 1;
  }
  notify();
  return { merged, absorbed };
}

async function deleteAsset(id: string): Promise<void> {
  const url = urlCache.get(id);
  if (url) URL.revokeObjectURL(url);
  urlCache.delete(id);
  if (account) return studyStore.removeItem("image/" + id);
  if (memoryMode) {
    memoryAssets.delete(id);
    return;
  }
  const db = await openDb();
  if (!db) return;
  const tx = db.transaction(STORE_ASSETS, "readwrite");
  tx.objectStore(STORE_ASSETS).delete(id);
  await txDone(tx);
}

/** 读入一张图片：过大或非 JPEG/PNG 的先压到最长边 1280 的 JPEG，再存进 IndexedDB。 */
export async function addImage(file: Blob, name = "图片"): Promise<NoteImage> {
  const blob = await shrinkImage(file);
  const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  await storeImage(id, blob);
  return { id, name, type: blob.type || "image/jpeg" };
}

async function storeImage(id: string, blob: Blob) {
  if (account) return studyStore.setItem("image/" + id, JSON.stringify({ type: blob.type, data: await blobToBase64(blob) }));
  const record = { id, blob };
  if (memoryMode) {
    memoryAssets.set(id, blob);
  } else {
    const db = await openDb();
    if (!db) {
      memoryMode = true;
      memoryAssets.set(id, blob);
    } else {
      const tx = db.transaction(STORE_ASSETS, "readwrite");
      tx.objectStore(STORE_ASSETS).put(record);
      await txDone(tx);
    }
  }
}

async function shrinkImage(file: Blob): Promise<Blob> {
  const isPlain = file.type === "image/jpeg" || file.type === "image/png";
  if (isPlain && file.size <= IMAGE_KEEP_BYTES) return file;
  if (file.type === "image/gif" || file.type === "image/svg+xml") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", IMAGE_QUALITY));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

/** 图片的临时地址（object URL，进程内缓存；不在 IndexedDB 里存 base64）。 */
export async function imageUrl(id: string): Promise<string | null> {
  const cached = urlCache.get(id);
  if (cached) return cached;
  const blob = await readAsset(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

/** 图片的 data URL：AI 识图接口需要 base64，不放进 urlCache 避免大字符串常驻 */
export async function imageDataUrl(id: string): Promise<string | null> {
  const blob = await readAsset(id);
  if (!blob) return null;
  const data = await blobToBase64(blob);
  return `data:${blob.type || "image/jpeg"};base64,${data}`;
}


function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? "").split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(data: string, type: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function readAsset(id: string): Promise<Blob | undefined> {
  if (account) {
    const raw = studyStore.getItem("image/" + id);
    if (!raw) return undefined;
    const {type, data} = JSON.parse(raw);
    return base64ToBlob(data, type);
  }
  if (memoryMode) return memoryAssets.get(id);
  const db = await openDb();
  if (!db) return undefined;
  const tx = db.transaction(STORE_ASSETS, "readonly");
  const record = (await requestToPromise(tx.objectStore(STORE_ASSETS).get(id))) as { blob: Blob } | undefined;
  return record?.blob;
}

/** 导出全部笔记（含图片）为一个 JSON 备份文件。 */
export async function exportNotebook(): Promise<Blob> {
  const notes = await listNotes();
  const images: Record<string, { name: string; type: string; data: string }> = {};
  for (const note of notes) {
    for (const image of note.images) {
      const blob = await readAsset(image.id);
      if (blob) images[image.id] = { name: image.name, type: image.type, data: await blobToBase64(blob) };
    }
  }
  // v3：连同刷题 / 讲解 / 对话记录一起导出（换域名、换设备后能整套搬走）
  const payload = {
    app: "jp203-notebook",
    v: 3,
    exportedAt: new Date().toISOString(),
    notes,
    images,
    learning: readLearning(),
  };
  return new Blob([JSON.stringify(payload, null, 1)], { type: "application/json" });
}

/** 导入备份：按 id 合并，备份里较新的覆盖本地，图片缺失的条目保留文字。 */
export async function importNotebook(file: Blob): Promise<{ notes: number; images: number; learning: LearningCounts }> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("不是有效的备份文件（无法解析 JSON）");
  }
  const payload = parsed as {
    app?: string;
    notes?: unknown;
    images?: Record<string, { type?: string; data?: string }>;
    learning?: unknown;
  };
  if (!payload || payload.app !== "jp203-notebook" || !Array.isArray(payload.notes)) {
    throw new Error("不是笔记本备份文件");
  }
  let noteCount = 0;
  let imageCount = 0;
  const local = new Map((await listNotes()).map((n) => [n.id, n]));
  for (const raw of payload.notes) {
    // v1 / v2 备份都接受：v1 没有 key/kind/stats，导入后由界面触发补算
    const incoming = coerceNote(raw);
    if (!incoming) continue;
    const existing = local.get(incoming.id);
    // 两边都有时取更新的一方，不拿旧备份盖掉新改动
    if (existing && existing.updatedAt >= incoming.updatedAt) continue;
    const images: NoteImage[] = [];
    for (const image of incoming.images) {
      const backup = payload.images?.[image.id];
      if (!backup?.data) continue;
      const blob = base64ToBlob(backup.data, backup.type || image.type);
      await storeImage(image.id, blob);
      images.push(image);
      imageCount += 1;
    }
    await saveNote({ ...incoming, images });
    noteCount += 1;
  }

  // 学习记录（刷题 / 讲解 / 对话）按 id 合并，旧备份没有这一段时结果全为 0
  const learning = importLearning(payload.learning);
  return { notes: noteCount, images: imageCount, learning };
}

/** 只由账户页的显式迁移操作调用。保留游客原件，不覆盖账号已有笔记。 */
export async function importGuestNotes() {
  if (!account) return 0;
  const db = await openDb();
  if (!db) throw new Error("无法读取本机笔记。");
  const tx = db.transaction([STORE_NOTES, STORE_ASSETS], "readonly");
  const [notes, assets] = await Promise.all([
    requestToPromise(tx.objectStore(STORE_NOTES).getAll()),
    requestToPromise(tx.objectStore(STORE_ASSETS).getAll()),
  ]);
  const images = new Map(assets.map(a => [a.id, a.blob]));
  let count = 0;
  for (const raw of notes) {
    const note = coerceNote(raw);
    if (!note || studyStore.getItem("note/" + note.id)) continue;
    for (const image of note.images) {
      const blob = images.get(image.id);
      if (blob && !studyStore.getItem("image/" + image.id)) await storeImage(image.id, blob);
    }
    await putNote(note);
    count++;
  }
  return count;
}
