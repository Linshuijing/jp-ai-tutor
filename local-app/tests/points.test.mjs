import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  buildPointIndex,
  buildPointListView,
  normalizePointData,
  sentenceOf,
} from "../shared/point-index.mjs";


const projectRoot = new URL("../", import.meta.url);

const rawPoints = JSON.parse(
  await readFile(new URL("data/points.json", projectRoot), "utf8"),
);

const articleFixture = {
  id: "fixture-01",
  year: 2016,
  section: "reading",
  passageIndex: 2,
  title: "2016 年阅读理解第二篇",
  paragraphs: [
    "彼は火がついたように泣き、雨が降るように祈った。",
    "次の日、空は晴れた。",
  ],
};


test("points.json：九节结构、考点与用法均完整", () => {
  const data = normalizePointData(rawPoints);

  assert.equal(data.sections.length, 9);
  assert.equal(data.sections[0].id, "s1");
  assert.equal(data.sections[8].id, "s9");
  assert.ok(data.source.title.includes("考点背诵手册"));

  const ids = new Set();
  let usages = 0;
  for (const point of data.points) {
    assert.ok(!ids.has(point.id), `考点 id 重复：${point.id}`);
    ids.add(point.id);
    assert.ok(point.name.trim().length > 0);
    assert.ok(data.sections.some((s) => s.id === point.section), `${point.id} 的 section 不存在`);
    assert.ok(point.usages.length > 0, `${point.id} 没有用法`);
    usages += point.usages.length;
    for (const usage of point.usages) {
      assert.ok(usage.label.trim().length > 0, `${point.id} 用法缺 label`);
      assert.ok(usage.examples.length > 0, `${point.id}「${usage.label}」缺例句`);
      for (const example of usage.examples) {
        assert.ok(example.ja.trim().length > 0, `${point.id} 例句缺日文`);
        assert.ok(example.zh.trim().length > 0, `${point.id} 例句缺中文`);
      }
    }
    for (const pattern of point.patterns) {
      assert.ok(pattern.trim().length > 0, `${point.id} 存在空 pattern`);
    }
  }
  assert.ok(usages > 100, `用法总数偏少：${usages}`);
});


test("normalizePointData：结构错误必须报错，不静默兜底", () => {
  assert.throws(() => normalizePointData(null), /顶层必须是对象/);
  assert.throws(() => normalizePointData({ sections: [], points: [] }), /缺少 sections/);
  assert.throws(
    () =>
      normalizePointData({
        sections: [{ id: "s1", no: "", title: "助词" }],
        points: [
          { id: "a", section: "s1", name: "A", usages: [{ label: "x", examples: [{ ja: "あ", zh: "啊" }] }] },
          { id: "a", section: "s1", name: "A", usages: [{ label: "x", examples: [{ ja: "あ", zh: "啊" }] }] },
        ],
      }),
    /id 重复/,
  );
  assert.throws(
    () =>
      normalizePointData({
        sections: [{ id: "s1", no: "", title: "助词" }],
        points: [
          { id: "a", section: "s9", name: "A", usages: [{ label: "x", examples: [{ ja: "あ", zh: "啊" }] }] },
        ],
      }),
    /section 不存在/,
  );
  assert.throws(
    () =>
      normalizePointData({
        sections: [{ id: "s1", no: "", title: "助词" }],
        points: [{ id: "a", section: "s1", name: "A", usages: [] }],
      }),
    /至少需要一条用法/,
  );
});


test("buildPointIndex：同句多次命中只计一次，偏移与正文一致", () => {
  const data = normalizePointData({
    sections: [{ id: "s9", no: "第九节", title: "同用法辨析" }],
    points: [
      {
        id: "you",
        section: "s9",
        name: "ように",
        patterns: ["ように"],
        usages: [{ label: "示例", examples: [{ ja: "あ", zh: "啊" }] }],
      },
      {
        id: "nopattern",
        section: "s9",
        name: "无检索形式",
        patterns: [],
        usages: [{ label: "示例", examples: [{ ja: "あ", zh: "啊" }] }],
      },
    ],
  });

  const index = buildPointIndex([articleFixture], data);
  const stat = index.byId["you"];

  // 第一段是一句，句内出现两次「ように」→ 只计 1 处
  assert.equal(stat.count, 1);
  assert.equal(stat.articleCount, 1);
  assert.deepEqual(stat.byYear, { 2016: 1 });
  assert.equal(stat.hits.length, 1);

  const body = articleFixture.paragraphs.join("\n\n");
  for (const hit of stat.hits) {
    assert.equal(body.slice(hit.start, hit.end), hit.sentence, "命中句区间必须与展示文本逐字一致");
    assert.ok(hit.sentence.includes("ように"));
    for (const m of hit.matches) {
      assert.equal(hit.sentence.slice(m.start, m.end), m.term);
    }
  }
  // 同句只计一次：句内两个「ように」只产生一条命中
  assert.equal(stat.hits.filter((h) => h.start === 0).length, 1);
  assert.equal(stat.hits[0].matches.length, 2, "同句内的两处命中都要保留，供前端一并高亮");

  // 没有字面形式（助词、活用类）的考点不参与检索
  assert.equal(index.byId["nopattern"].count, 0);
  assert.deepEqual(index.byId["nopattern"].hits, []);
});


test("sentenceOf：超长句子按匹配处截窗，两侧补省略号", () => {
  const long = `あ${"い".repeat(120)}ように${"う".repeat(120)}。`;
  const start = long.indexOf("ように");
  const shaped = sentenceOf(long, [{ start, end: start + 3, term: "ように" }], { limit: 60 });

  assert.ok(shaped.sentence.startsWith("…"));
  assert.ok(shaped.sentence.endsWith("…"));
  assert.ok(shaped.sentence.length <= 62, `截窗后长度应接近上限：${shaped.sentence.length}`);
  const marked = shaped.matches[0];
  assert.equal(shaped.sentence.slice(marked.start, marked.end), "ように");
  // 展示用句子被截断，但句子区间仍是完整句子（供前端高亮整句）
  assert.equal(shaped.sentenceStart, 0);
  assert.equal(shaped.sentenceEnd, long.length);
});


test("buildPointListView：按节分组，考频榜按覆盖篇数排序", () => {
  const data = normalizePointData(rawPoints);
  const index = buildPointIndex([articleFixture, { ...articleFixture, id: "fixture-02", year: 2020 }], data);
  const view = buildPointListView(data, index);

  assert.equal(view.sections.length, 9);
  // 第九节以交叉引用方式展示其他节的考点，按唯一 id 统计
  const uniqueIds = new Set(view.sections.flatMap((s) => s.points.map((p) => p.id)));
  assert.equal(uniqueIds.size, data.points.length);
  assert.equal(view.sections.find((s) => s.id === "s9").points.length, 16, "第九节应有 16 项");

  const you = view.sections.flatMap((s) => s.points).find((p) => p.id === "you");
  assert.ok(you && you.searchable === true);
  assert.equal(you.count, 2, "两篇各一句");
  // 笔记本考频徽标直接消费列表里的分年分布，不再逐个请求考点详情
  assert.deepEqual(you.byYear, { "2016": 1, "2020": 1 }, "列表项应带上考查处数的分年分布");
  assert.equal(
    Object.values(you.byYear).reduce((a, b) => a + b, 0),
    you.count,
    "分年之和应等于考查处数",
  );

  for (const item of view.ranked) {
    assert.ok(item.count > 0, "榜单不应包含 0 命中的考点");
  }
  for (let i = 1; i < view.ranked.length; i += 1) {
    assert.ok(
      view.ranked[i - 1].articleCount >= view.ranked[i].articleCount,
      "榜单必须按覆盖篇数降序",
    );
  }

  const noPattern = view.sections.flatMap((s) => s.points).find((p) => p.id === "ni");
  assert.equal(noPattern?.searchable, false, "助词考点不应参与字面检索");
});
