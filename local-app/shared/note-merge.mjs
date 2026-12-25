/**
 * 备注合并：同一个「合并键」下有多条笔记时（同一个词的不同活用形、
 * 同一个考点的不同例句），按固定规则并成一条。纯函数，不改存储。
 *
 * 合并键（identity）：
 *   - 单词 = 辞书形（「食べた」「食べる」都归到 食べる）
 *   - 语法 = `point:<考点 id>`
 *   - 句子 / 无词表命中 = 标题原文
 * 键里带上 `book`：同一个词在「词汇辨析」和「语法辨析」各留一条是预期行为。
 */

export const NOTE_KINDS = ["word", "grammar", "text"];

/** 笔记的合并键（读旧数据时 `key` 可能不存在，退回标题）。 */
export function noteIdentity(note) {
  return `${note?.book ?? ""}\u0000${String(note?.key ?? note?.title ?? "").trim()}`;
}

function bodyLines(body) {
  return String(body ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const KIND_RANK = { grammar: 3, word: 2, text: 1 };

/**
 * 把同一个合并键下的多条笔记并成一条。
 * @param {Array<any>} notes 同组笔记（≥1 条，调用方保证 book 相同且 identity 相同）
 * @returns {{note:any, absorbedIds:string[]}}
 */
export function mergeNoteGroup(notes) {
  const list = Array.isArray(notes) ? notes.filter(Boolean) : [];
  if (list.length === 0) throw new Error("mergeNoteGroup: 分组为空");

  // 按创建时间排序：正文与图片都保留「最早 → 最新」的顺序，便于人读
  const sorted = [...list].sort((a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0));
  const first = sorted[0];
  const key = String(first.key ?? first.title ?? "").trim();

  const lines = [];
  for (const note of sorted) {
    for (const line of bodyLines(note.body)) {
      if (!lines.includes(line)) lines.push(line);
    }
  }

  const images = [];
  const seenImages = new Set();
  for (const note of sorted) {
    for (const image of note.images ?? []) {
      if (!image?.id || seenImages.has(image.id)) continue;
      seenImages.add(image.id);
      images.push(image);
    }
  }

  // 来源只保留一个：取最早一条有来源的（与「首次收藏」的语义一致）
  let source = null;
  for (const note of sorted) {
    if (note.source) {
      source = note.source;
      break;
    }
  }

  // 统计快照取最新的一份
  let stats = null;
  for (const note of sorted) {
    if (!note.stats) continue;
    if (!stats || Number(note.stats.computedAt ?? 0) > Number(stats.computedAt ?? 0)) stats = note.stats;
  }

  // 标题优先用「恰好等于当前合并键」的那条：补算后 key 是辞书形，比某个活用形更适合当标题
  const canonical = sorted.find((note) => String(note.title ?? "").trim() === key) ?? first;

  let kind = null;
  for (const note of sorted) {
    if (!note.kind) continue;
    if (!kind || (KIND_RANK[note.kind] ?? 0) > (KIND_RANK[kind] ?? 0)) kind = note.kind;
  }

  const note = {
    ...first,
    id: first.id,
    title: String(canonical.title ?? first.title ?? "").trim(),
    body: lines.join("\n"),
    images,
    createdAt: Math.min(...sorted.map((n) => Number(n.createdAt ?? 0))),
    updatedAt: Math.max(...sorted.map((n) => Number(n.updatedAt ?? 0))),
    source,
    ...(key ? { key } : {}),
    ...(kind ? { kind } : {}),
    ...(stats ? { stats } : {}),
  };

  return { note, absorbedIds: sorted.slice(1).map((n) => n.id) };
}

/**
 * 按合并键分组，只返回真正需要合并的组（≥2 条）。
 * @param {Array<any>} notes
 * @returns {Array<Array<any>>}
 */
export function duplicateNoteGroups(notes) {
  const groups = new Map();
  for (const note of notes ?? []) {
    const identity = noteIdentity(note);
    const bucket = groups.get(identity);
    if (bucket) bucket.push(note);
    else groups.set(identity, [note]);
  }
  return [...groups.values()].filter((group) => group.length > 1);
}
