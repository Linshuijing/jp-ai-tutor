/**
 * 选择题题库（data/qbank.json）：原「词汇带背」站点的刷题模块迁入，运行期只读、不调用模型。
 *
 * 两件事：
 *   1) normalizeQbank   校验并规范化题库（结构错误一律抛错，构建/测试期暴露）；
 *   2) quizIdsForPoint  把精读「考点」映射到题库题目 —— 题库的考点标签是自由文本
 *      （「助词「に」」「～ている」「形式名词「ところ」」），考点手册用的是规范名
 *      （「に」「～ている」「ところ」」），两边靠「去掉装饰后字面相等」对齐，
 *      再补一张人工规则表处理没有字面形式的考点（可能形、自他动词……）。
 */

const TYPE_NAMES = {
  blank: "例句挖空",
  c2j: "汉译选日",
  usage: "用法指认",
  word: "词义匹配",
  j2c: "日译汉",
  same: "同用法例句",
  part: "成分指认",
  form: "变形选择",
};

/**
 * 没有字面形式、无法靠「去装饰后相等」对齐的考点：按题库的章节与标签人工指定。
 * 每条规则都收窄到题库自己的章节里，避免「可能形」之类的关键词在别的章节误命中。
 */
const EXTRA_RULES = {
  jita: (q) => q.sec === 3 && /自他/.test(q.point),
  kanou: (q) => q.sec === 3 && /可能形/.test(q.stem),
  ukemi: (q) => q.sec === 3 && /被动/.test(q.stem),
  shieki: (q) => q.sec === 3 && /使役/.test(q.stem),
  // 题库里てある题的标签写的是「他动词+てある」，没有单独出现「てある」
  tearu: (q) => q.sec === 4 && /てある/.test(q.point),
  // 「に」提示的固定结构：题库第一节里标签以「に」开头且不止一个假名的（にいい／に似る……）
  "ni-kotei": (q) => q.sec === 1 && /^に/.test(normalExpr(q.point)) && normalExpr(q.point).length >= 3,
  kouou: (q) => q.sec === 7 && /呼应/.test(q.point),
  ki: (q) => q.sec === 8 && /気/.test(q.point),
  // 授受补助动词：题库标签统一写成「授受动词作补助动词」，按句子里的实际形式归到三个方向
  teageru: (q) => q.sec === 5 && /てあげ|てさしあげ|いたしましょう/.test(q.jp),
  tekureru: (q) => q.sec === 5 && /[てで]くれ|[てで]くださ/.test(q.jp),
  temorau: (q) => q.sec === 5 && /[てで]もら|[てで]いただ/.test(q.jp),
};

/** 把考点名、题库标签统一成可比较的「表达式」：去括号补充、去波浪号、去引号、去分类前缀。 */
export function normalExpr(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[～~]/g, "")
    .replace(/[「」『』【】]/g, "")
    .replace(/\s+/g, "")
    .replace(/^(助词|形式名词|补助动词|终助词|副助词|格助词|接续助词|助动词|授受动词|推量表现|条件表现)/, "")
    .trim();
}

/** 一个考点的全部可比较形式：规范名 + 字面检索形式 + 别名。 */
export function pointKeys(point) {
  const keys = new Set();
  for (const source of [point.name, ...(point.patterns ?? []), ...(point.aliases ?? [])]) {
    const key = normalExpr(source);
    if (key) keys.add(key);
  }
  return keys;
}

/** 题干引号里偶尔是中文说明（成分指认的「动作/状态的主体」），不是表达式：连续汉字且无假名的视为说明。 */
function looksChinese(key) {
  return /[\u4e00-\u9fff]{2,}/.test(key) && !/[ぁ-ゖァ-ヿー]/.test(key);
}

/** 题目实际考查的表达式：题库标签 + 题干「…」里的目标 + 例句里〖…〗标出的目标。 */
function questionKeys(q) {
  const keys = new Set();
  const add = (value) => {
    const key = normalExpr(value);
    if (key && !looksChinese(key)) keys.add(key);
  };
  add(q.point);
  for (const m of q.stem.matchAll(/「([^」]{1,24})」/g)) add(m[1]);
  for (const m of q.jp.matchAll(/〖([^〗]{1,24})〗/g)) add(m[1]);
  return keys;
}

/** 校验并规范化题库。 */
export function normalizeQbank(raw) {
  if (!Array.isArray(raw)) throw new Error("qbank.json 顶层必须是数组");
  if (raw.length === 0) throw new Error("qbank.json 为空");
  const ids = new Set();
  return raw.map((q, i) => {
    const where = `qbank[${i}]`;
    if (!q || typeof q.id !== "string" || !q.id) throw new Error(`${where} 缺少 id`);
    if (ids.has(q.id)) throw new Error(`qbank 中 id 重复：${q.id}`);
    ids.add(q.id);
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) {
      throw new Error(`${where}（${q.id}）选项应为 2—4 个`);
    }
    if (!Number.isInteger(q.ans) || q.ans < 0 || q.ans >= q.options.length) {
      throw new Error(`${where}（${q.id}）答案下标越界`);
    }
    const type = String(q.type ?? "");
    if (!TYPE_NAMES[type]) throw new Error(`${where}（${q.id}）未知题型：${type}`);
    return {
      id: q.id,
      sec: Number(q.sec),
      type,
      point: String(q.point ?? ""),
      stem: String(q.stem ?? ""),
      jp: String(q.jp ?? ""),
      cn: String(q.cn ?? ""),
      options: q.options.map((o) => String(o)),
      ans: q.ans,
      ansText: String(q.ans_text ?? q.options[q.ans]),
      explain: String(q.explain ?? ""),
      full: String(q.full ?? ""),
      secName: String(q.sec_name ?? ""),
      typeName: String(q.type_name ?? TYPE_NAMES[type]),
      target: String(q.target ?? ""),
    };
  });
}

/** 题库章节与题型清单（按题库出现顺序，附题数）。 */
export function qbankFacets(items) {
  const sectionMap = new Map();
  const typeMap = new Map();
  for (const q of items) {
    const s = sectionMap.get(q.sec) ?? { key: q.sec, name: q.secName || `第 ${q.sec} 节`, count: 0 };
    s.count += 1;
    sectionMap.set(q.sec, s);
    const t = typeMap.get(q.type) ?? { key: q.type, name: q.typeName, count: 0 };
    t.count += 1;
    typeMap.set(q.type, t);
  }
  return { sections: [...sectionMap.values()], types: [...typeMap.values()] };
}

/** 某道题是否属于某考点。 */
export function quizMatchesPoint(q, point) {
  const keys = pointKeys(point);
  if (!keys.size) return false;
  for (const key of questionKeys(q)) {
    if (keys.has(key)) return true;
  }
  const extra = EXTRA_RULES[point.id];
  return extra ? extra(q) : false;
}

/** 考点 → 题库题目 id（按题库顺序）。 */
export function quizIdsForPoint(point, items) {
  const ids = [];
  for (const q of items) {
    if (quizMatchesPoint(q, point)) ids.push(q.id);
  }
  return ids;
}

/** 全部考点的映射表与题数，供接口一次性下发。 */
export function buildQbankIndex(items, points) {
  const byPoint = {};
  for (const point of points) {
    const ids = quizIdsForPoint(point, items);
    if (ids.length > 0) byPoint[point.id] = ids;
  }
  return {
    byPoint,
    quizCount: Object.fromEntries(Object.entries(byPoint).map(([id, ids]) => [id, ids.length])),
  };
}
