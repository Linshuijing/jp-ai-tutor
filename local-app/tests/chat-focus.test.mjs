import assert from "node:assert/strict";
import test from "node:test";

// 与线上产物同源：构建时 shared 会复制进发布目录
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { focusContext } = await import(new URL("shared/chat-focus.mjs", publishRoot));


test("chat-focus: 用标记锁定重复假名中的确切一处", () => {
  const text =
    "大学生である娘は、教科書を持ち出してわたしの言葉を否定する彼女に、間違いを正す必要があった。別の学生にも同じ話をした。";
  const target = text.indexOf("彼女に") + "彼女".length;
  const context = focusContext(text, target, target + 1);

  assert.ok(context);
  assert.ok(context.marked.includes("彼女⟦に⟧、"), `定位片段应紧贴「彼女」：${context.marked}`);
  assert.equal(context.marked.match(/⟦/g)?.length, 1, "只能有一个选区起点标记");
  assert.equal(context.marked.match(/⟧/g)?.length, 1, "只能有一个选区终点标记");
  assert.equal(context.sentence, "大学生である娘は、教科書を持ち出してわたしの言葉を否定する彼女に、間違いを正す必要があった。");
});


test("chat-focus: 同一句里的两个同形假名定位结果不同", () => {
  const text = "この庭に咲いた花に水をやる。";
  const first = text.indexOf("に");
  const second = text.indexOf("に", first + 1);
  const a = focusContext(text, first, first + 1);
  const b = focusContext(text, second, second + 1);

  assert.ok(a && b);
  assert.ok(a.marked.includes("この庭⟦に⟧咲いた"), a.marked);
  assert.ok(b.marked.includes("花⟦に⟧水を"), b.marked);
  assert.notEqual(a.marked, b.marked);
  assert.equal(a.sentence, text);
  assert.equal(b.sentence, text);
});


test("chat-focus: 超长句保留上下文，但标记始终只包围选区", () => {
  const text = "あ".repeat(200) + "映画" + "い".repeat(200) + "。";
  const start = 200;
  const context = focusContext(text, start, start + 2);
  assert.ok(context);
  assert.ok(context.marked.includes("⟦映画⟧"));
  assert.equal(context.marked.length, 36 + 2 + 36 + 2);
  assert.equal(context.sentence.length, text.length);
});


test("chat-focus: 非法偏移返回 null", () => {
  const text = "庭に花が咲く。";
  assert.equal(focusContext(text, -1, 1), null);
  assert.equal(focusContext(text, 1, 1), null);
  assert.equal(focusContext(text, 0, text.length + 1), null);
  assert.equal(focusContext(text, 1.5, 2), null);
});
