import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const raw = JSON.parse(await readFile(new URL("../data/lexicon.json", import.meta.url), "utf8"));

// loadLexicon 只从 /api/lexicon 取一次数据；测试里用同一份离线词表顶替网络请求
globalThis.fetch = async () => ({ ok: true, json: async () => raw });
const { loadLexicon, LEXICON_VERSION } = await import("../src/lib/lexicon.ts");
const lexicon = await loadLexicon();
assert.ok(lexicon, "词表加载失败");

test("词表版本与前端缓存参数一致（改词表必须同步 +1）", () => {
  assert.equal(String(raw.version), LEXICON_VERSION);
});

test("无上下文时保持原有最长匹配行为", () => {
  assert.deepEqual(
    lexicon.scan("食べた").map((hit) => hit.surface),
    ["食べ", "た"],
  );
  // 这是截图里的误切分：只看选区会把「こばれる」拆成「孩子 / ば / れる」
  assert.deepEqual(
    lexicon.scan("こばれる").map((hit) => hit.surface),
    ["こ", "ば", "れる"],
  );
});

test("同句上下文能纠正少选开头假名的切分", () => {
  const hits = lexicon.scan("こばれる", 5, { before: "職場へは", after: "。タイム" });
  assert.deepEqual(
    hits.map((hit) => hit.surface),
    ["はこば", "れる"],
  );
  assert.equal(hits[0].entry?.lemma, "はこぶ");
  assert.equal(hits[0].start, -1); // 命中的「は」在选区外
  assert.equal(hits[0].end, 2);
  assert.equal(hits[0].entry?.pos, "動詞");
});

test("选中词的后半段也按完整词形命中", () => {
  const hits = lexicon.scan("れ", 5, { before: "ど", after: "か。" });
  assert.deepEqual(
    hits.map((hit) => hit.surface),
    ["どれ"],
  );
  assert.equal(hits[0].entry?.pos, "代名詞");
});

test("历年出现的词形来自上下文命中的辞书形，而不是误切出的单假名", () => {
  const forms = lexicon.formsOf("こばれる", { before: "職場へは", after: "。" });
  assert.ok(forms.includes("はこぶ"));
  assert.ok(forms.includes("はこば"));
  assert.ok(!forms.includes("こ"));
});

test("复合动词整词命中，不再拆成「書き + 連ね + た」", () => {
  const hits = lexicon.scan("書き連ねた");
  assert.equal(hits[0].surface, "書き連ね");
  assert.equal(hits[0].entry?.lemma, "書き連ねる");
  assert.equal(hits[0].entry?.pos, "動詞");
  assert.equal(hits[0].entry?.reading, "かきつらねる");
  assert.ok((hits[0].entry?.zh ?? "").length > 0);
  assert.deepEqual(lexicon.formsOf("書き連ねた")[0], "書き連ねる");
});

test("词形撞车：后接て/た时按动词活用形解释（ふけて≠头皮屑）", () => {
  const hits = lexicon.scan("ふけて");
  assert.equal(hits[0].surface, "ふけ");
  assert.equal(hits[0].entry?.pos, "動詞");
  assert.equal(hits[0].entry?.lemma, "ふける");
});

test("「…の身なのだ」不误判成「皆」", () => {
  const hits = lexicon.scan("みなのだ", 5, { before: "なまけものの", after: "。死は" });
  assert.equal(hits[0].surface, "み");
  assert.equal(hits[0].entry?.lemma, "身");
});
