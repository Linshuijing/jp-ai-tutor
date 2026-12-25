import assert from "node:assert/strict";
import test from "node:test";

const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { mergeChat, mergeExplain, mergeQuiz, parseJsonOrNull } = await import(
  new URL("shared/learning-merge.mjs", publishRoot)
);


test("learning-merge: 刷题记录按 id 合并，取更新时间较新的一条", () => {
  const current = { v: 1, records: { q1: { n: 2, ok: 1, w: 1, u: 100 }, q2: { n: 1, ok: 1, w: 0, u: 50 } } };
  const incoming = { v: 1, records: { q1: { n: 3, ok: 3, w: 0, u: 200 }, q3: { n: 1, ok: 0, w: 1, u: 10 } } };
  const merged = mergeQuiz(current, incoming);
  assert.equal(merged.records.q1.n, 3, "较新的作答覆盖旧的");
  assert.equal(merged.records.q2.ok, 1, "本机独有的记录保留");
  assert.equal(merged.records.q3.w, 1, "备份独有的记录补进来");
  assert.equal(Object.keys(merged.records).length, 3);
});


test("learning-merge: 刷题记录不会被更旧的备份覆盖", () => {
  const current = { v: 1, records: { q1: { n: 5, u: 500 } } };
  const incoming = { v: 1, records: { q1: { n: 1, u: 100 } } };
  assert.equal(mergeQuiz(current, incoming).records.q1.n, 5);
});


test("learning-merge: 讲解记录按篇 + 记录 id 去重，按时间倒序、每篇最多 12 条", () => {
  const make = (id, at) => ({ id, at, mode: "live" });
  const current = { v: 1, byArticle: { a1: { records: [make("e1", 100)] } } };
  const incoming = {
    v: 1,
    byArticle: {
      a1: { records: [make("e1", 200), ...Array.from({ length: 15 }, (_, i) => make(`x${i}`, i))] },
      a2: { records: [make("e9", 300)] },
    },
  };
  const merged = mergeExplain(current, incoming);
  assert.equal(merged.byArticle.a1.records.length, 12, "每篇上限 12 条");
  assert.equal(merged.byArticle.a1.records[0].id, "e1", "最新的一条排最前，且 e1 用较新的那条");
  assert.equal(merged.byArticle.a1.records[0].at, 200);
  assert.equal(merged.byArticle.a2.records.length, 1, "其他文章的记录也要带进来");
});


test("learning-merge: 对话记录按 id 去重、每篇保留最后 40 条", () => {
  const msg = (id) => ({ id, role: "user", content: id });
  const current = { v: 1, byArticle: { a1: { messages: [msg("m1")] } } };
  const incoming = { v: 1, byArticle: { a1: { messages: [msg("m1"), ...Array.from({ length: 50 }, (_, i) => msg(`n${i}`))] } } };
  const merged = mergeChat(current, incoming);
  assert.equal(merged.byArticle.a1.messages.length, 40);
  assert.equal(merged.byArticle.a1.messages[0].id, "n10", "保留最后 40 条");
});


test("learning-merge: 坏数据不抛错（缺字段/非对象/非法 JSON）", () => {
  assert.deepEqual(mergeQuiz(null, null), { v: 1, records: {} });
  assert.deepEqual(mergeExplain("bad", 123), { v: 1, byArticle: {} });
  assert.deepEqual(mergeChat(undefined, { byArticle: { a: null } }), { v: 1, byArticle: {} }, "空记录被忽略");
  assert.equal(parseJsonOrNull("not json"), null);
  assert.equal(parseJsonOrNull(""), null);
  assert.deepEqual(parseJsonOrNull('{"a":1}'), { a: 1 });
});
