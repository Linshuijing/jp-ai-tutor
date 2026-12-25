import assert from "node:assert/strict";
import test from "node:test";

const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { mergeNoteGroup, duplicateNoteGroups, noteIdentity } = await import(
  new URL("shared/note-merge.mjs", publishRoot)
);

const note = (overrides = {}) => ({
  id: "n1",
  book: "vocab",
  title: "食べた",
  body: "食べた［たべた］（動詞）：吃了",
  images: [],
  createdAt: 1,
  updatedAt: 1,
  source: null,
  ...overrides,
});


test("note-merge: 正文按创建顺序行级去重合并", () => {
  const older = note({ id: "n1", createdAt: 10, body: "行A\n行B" });
  const newer = note({ id: "n2", createdAt: 20, body: "行B\n行C\n" });
  const { note: merged, absorbedIds } = mergeNoteGroup([newer, older]);
  assert.equal(merged.body, "行A\n行B\n行C");
  assert.deepEqual(absorbedIds, ["n2"]);
  assert.equal(merged.id, "n1", "id 取最早那条");
  assert.equal(merged.createdAt, 10);
});


test("note-merge: 图片取并集、来源取最早的非空来源", () => {
  const a = note({ id: "n1", createdAt: 10, images: [{ id: "i1", name: "a", type: "image/png" }], source: null });
  const b = note({
    id: "n2",
    createdAt: 20,
    images: [
      { id: "i1", name: "a", type: "image/png" },
      { id: "i2", name: "b", type: "image/png" },
    ],
    source: { articleId: "a-2019", start: 0, end: 3, text: "食べ" },
  });
  const c = note({ id: "n3", createdAt: 5, source: { articleId: "a-2018", start: 9, end: 12, text: "食べ" } });
  const { note: merged } = mergeNoteGroup([a, b, c]);
  assert.deepEqual(
    merged.images.map((i) => i.id),
    ["i1", "i2"],
    "重复图片按 id 去重，顺序保留最早笔记在前",
  );
  assert.equal(merged.source.articleId, "a-2018", "取创建时间最早的非空来源");
});


test("note-merge: 标题优先用等于合并键（辞书形）的那条，统计快照取最新", () => {
  const a = note({
    id: "n1",
    createdAt: 10,
    title: "食べた",
    key: "食べる",
    kind: "word",
    stats: { v: 1, kind: "word", key: "食べる", dataStamp: "x", computedAt: 100 },
  });
  const b = note({
    id: "n2",
    createdAt: 20,
    title: "食べる",
    key: "食べる",
    kind: "word",
    stats: { v: 1, kind: "word", key: "食べる", dataStamp: "y", computedAt: 200 },
  });
  const { note: merged } = mergeNoteGroup([a, b]);
  assert.equal(merged.title, "食べる");
  assert.equal(merged.stats.dataStamp, "y");
  assert.equal(merged.kind, "word");
});


test("note-merge: 不同本子不合并，无 key 时退回标题", () => {
  const vocab = note({ id: "n1", book: "vocab", title: "食べる" });
  const grammar = note({ id: "n2", book: "grammar", title: "食べる" });
  assert.notEqual(noteIdentity(vocab), noteIdentity(grammar));
  assert.deepEqual(duplicateNoteGroups([vocab, grammar]), [], "跨本子同名不算重复");

  const sameBook = [vocab, note({ id: "n3", book: "vocab", title: "食べる" })];
  const groups = duplicateNoteGroups(sameBook);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].length, 2);
});


test("note-merge: 同辞书形的不同活用形识别为同一组", () => {
  const a = note({ id: "n1", title: "食べた", key: "食べる" });
  const b = note({ id: "n2", title: "食べれば", key: "食べる" });
  const groups = duplicateNoteGroups([a, b]);
  assert.equal(groups.length, 1, "key 相同即同一组，与标题表层形无关");
});
