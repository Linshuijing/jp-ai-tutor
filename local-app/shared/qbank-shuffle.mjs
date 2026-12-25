/**
 * 刷题的「防背位置」工具：选项乱序 + 同用法题目打散。
 *
 * 同一考点的用法指认题，四个选项往往是同一组义项（被动／可能／敬语／自发）。
 * 选项顺序固定，答案位置就固定（被动永远 A），学生不看句子也能选对；
 * 题目顺序又按用法分块排，第二遍做时连题序都记住了。
 *
 * 这里用「题目 id + 会话种子」生成稳定排列：同一轮里同一题不会乱跳，
 * 换一轮顺序就变。全部是纯函数（不依赖 DOM、不引入依赖），可在 node --test 覆盖。
 */

/** mulberry32：小而确定的伪随机数发生器（同一 seed 序列可复现） */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 → 32 位种子（FNV-1a），让同一题在同一种子下得到同一排列 */
function hashSeed(text) {
  let h = 0x811c9dc5;
  const value = String(text);
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 用固定种子洗牌（返回新数组，不改入参）。
 * @template T
 * @param {T[]} list
 * @param {number} seed
 * @returns {T[]}
 */
export function seededShuffle(list, seed) {
  const out = [...list];
  const next = rng(seed >>> 0);
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 选项的展示顺序：返回原始下标数组（不重不漏的排列）。
 * 至少两项时会避免「与原顺序完全一致」，否则个别题看起来像没打乱。
 * @param {string} id 题目 id
 * @param {number} count 选项数
 * @param {number} seed 会话种子
 * @returns {number[]}
 */
export function optionOrder(id, count, seed) {
  const base = Array.from({ length: Math.max(0, count | 0) }, (_, i) => i);
  if (base.length < 2) return base;
  const mixed = seededShuffle(base, hashSeed(`${id}#${seed >>> 0}`));
  const same = mixed.every((value, i) => value === base[i]);
  if (!same) return mixed;
  const swapped = [...mixed];
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  return swapped;
}

/**
 * 按分组键轮转排列：把同一用法的题目摊开，避免连续十几题都是「被动」。
 * 组内保持原有先后，整体按「首次出现顺序」轮流取一条。
 * @param {string[]} ids
 * @param {Map<string, any> | Record<string, any>} byId 题目 id → 题目
 * @param {(q: any) => string} [keyOf] 分组键，默认「考点 + 题型 + 答案」
 * @param {number} [seed] 给了种子就再打乱「组的先后」，否则固定按首次出现顺序轮流
 * @returns {string[]}
 */
export function spreadByGroup(ids, byId, keyOf = (q) => `${q.point}|${q.type}|${q.ansText}`, seed = 0) {
  const get = (id) => (byId instanceof Map ? byId.get(id) : byId?.[id]);
  const buckets = new Map();
  for (const id of ids) {
    const q = get(id);
    const key = q ? keyOf(q) : `#${id}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(id);
    else buckets.set(key, [id]);
  }
  let queues = [...buckets.values()];
  if (queues.length <= 1) return [...ids];
  // 组内先后保留（同一用法由浅入深），只打乱「这一轮先考哪种用法」
  if (seed) queues = seededShuffle(queues, seed);
  const out = [];
  let guard = 0;
  while (out.length < ids.length && guard < ids.length * 4) {
    guard += 1;
    for (const queue of queues) {
      const next = queue.shift();
      if (next) out.push(next);
    }
  }
  return out;
}
