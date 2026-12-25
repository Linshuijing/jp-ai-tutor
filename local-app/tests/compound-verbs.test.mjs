import assert from "node:assert/strict";
import test from "node:test";

// 发布产物才是线上真正运行的代码
const publishRoot = new URL("../.qw-pages/publish/", import.meta.url);
const { COMPOUND_AUXILIARY, compoundVerbCandidate } = await import(
  new URL("shared/compound-verbs.mjs", publishRoot)
);

const token = (surface, base, over = {}) => ({
  surface_form: surface,
  basic_form: base,
  pos: "動詞",
  conjugated_form: "連用形",
  ...over,
});


test("compound-verbs: 連用形 + 动词 组成复合动词候选", () => {
  assert.deepEqual(compoundVerbCandidate(token("書き", "書く"), token("連ね", "連ねる")), {
    base: "書き連ねる",
    surface: "書き連ね",
    head: "書き",
    tail: "連ねる",
  });
  // 后项是基本形时同样成立（書きうつす）
  assert.equal(compoundVerbCandidate(token("書き", "書く"), token("うつす", "うつす"))?.base, "書きうつす");
});


test("compound-verbs: 补助动词、する/来る、口语缩约、非连用形都不算", () => {
  for (const aux of ["いる", "ある", "しまう", "おく", "みる", "くれる"]) {
    assert.ok(COMPOUND_AUXILIARY.has(aux));
    assert.equal(compoundVerbCandidate(token("食べ", "食べる"), token("い", aux)), null, aux);
  }
  // する的连用形「し」不作前项
  assert.equal(compoundVerbCandidate(token("し", "する"), token("始め", "始める")), null);
  // 〜てしまう 的口语缩约
  assert.equal(compoundVerbCandidate(token("落ち", "落ちる"), token("ちゃっ", "ちゃう")), null);
  // 前项不是连用形（「食べた」的た形）
  assert.equal(
    compoundVerbCandidate(token("食べ", "食べる", { conjugated_form: "連用タ接続" }), token("始め", "始める")),
    null,
  );
  // 前项不是动词（書き 被分词器标成名词时）
  assert.equal(compoundVerbCandidate(token("書き", "書く", { pos: "名詞" }), token("連ね", "連ねる")), null);
  // 两个词同形（見る + 見る）
  assert.equal(compoundVerbCandidate(token("見", "見る"), token("見", "見る")), null);
  // 拼接后不足 3 字（見 + る）
  assert.equal(compoundVerbCandidate(token("見", "見る"), token("る", "る")), null);
});
