export type User = { id: number; username: string; nickname: string; target: string };
type Item = { value: string | null; version: number };
type Session = { user: User | null; marker?: string; items?: Record<string, Item> };
export type Sync = { state: "saved" | "saving" | "error"; message: string };
let marker = "";
let status: Sync = { state: "saved", message: "已同步" };
export let account: User | null = null;
const values = new Map<string, string>();
const versions = new Map<string, number>();
const dirty = new Set<string>();
const listeners = new Set<() => void>();
let timer: number | undefined;
let pending: Promise<void> | undefined;

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function snapshot() { return status; }
function report(state: Sync["state"], message: string) {
  status = { state, message };
  listeners.forEach(fn => fn());
}

export async function api<T>(action: string, data?: unknown): Promise<T> {
  const res = await fetch("/api/account/" + action, {
    method: data ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Study-Client": "web", "X-Study-Session": marker },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store", signal: AbortSignal.timeout(30000),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.message || "请求失败，请稍后重试。");
  return result;
}

export function errorText(e: unknown) {
  return e instanceof Error && /[\u4e00-\u9fa5]/.test(e.message) ? e.message : "连接失败，请检查本地服务并重试。";
}

// 在加载原有学习模块前完成初始化。账号数据只驻留内存，切换身份时整页重载。
export async function bootstrap() {
  const data = await api<Session>("session");
  account = data.user;
  marker = data.marker || "";
  for (const [key, entry] of Object.entries(data.items || {})) {
    versions.set(key, entry.version);
    if (entry.value !== null) values.set(key, entry.value);
  }
  return account;
}

export async function profile(nickname: string, target: string) {
  account = (await api<{ user: User }>("profile", { nickname, target })).user;
  report(status.state, status.message);
}

async function drain() {
  while (dirty.size) {
    const changes = [];
    let size = 0;
    for (const key of dirty) {
      const value = values.get(key) ?? null;
      size += (value?.length || 0) * 3 + 400;
      if (changes.length && (changes.length >= 500 || size > 8000000)) break;
      changes.push({ key, value, version: versions.get(key) || 0 });
    }
    const result = await api<{ versions: Record<string, number> }>("save", { changes });
    for (const { key, value } of changes) {
      versions.set(key, result.versions[key]);
      if ((values.get(key) ?? null) === value) dirty.delete(key);
    }
  }
  report("saved", "已同步");
}

export function flush(): Promise<void> {
  window.clearTimeout(timer);
  if (pending) return pending;
  if (!dirty.size) return Promise.resolve();
  report("saving", "保存中");
  pending = drain().catch(e => {
    report("error", errorText(e));
    throw e;
  }).finally(() => { pending = undefined; });
  return pending;
}

function saveSoon() {
  if (status.state === "error") return;
  report("saving", "保存中");
  clearTimeout(timer);
  timer = window.setTimeout(() => void flush().catch(() => {}), 80);
}

export function availableStorage() {
  if (account) return studyStore;
  try {
    const key = "__jp203_probe__";
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
    return studyStore;
  } catch { return null; }
}

export const studyStore = {
  getItem(key: string) {
    return account ? values.get(key) ?? null : window.localStorage.getItem(key);
  },
  setItem(key: string, value: string) {
    if (!account) return window.localStorage.setItem(key, value);
    if (values.get(key) === value) return;
    values.set(key, value);
    dirty.add(key);
    saveSoon();
  },
  removeItem(key: string) {
    if (!account) return window.localStorage.removeItem(key);
    if (values.delete(key)) {
      dirty.add(key);
      saveSoon();
    }
  },
};

export function byPrefix(prefix: string) {
  return Array.from(values).filter(([k]) => k.startsWith(prefix));
}
export function backupChanges() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(Object.fromEntries(values))], {type:"application/json"}));
  const link = document.createElement("a");
  link.download = "study-" + Date.now() + ".json";
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function importGuestProgress() {
  let added = 0;
  for (const key of ["reading.v1", "n2exam.v1", "quiz.v1", "chat.v1", "explain.v1", "notequiz.v1", "translation.v1", "exam-review.v1", "exam-date", "plan.v1"]) {
    const id = "jp203." + key;
    const raw = localStorage.getItem(id);
    if (raw && !values.has(id)) { studyStore.setItem(id, raw); added++; }
  }
  const entries = JSON.parse(localStorage.getItem("jp203.jlpt.v1") || "{}");
  for (const [id, record] of Object.entries(entries)) {
    if (!values.has("jlpt/" + id)) {
      studyStore.setItem("jlpt/" + id, JSON.stringify(record));
      added++;
    }
  }
  return added;
}

window.addEventListener("beforeunload", e => {
  if (dirty.size) { e.preventDefault(); e.returnValue = true; }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && dirty.size) void flush().catch(() => {});
});
window.addEventListener("online", () => void flush().catch(() => {}));
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });

