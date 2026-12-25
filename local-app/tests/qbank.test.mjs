import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// 发布产物才是线上真正运行的代码：题库与映射逻辑都从 .qw-pages/publish 读取
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { buildQbankIndex, normalExpr, normalizeQbank, qbankFacets, quizMatchesPoint } = await import(
  new URL("shared/qbank.mjs", publishRoot)
);
const { optionOrder, seededShuffle, spreadByGroup } = await import(
  new URL("shared/qbank-shuffle.mjs", publishRoot)
);
const { buildPointIndex, normalizePointData } = await import(new URL("shared/point-index.mjs", publishRoot));
const { questionPoints } = await import(new URL("shared/question-points.mjs", publishRoot));

const readJson = async (path) => JSON.parse(await readFile(new URL(path, publishRoot), "utf8"));

const rawQbank = await readJson("data/qbank.json");
const items = normalizeQbank(rawQbank);
const data = normalizePointData(await readJson("data/points.json"));
const articles = await readJson("data/articles.json");


test("qbank: 题库结构（id 唯一、答案在选项范围内、章节题型完整）", () => {
  const total = rawQbank.length;
  assert.ok(total > 1000, `题库题量异常：${total}`);
  assert.equal(items.length, total);
  assert.equal(new Set(items.map((q) => q.id)).size, total);
  for (const q of items) {
    assert.ok(q.options.length >= 2 && q.options.length <= 4, q.id);
    assert.ok(q.ans >= 0 && q.ans < q.options.length, q.id);
    assert.equal(q.ansText, q.options[q.ans], q.id);
    assert.ok(q.explain.length > 0, q.id);
    assert.ok(!q.stem.includes("「」"), `题干目标词为空：${q.id}`);
  }
  const facets = qbankFacets(items);
  assert.equal(facets.sections.length, 9);
  assert.equal(facets.types.length, 8);
  assert.equal(facets.sections.reduce((n, s) => n + s.count, 0), total);
  assert.equal(facets.types.reduce((n, t) => n + t.count, 0), total);
});


test("qbank: 同用法题的四个选项都含目标词（否则干扰项不成立）", () => {
  const sameItems = items.filter((q) => q.type === "same");
  assert.ok(sameItems.length >= 40);
  for (const q of sameItems) {
    // れる・られる 这类题四个选项是不同动词，用题目自带的校验片段（如「れ」）
    const target = q.target || (q.stem.match(/「([^」]+)」/) ?? [])[1];
    assert.ok(target, q.id);
    // 动词音便：「休んだら」里的「たら」写成「だら」，比较前先归一
    const plain = (text) => String(text).replace(/だ/g, "た").replace(/で/g, "て").replace(/ど/g, "と");
    q.options.forEach((option, i) => {
      const hit =
        option.includes(target) ||
        (/^[たて]/.test(target) && plain(option).includes(plain(target))) ||
        (target.length >= 3 && option.includes(target.slice(0, -1)));
      assert.ok(hit, `${q.id} 第${i + 1}项不含「${target}」`);
    });
  }
});


test("qbank: 结构错误在加载期抛错，不静默兜底", () => {
  assert.throws(() => normalizeQbank({}), /数组/);
  assert.throws(() => normalizeQbank([]), /为空/);
  assert.throws(() => normalizeQbank([{ id: "q1", type: "usage", options: ["a", "b"], ans: 2 }]), /越界/);
  assert.throws(() => normalizeQbank([{ id: "q1", type: "usage", options: ["a", "b"], ans: 0 }, { id: "q1", type: "usage", options: ["a", "b"], ans: 0 }]), /重复/);
  assert.throws(() => normalizeQbank([{ id: "q1", type: "nope", options: ["a", "b"], ans: 0 }]), /题型/);
});


test("qbank: 标签规范化去掉装饰，只留可比较的表达式", () => {
  assert.equal(normalExpr("助词「に」"), "に");
  assert.equal(normalExpr("形式名词「ところ」"), "ところ");
  assert.equal(normalExpr("～ている"), "ている");
  assert.equal(normalExpr("よう（ように／ような／ようだ）"), "よう");
  assert.equal(normalExpr("と（接续）"), "と");
  assert.equal(normalExpr("為（に）"), "為");
  assert.equal(normalExpr("れる・られる"), "れる・られる");
  assert.equal(normalExpr(""), "");
});


test("qbank: 考点 ↔ 题库映射（字面相等 + 无字面形式考点的人工规则）", () => {
  const index = buildQbankIndex(items, data.points);
  const idsOf = (id) => index.byPoint[id] ?? [];
  const byId = new Map(items.map((q) => [q.id, q]));

  // 字面相等：に ↔ 助词「に」
  const ni = idsOf("ni").map((id) => byId.get(id));
  assert.ok(ni.length >= 5);
  assert.ok(ni.every((q) => normalExpr(q.point) === "に" || q.stem.includes("「に」")));
  // て系列：标签带波浪号，规范化后相等
  assert.ok(idsOf("teiru").every((id) => normalExpr(byId.get(id).point) === "ている"));
  assert.ok(idsOf("teshimau").length >= 5);
  assert.ok(idsOf("tearu").length >= 2, "てある 靠人工规则对上「他动词+てある」");
  // 无字面形式的考点
  assert.ok(idsOf("jita").length >= 30);
  assert.ok(idsOf("jita").every((id) => /自他/.test(byId.get(id).point)));
  assert.ok(idsOf("kanou").length >= 2);
  assert.ok(idsOf("kanou").every((id) => /可能形/.test(byId.get(id).stem)));
  assert.ok(idsOf("ukemi").length >= 2);
  assert.ok(idsOf("shieki").length >= 2);
  // 「に」提示的固定结构：只取第一节里「に＋词」的标签，不把单个助词「に」的题算进来
  const niKotei = idsOf("ni-kotei").map((id) => byId.get(id));
  assert.ok(niKotei.length >= 5);
  assert.ok(niKotei.every((q) => q.sec === 1 && normalExpr(q.point).length >= 3));
  assert.ok(!idsOf("ni-kotei").some((id) => normalExpr(byId.get(id).point) === "に"));
  // 第九节自有考点与第一节交叉引用：同一个「と」两处都能刷到
  assert.deepEqual(idsOf("to-setsuzoku"), idsOf("to"));
  assert.ok(idsOf("you").length >= 5);
  assert.ok(idsOf("sou").length >= 5);
  assert.ok(idsOf("niyotte").length >= 5);
  assert.ok(idsOf("tara").length >= 4);

  // 每个映射到的题目都真实存在；题数统计与映射表一致
  const known = new Set(items.map((q) => q.id));
  for (const [pointId, ids] of Object.entries(index.byPoint)) {
    assert.ok(data.points.some((p) => p.id === pointId), pointId);
    assert.equal(index.quizCount[pointId], ids.length);
    for (const id of ids) assert.ok(known.has(id), `${pointId} → ${id}`);
  }
  // 映射是有取舍的：副词、词组等无对应考点的题只能按章节刷，不能硬绑到某个考点
  const mapped = new Set(Object.values(index.byPoint).flat());
  assert.ok(mapped.size > 350 && mapped.size < items.length);
  const notKi = items.find((q) => q.sec === 8 && !/気/.test(q.point));
  assert.ok(notKi, "第八节应有与「気」无关的词组题");
  assert.equal(quizMatchesPoint(notKi, data.points.find((p) => p.id === "ki")), false, "与「気」无关的词组不属于「気」考点");
  const plainAdverb = items.find((q) => q.sec === 7 && !/呼应/.test(q.point));
  assert.ok(plainAdverb, "第七节应有普通副词题");
  assert.equal(quizMatchesPoint(plainAdverb, data.points.find((p) => p.id === "kouou")), false, "普通副词不算呼应副词");
  const kanouForm = items.find((q) => q.type === "form" && /可能形/.test(q.stem));
  assert.ok(kanouForm);
  assert.equal(quizMatchesPoint(kanouForm, data.points.find((p) => p.id === "ukemi")), false, "可能形不算被动形");
});


test("qbank: 同一道题里的中文说明不会被当成表达式去匹配考点", () => {
  const partQ = items.find((q) => q.type === "part" && q.sec === 1);
  assert.ok(partQ);
  // 成分指认题干引号里是「动作/状态的主体（主语）」这类说明，题库标签才是表达式
  const wrong = data.points.filter((p) => quizMatchesPoint({ ...partQ, point: "【其他】" }, p));
  assert.equal(wrong.length, 0);
});


test("question-points: 一道完型题反查考点与同考点历年题目", () => {
  const index = buildPointIndex(articles, data);
  // 找一道确有考点命中的完型空位题
  let target = null;
  for (const [pointId, stat] of Object.entries(index.byId)) {
    const hit = stat.hits.find((h) => h.kind === "blank" && h.section === "cloze");
    if (hit) {
      target = { pointId, articleId: hit.articleId, number: hit.quiz.number };
      break;
    }
  }
  assert.ok(target, "语料中应有完型空位题命中考点");
  const result = questionPoints(data, index, null, target.articleId, target.number);
  assert.ok(result.points.length >= 1);
  const entry = result.points.find((p) => p.point.id === target.pointId);
  assert.ok(entry, "反查结果应包含命中该题的考点");
  assert.equal(entry.point.id, target.pointId);
  assert.ok(entry.here.length >= 1 && entry.here.every((h) => h.kind === "blank" || h.kind === "usage"));
  // 未接入判读时：主判读标为 missing，不编造用法
  assert.ok(entry.here.every((h) => h.usage && h.usage.missing === true));
  // 同考点历年题目：不含本题自身，按题目去重，数量与分年统计一致
  for (const item of entry.related) {
    assert.ok(!(item.articleId === target.articleId && item.number === target.number));
    assert.ok(item.start < item.end);
  }
  const yearTotal = Object.values(entry.relatedByYear).reduce((n, v) => n + v, 0);
  assert.equal(yearTotal, entry.relatedCount);
  assert.equal(new Set(entry.related.map((r) => `${r.articleId}#${r.number}`)).size, entry.related.length);
  // 辨析题排在空位题前面
  const ranks = result.points.map((p) => Math.min(...p.here.map((h) => (h.kind === "usage" ? 0 : h.kind === "blank" ? 1 : 2))));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  // 不存在的题号：空结果而不是抛错
  assert.deepEqual(questionPoints(data, index, null, target.articleId, 999), { points: [] });
});


test("qbank-shuffle: 选项顺序是排列、同种子稳定、换种子会变、不会原样不动", () => {
  for (const id of ["q001", "q996", "q1008"]) {
    const order = optionOrder(id, 4, 12345);
    assert.deepEqual([...order].sort(), [0, 1, 2, 3], `${id} 必须是 0—3 的排列`);
    assert.deepEqual(optionOrder(id, 4, 12345), order, "同一题同一种子必须稳定");
  }
  // 至少有一个种子把顺序打乱（否则「防背位置」失效）
  const changed = [1, 2, 3, 4, 5, 6, 7, 8].some((seed) => {
    const order = optionOrder("q996", 4, seed);
    return order.some((v, i) => v !== i);
  });
  assert.ok(changed, "换种子后选项顺序应发生变化");
  // 两个选项时也要有变化能力
  assert.deepEqual([...optionOrder("q002", 2, 7)].sort(), [0, 1]);
  assert.deepEqual(optionOrder("q002", 1, 7), [0]);
});


test("qbank-shuffle: 洗牌返回新数组，不改入参", () => {
  const source = ["a", "b", "c", "d"];
  const out = seededShuffle(source, 99);
  assert.deepEqual(source, ["a", "b", "c", "d"]);
  assert.deepEqual([...out].sort(), ["a", "b", "c", "d"]);
});


test("qbank-shuffle: 同用法题目被打散，不连续扎堆", () => {
  const make = (id, ans) => [id, { id, point: "P", type: "usage", ansText: ans }];
  const byId = new Map([
    make("a1", "被动"), make("a2", "被动"), make("a3", "被动"),
    make("b1", "可能"), make("b2", "可能"),
    make("c1", "敬语"), make("c2", "敬语"),
    make("d1", "自发"), make("d2", "自发"),
  ]);
  const ids = [...byId.keys()];
  const spread = spreadByGroup(ids, byId);
  assert.deepEqual([...spread].sort(), [...ids].sort(), "不能丢题或重复");
  for (let i = 1; i < spread.length; i += 1) {
    const prev = byId.get(spread[i - 1]).ansText;
    const curr = byId.get(spread[i]).ansText;
    assert.notEqual(prev, curr, `第 ${i} 题与前题同用法：${curr}`);
  }
  // 只有一组时原样返回
  const single = new Map([make("x1", "被动"), make("x2", "被动")]);
  assert.deepEqual(spreadByGroup([...single.keys()], single), [...single.keys()]);
});


test("qbank: れる・られる 题组例句不重复、四种用法齐全、选项位置不再固定", () => {
  const items = normalizeQbank(rawQbank).filter((q) => q.point === "助动词「れる・られる」");
  assert.ok(items.length >= 20, `题量偏少：${items.length}`);
  const sentences = items.map((q) => q.jp.replace(/[\s　]/g, ""));
  assert.equal(new Set(sentences).size, sentences.length, "同一考点内不得复用例句");

  const usages = new Set(items.filter((q) => q.type === "usage").map((q) => q.ansText));
  assert.deepEqual([...usages].sort(), ["自发", "被动", "可能", "尊他"].sort(), "四种用法都要有题");

  // 数据里的答案下标允许集中，但展示层必须能把它打散：同一用法在不同种子下位置不同
  const positions = new Set();
  const passive = items.filter((q) => q.type === "usage" && q.ansText === "被动");
  for (const q of passive) {
    for (const seed of [11, 22, 33, 44]) positions.add(optionOrder(q.id, q.options.length, seed).indexOf(q.ans));
  }
  assert.ok(positions.size > 1, "被动题的正确答案位置应随种子变化");
});
