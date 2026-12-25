import assert from "node:assert/strict";
import test from "node:test";

import {
  analyzeFreeQuestions,
  analyzeHits,
  normalizePointAnalyses,
  usageFingerprint,
} from "../shared/point-analysis.mjs";
import { freeItem, keysForHit, slotKey } from "../shared/point-items.mjs";


const point = {
  id: "hodo",
  name: "ほど",
  usages: [
    { key: "1", label: "程度（ほど～ない）" },
    { key: "2", label: "大约" },
  ],
};

const usageHit = {
  articleId: "203-2011-cloze-01",
  year: 2011,
  section: "cloze",
  passageIndex: 1,
  title: "2011 完型",
  kind: "usage",
  scope: "quiz",
  start: 100,
  end: 200,
  sentence: "13．…",
  sentenceClamped: false,
  matches: [],
  quiz: {
    number: 13,
    kind: "usage",
    stem: "文中の「…」の「ほど」と同じ使い方のものはどれか。",
    quoted: "ほど",
    sameOrDifferent: "same",
    passage: { text: "二十種類ほどの手仕事場を見た", start: 10, end: 24, found: true },
    options: ["A", "B", "C", "D"].map((label) => ({ label, text: `${label} 的句子` })),
    blank: null,
  },
};


function analysesFor(hit, keys, usageBySlot) {
  const items = {};
  for (const entry of keysForHit(hit, point)) {
    items[entry.key] = {
      usage: usageBySlot[entry.slot] ?? "1",
      label: "程度",
      meaning: "程度、左右",
      reason: "测试判据",
      confidence: 0.8,
    };
  }
  return normalizePointAnalyses({
    version: 1,
    promptVersion: 1,
    harness: "test",
    generatedAt: "2026-11-25T00:00:00.000Z",
    corpusHash: "abc123",
    points: {
      [point.id]: {
        usageKeys: keys,
        usageFingerprint: usageFingerprint(keys),
        items,
      },
    },
    free: {},
  });
}


test("keysForHit：辨析题 5 个槽位，键格式与导出/导入一致", () => {
  const entries = keysForHit(usageHit, point);
  assert.deepEqual(
    entries.map((e) => e.slot),
    ["passage", "A", "B", "C", "D"],
  );
  assert.equal(entries[0].key.startsWith("203-2011-cloze-01|usage|q13|passage|"), true);
  // 键由「条目 id + 槽位 + 槽位文本哈希」构成，长度稳定
  assert.equal(entries[0].key.split("|").length, 5);
});


test("analyzeHits：判读并入命中，用法分布求和等于命中数", () => {
  const keys = ["1", "2"];
  const analyses = analysesFor(usageHit, keys, { passage: "1", A: "2", B: "2", C: "1", D: "2" });
  const merged = analyzeHits([usageHit], point, analyses, { corpusHash: "abc123" });

  assert.equal(merged.analysis.available, true);
  assert.equal(merged.analysis.coverage, 1);
  assert.equal(merged.analysis.corpusStale, false);
  assert.equal(merged.hits[0].analyses.length, 5);
  assert.equal(merged.hits[0].analyses[0].slot, "passage");
  assert.equal(merged.hits[0].analyses[0].usage, "1");

  const total = merged.usageStats.reduce((n, s) => n + s.count, 0);
  assert.equal(total, 1, "一个命中只按主判读计一次");
  assert.equal(merged.usageStats.find((s) => s.key === "1").count, 1);
  assert.equal(merged.usageStats.find((s) => s.key === "missing").count, 0);
});


test("analyzeHits：other 与缺判读分别入桶，不混进手册用法", () => {
  const keys = ["1", "2"];
  const otherAnalyses = analysesFor(usageHit, keys, { passage: "other" });
  const other = analyzeHits([usageHit], point, otherAnalyses, { corpusHash: "abc123" });
  assert.equal(other.usageStats.find((s) => s.key === "other").count, 1);
  assert.equal(other.usageStats.find((s) => s.key === "1").count, 0);

  const missing = analyzeHits([usageHit], point, null, { corpusHash: "abc123" });
  assert.equal(missing.analysis.available, false);
  assert.equal(missing.usageStats.find((s) => s.key === "missing").count, 1);
  assert.equal(missing.hits[0].analyses[0].missing, true);
});


test("analyzeHits：用法指纹不一致时整体降级，不按旧 key 猜", () => {
  const analyses = normalizePointAnalyses({
    version: 1,
    harness: "test",
    corpusHash: "abc123",
    points: {
      [point.id]: {
        usageKeys: ["1", "2"],
        usageFingerprint: "stale-fingerprint",
        items: {},
      },
    },
  });
  const merged = analyzeHits([usageHit], point, analyses, { corpusHash: "abc123" });
  assert.equal(merged.analysis.available, false);
  assert.equal(merged.analysis.coverage, 0);
  assert.equal(merged.usageStats.find((s) => s.key === "missing").count, 1);
});


test("analyzeFreeQuestions：手册外条目按 free 判读并入", () => {
  const ref = {
    articleId: "203-2012-cloze-01",
    year: 2012,
    section: "cloze",
    passageIndex: 1,
    number: 15,
    stem: "文中の「…」の「として」と同じ使い方のものはどれか。",
    target: "として",
    relation: "same",
    start: 10,
    end: 60,
    passage: { text: "すべて家族を前提として", found: true },
    options: ["A", "B", "C", "D"].map((label) => ({ label, text: `${label} 的句子` })),
  };
  const item = freeItem(ref);
  const free = {};
  for (const slot of item.slots) {
    free[slotKey(item, slot)] = {
      label: slot.id === "passage" ? "表示身份、资格" : "表示立场",
      meaning: "作为……",
      reason: "测试判据",
      confidence: 0.9,
    };
  }
  const analyses = normalizePointAnalyses({
    version: 1,
    harness: "test",
    corpusHash: "abc123",
    points: {},
    free,
  });
  const result = analyzeFreeQuestions([ref], analyses);
  assert.equal(result.length, 1);
  assert.equal(result[0].analyses.length, 5);
  assert.equal(result[0].analyses[0].label, "表示身份、资格");
  assert.equal(result[0].analyses.every((a) => a.usage === null), true);
});
