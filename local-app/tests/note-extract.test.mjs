import assert from "node:assert/strict";
import test from "node:test";

const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { buildExtractPrompt, normalizeExtractOutput, stripJsonFence, EXTRACT_MAX_NOTES } = await import(
  new URL("shared/note-extract.mjs", publishRoot)
);


test("note-extract: 提示词包含「一条语法一条笔记」与用户额外要求", () => {
  const plain = buildExtractPrompt({ imageCount: 2 });
  assert.match(plain.system, /一条语法点一条笔记/);
  assert.match(plain.system, /不要编造/);
  assert.match(plain.system, /JSON/);
  assert.match(plain.user, /图片共 2 张/);
  assert.ok(!plain.user.includes("额外要求"));

  const guided = buildExtractPrompt({ imageCount: 1, instruction: "标题统一用 ～てしまう 这种形式，只要例句" });
  assert.match(guided.user, /额外要求/);
  assert.match(guided.user, /～てしまう/);
  // 超长要求会被截断，避免把提示词撑爆
  const long = buildExtractPrompt({ instruction: "あ".repeat(2000) });
  assert.ok(long.user.length < 1200);
});


test("note-extract: 能剥掉代码块与前后杂讯", () => {
  assert.equal(stripJsonFence('```json\n{"notes":[]}\n```'), '{"notes":[]}');
  assert.equal(stripJsonFence('好的，结果如下：{"notes":[]} 以上'), '{"notes":[]}');
  assert.equal(stripJsonFence("[1,2]"), "[1,2]");
});


test("note-extract: 规范化笔记（默认本子、去空、去重、截断上限）", () => {
  const raw = JSON.stringify({
    notes: [
      { book: "grammar", title: "～てしまう", body: "接续：Vて\n意义：完成/遗憾" },
      { book: "grammar", title: "～てしまう", body: "重复条目应被合并" },
      { book: "unknown", title: "気が済む", body: "心情舒畅" },
      { title: "", body: "没有标题" },
      { book: "vocab", title: "食べる", body: "" },
    ],
  });
  const { notes, problems } = normalizeExtractOutput(raw);
  assert.deepEqual(notes, [
    { book: "grammar", title: "～てしまう", body: "接续：Vて\n意义：完成/遗憾" },
    { book: "grammar", title: "気が済む", body: "心情舒畅" },
  ]);
  assert.ok(problems.some((p) => p.includes("缺少标题")));
  assert.ok(problems.some((p) => p.includes("正文为空")));
});


test("note-extract: 超过上限只保留前 N 条，非 JSON 直接判失败", () => {
  const many = { notes: Array.from({ length: EXTRACT_MAX_NOTES + 5 }, (_, i) => ({ title: `语法${i}`, body: "例句" })) };
  assert.equal(normalizeExtractOutput(many).notes.length, EXTRACT_MAX_NOTES);

  const bad = normalizeExtractOutput("这不是 JSON");
  assert.equal(bad.notes.length, 0);
  assert.deepEqual(bad.problems, ["输出不是合法 JSON"]);

  assert.deepEqual(normalizeExtractOutput({ foo: 1 }).problems, ["缺少 notes 数组"]);
});
