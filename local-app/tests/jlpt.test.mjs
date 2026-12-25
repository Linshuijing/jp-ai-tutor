import assert from "node:assert/strict";
import test from "node:test";
import { lessons, lookup, questionsFor, shuffle } from "../shared/jlpt.mjs";
import { explainText } from "../shared/explain-text.mjs";
import { latest, record, reviewQueue } from "../src/jlpt/review.mjs";

const rows = lessons.filter(l => l.level === "N2");
const bank = rows.flatMap(questionsFor);

test("N2 演示材料达到开题数量，每条讲解都能定位原句", () => {
  assert.ok(rows.length >= 8);
  assert.ok(new Set(rows.flatMap(l => l.points.filter(p => p.reference).map(p => p.term))).size >= 10);
  assert.equal(new Set(rows.map(l => l.id)).size, rows.length);
  for (const [kind, minimum] of Object.entries({词汇:40, 语法:10, 阅读:8, 听力:8})) {
    const items = bank.filter(q => q.kind === kind);
    assert.ok(items.length >= minimum);
    if (kind === "词汇" || kind === "语法") assert.ok(new Set(items.map(q => q.term)).size >= minimum);
  }
  for (const l of rows) {
    assert.equal(l.text, explainText(l));
    assert.ok(l.audio.length > 35);
    for (const p of l.points) {
      assert.ok(p.example.includes(p.term));
      assert.ok(l.text.includes(p.example));
      const start = l.text.indexOf(p.term);
      assert.ok(lookup(l, start, start + p.term.length).some(x => x.id === p.id && x.direct));
    }
  }
});

test("题号和选项唯一，重排保留参考答案", () => {
  assert.equal(new Set(bank.map(q => q.id)).size, bank.length);
  for (const q of bank) {
    const copy = [...q.options];
    const mixed = shuffle(q.options);
    assert.deepEqual(q.options, copy);
    assert.equal(new Set(mixed).size, 4);
    assert.ok(mixed.includes(q.answer));
    assert.ok(q.reason.length > 8 && q.stem.length > 5);
  }
});

test("分段选区区分直接命中与同句注释", () => {
  const l = rows.find(l => l.id === "n2-library");
  const pos = l.text.indexOf("ものの");
  const hits = lookup(l, pos, pos + 3);
  assert.deepEqual(hits.filter(p => p.direct).map(p => p.term), ["ものの"]);
  assert.ok(hits.some(p => p.term === "導入" && !p.direct));
  assert.ok(!hits.some(p => p.term === "仕組み"));
  const start = l.text.indexOf("そこで");
  assert.deepEqual(lookup(l, start, start + 3).map(p => p.term), ["仕組み"]);
});

test("FSRS 错题强制 Again，跨刷新保留历史并按到期边界、错题、标记排序", () => {
  const [a,b,c,d] = bank;
  const at = Date.parse("2026-12-22T08:00Z");
  let state = { [b.id]: {marked:true}, [d.id]: {marked:true} };
  state = record(state, a, a.answer, 3, at);
  state = record(state, b, b.answer, 4, at);
  state = record(state, c, c.options[1], 4, at);
  const wrong = latest(state[c.id]);
  assert.equal(wrong.grade, 1);
  assert.equal(latest(state[b.id]).grade, 4);
  assert.ok(wrong.due > at);
  assert.deepEqual(reviewQueue(bank, state, wrong.due - 1), []);
  assert.deepEqual(reviewQueue(bank, state, wrong.due), [c]);
  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(reviewQueue(bank, restored, Number.MAX_SAFE_INTEGER), [c,b,a]);
  state = record(restored, c, c.answer, 3, wrong.due);
  assert.equal(state[c.id].attempts.length, 2);
  assert.ok(latest(state[c.id]).due > wrong.due);
  assert.throws(() => record(state, a, "invalid", 3, at));
});
