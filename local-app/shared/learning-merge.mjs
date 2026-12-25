/**
 * 学习记录的合并：刷题、讲解、对话三份 localStorage 数据。
 *
 * 为什么单独一层：这三份数据以「文章 id / 题目 id」为键，导出再导入时必须**合并而不是覆盖**，
 * 否则在另一台设备/另一个域名导入备份会把本机较新的记录冲掉。
 *
 * 纯函数、无 DOM 依赖，服务端不参与，只在浏览器与 node --test 里跑。
 */

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const recordsOf = (envelope) => (isObject(envelope) && isObject(envelope.records) ? envelope.records : {});
const byArticleOf = (envelope) => (isObject(envelope) && isObject(envelope.byArticle) ? envelope.byArticle : {});
const timeOf = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);

const EXPLAIN_MAX_PER_ARTICLE = 12;
const CHAT_MAX_PER_ARTICLE = 40;

/**
 * 合并题库作答记录：同一题取 `u`（最后修改时间）较新的一条。
 * @param {unknown} current 本机现有
 * @param {unknown} incoming 备份里的
 */
export function mergeQuiz(current, incoming) {
  const merged = { ...recordsOf(current) };
  for (const [id, record] of Object.entries(recordsOf(incoming))) {
    if (!isObject(record)) continue;
    const previous = merged[id];
    if (!previous || timeOf(record.u) >= timeOf(previous.u)) merged[id] = record;
  }
  return { v: 1, records: merged };
}

/**
 * 合并 AI 讲解记录：按文章合并，篇内按记录 id 去重、按时间倒序、每篇最多 12 条。
 * @param {unknown} current
 * @param {unknown} incoming
 */
export function mergeExplain(current, incoming) {
  const byArticle = { ...byArticleOf(current) };
  for (const [articleId, record] of Object.entries(byArticleOf(incoming))) {
    if (!isObject(record)) continue;
    const previous = isObject(byArticle[articleId]) ? byArticle[articleId] : {};
    const seen = new Map();
    for (const item of [...(Array.isArray(previous.records) ? previous.records : []), ...(Array.isArray(record.records) ? record.records : [])]) {
      if (!isObject(item) || typeof item.id !== "string") continue;
      const existing = seen.get(item.id);
      if (!existing || timeOf(item.at) >= timeOf(existing.at)) seen.set(item.id, item);
    }
    const records = [...seen.values()].sort((a, b) => timeOf(b.at) - timeOf(a.at)).slice(0, EXPLAIN_MAX_PER_ARTICLE);
    byArticle[articleId] = { ...previous, ...record, records };
  }
  return { v: 1, byArticle };
}

/**
 * 合并对话记录：按文章合并，消息按 id 去重、保留每篇最后 40 条。
 * @param {unknown} current
 * @param {unknown} incoming
 */
export function mergeChat(current, incoming) {
  const byArticle = { ...byArticleOf(current) };
  for (const [articleId, record] of Object.entries(byArticleOf(incoming))) {
    if (!isObject(record)) continue;
    const previous = isObject(byArticle[articleId]) ? byArticle[articleId] : {};
    const seen = new Map();
    for (const message of [...(Array.isArray(previous.messages) ? previous.messages : []), ...(Array.isArray(record.messages) ? record.messages : [])]) {
      if (!isObject(message) || typeof message.id !== "string") continue;
      seen.set(message.id, message);
    }
    const messages = [...seen.values()].slice(-CHAT_MAX_PER_ARTICLE);
    byArticle[articleId] = { ...previous, ...record, messages };
  }
  return { v: 1, byArticle };
}

/** 安全解析 JSON：坏数据返回 null，不抛错 */
export function parseJsonOrNull(raw) {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
