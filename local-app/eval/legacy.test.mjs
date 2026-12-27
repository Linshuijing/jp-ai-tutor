// Characterization tests for 7184ea6. A future production fix may change these observations.
import test from "node:test";
import assert from "node:assert/strict";
import { task, parseLesson, verifyReading } from "../shared/context-reading.mjs";
import { compileReader, inspectRange } from "../shared/reader.mjs";

test("旧行为 7184ea6｜task 丢弃用法身份，拒绝同名不同义双目标", () => {
  const targets = ["appearance", "hearsay"].map(usageId => ({
    entryId: "sou", usageId, usageVersion: 1, title: "そうだ", form: "そうだ"
  }));
  assert.deepEqual(task({ topic: "雨", targets: targets.slice(0, 1) }).targets, [{ title: "そうだ", form: "そうだ" }]);
  assert.throws(() => task({ topic: "雨", targets }));
});

test("旧行为 7184ea6｜缺ほど的98字候选过结构，模拟盲答一致即可 verified", () => {
  const input = task({ topic: "読書", targets: [{ title: "～ば～ほど", form: "読めば読むほど" }] });
  const quote = "雨が降れば休む。";
  const fixture = {
    title: "休み", text: quote + "今日は天気が悪い。".repeat(10), zh: "下雨就休息。",
    items: [{ quote, stem: "どの場合に休むか。", options: ["雨の日", "晴れの日", "休日", "毎日"], reason: "这是条件句。" }]
  };
  assert.equal(fixture.text.length, 98);
  assert(!fixture.text.includes("ほど"));
  const lesson = parseLesson(fixture, input, () => 0);
  const answer = { index: lesson.items[0].answer + 1, unique: true, relevant: true };
  assert.equal(answer.index, 4);
  assert.equal(verifyReading(lesson, { answers: [answer] }).verified, true);
  for (const delta of [{ index: 1 }, { unique: false }, { relevant: false }]) {
    assert.throws(() => verifyReading(lesson, { answers: [{ ...answer, ...delta }] }), /disagreement/);
  }
  fixture.items[0].options[1] = "雨の日";
  assert.throws(() => parseLesson(fixture, input, () => 0));
});

test("旧行为 7184ea6｜传闻误译为样态，模拟 ok 仍通过格式检查", () => {
  const input = task({ action: "translate", text: "予報によると、雨が降るそうだ。",
    answer: "看样子要下雨了。", targets: [{ title: "そうだ", form: "降るそうだ", usageId: "sou.hearsay" }] });
  const item = { ok: true, reason: "这是样态。", usageId: "sou.appearance" };
  assert.deepEqual(parseLesson({ feedback: "已核对", items: [item] }, input).items, [{ ok: true, reason: item.reason }]);
});

test("旧行为 7184ea6｜重复表层词条报错，代理对内部仍可命中", () => {
  assert.throws(() => compileReader(["中。"], "", "#名詞\n中 なか 内部\n中 ちゅう 期间"), /重复/);
  const model = { full: "📚本。", sentences: [
    { start: 0, end: 4, words: [{ start: 0, end: 2, entry: true }], phrases: [], parts: [] }
  ] };
  assert(inspectRange(model, 1, 2)?.word);
});
