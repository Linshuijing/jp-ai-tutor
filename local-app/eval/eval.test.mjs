import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { anchorOf, resolveAlias, targetGate, validateAnchor, validateApplyMemory, validateCorpus } from "./contract.mjs";
import { compareFirstPass, scoreMatching, scoreGeneration, scoreEvents } from "./score.mjs";
import { simulate, synthetic } from "./simulated.mjs";

const dev = readFileSync(new URL("./dev-seven.jsonl", import.meta.url), "utf8").trim().split(/\r?\n/).map(JSON.parse);
const matched = r => ({ caseId: r.caseId, status: "matched", target: r.gold.target, anchor: anchorOf(r) });
const status = (r, status) => ({ caseId: r.caseId, status });
const clone = structuredClone;

test("原型｜16条原创开发标注，7组，段内 UTF-16 和多段复原", () => {
  assert.equal(validateCorpus(dev).length, 16);
  assert.equal(new Set(dev.map(x => x.group)).size, 7);
  assert(dev.every(r => r.split === "dev"));
  assert.equal(dev[0].raw[0].start, 8);
  assert.deepEqual(dev[11].raw, [{ p: 1, start: 5, end: 10, quote: "てしまった" }]);
  assert.deepEqual(anchorOf(dev[12]).expanded.map(x => x.quote), ["ば", "ほど"]);
  assert.notDeepEqual(dev[4].raw, dev[4].gold.expanded);
  assert.throws(() => anchorOf(dev[14]), /empty/);
});

test("原型｜拒拆代理对、乱序、重叠、越界、空区间、无关选区和过期版本", () => {
  const { snapshot } = dev[0];
  const a = anchorOf(dev[0]);
  for (const [start, end] of [[0, 1], [1, 2], [2, 2], [-1, 2], [0, 99], [0, 2.5]]) {
    const bad = { p: 0, start, end, quote: snapshot.paragraphs[0].slice(start, end) };
    assert.throws(() => validateAnchor({ ...a, raw: [bad] }, snapshot), /surrogate|range|integer/);
  }
  assert.throws(() => validateAnchor({ ...a, raw: [] }, snapshot), /empty/);
  assert.throws(() => validateAnchor({ ...a, expanded: [...a.raw, ...a.raw] }, snapshot), /overlap/);
  assert.throws(() => validateAnchor({ ...a, articleVersion: "v0" }, snapshot), /stale/);
  assert.throws(() => validateAnchor({ ...a, raw: [{ ...a.raw[0], quote: "いた" }] }, snapshot), /quote/);
  assert.throws(() => validateAnchor({ ...a, raw: [{ p: 0, start: 0, end: 2, quote: "📚" }] }, snapshot), /unrelated/);
  assert.throws(() => anchorOf(dev[12], [...dev[12].gold.expanded].reverse()), /order/);
});

test("原型｜同族改文、换ID同文双向泄漏与权限缺失", () => {
  const r = clone(dev[11]);
  r.split = "blind"; // throwaway split flag on public text, never an actual holdout
  for (const pair of [[r, dev[10]], [dev[10], r]]) assert.throws(() => validateCorpus(pair), /leakage/);
  const copy = clone(dev[0]);
  copy.caseId = "copy";
  copy.split = "regression";
  copy.snapshot.articleId += "-copy";
  copy.snapshot.materialFamilyId += "-copy";
  assert.throws(() => validateCorpus([dev[0], copy]), /leakage/);
  copy.snapshot.rights = { uses: [], basis: null };
  assert.throws(() => validateCorpus([copy]), /permission/);
  assert.throws(() => validateCorpus([dev[0], dev[0]]), /duplicate/);
});

test("原型｜同名异义，别名仅按命名空间、旧键、版本及 verified 单目标解析", () => {
  const a = dev[6], b = dev[7];
  assert.equal(a.title, b.title);
  assert.notDeepEqual(a.gold.target, b.gold.target);
  const ref = { namespace: "old", legacyKey: a.title, mappingVersion: 1 };
  const pending = { ...ref, state: "pending", candidates: [a.gold.target, b.gold.target] };
  const alias = { ...ref, state: "verified", target: b.gold.target };
  assert.deepEqual(resolveAlias(ref, [pending]), { legacy: ref, target: null });
  assert.equal(resolveAlias(ref, [{ ...pending, candidates: [a.gold.target] }]).target, null);
  assert.deepEqual(resolveAlias(ref, [alias]).target, b.gold.target);
  for (const patch of [{ namespace: "new" }, { legacyKey: "x" }, { mappingVersion: 2 }]) {
    assert.equal(resolveAlias({ ...ref, ...patch }, [alias]).target, null);
  }
  assert.throws(() => resolveAlias(ref, [alias, pending]), /conflicting/);
  assert.throws(() => resolveAlias(ref, [{ ...alias, candidates: [] }]), /fields/);
});

test("原型｜缺ほど、倒序、错义译文、旧义项版本均不能确认，通过标记仍待复核", () => {
  const target = dev[12].gold.target;
  const gate = quote => targetGate(target, target, quote);
  assert.equal(gate(dev[14].snapshot.paragraphs[0]), "missing_or_unordered_marker");
  assert.equal(gate("ほど遠ければ"), "missing_or_unordered_marker");
  assert.equal(gate("読めば読むほど"), "needs_review");
  assert.equal(targetGate(dev[7].gold.target, dev[6].gold.target), "wrong_usage");
  assert.equal(targetGate(target, { ...target, usageVersion: 2 }), "wrong_usage");
  assert.equal(targetGate(target, target), "missing_or_unordered_marker");
  assert.equal(targetGate(dev[7].gold.target, dev[7].gold.target), "needs_review");
});

test("模拟 E1｜三个分母独立，严格多段与义项命中分开，缺失答复按错误留在分母", () => {
  const rows = [...dev];
  for (const i of [14, 14, 15]) rows.push({ ...dev[i], caseId: "extra" + rows.length });
  const pred = rows.slice(0, 10).map(matched);
  for (const r of rows.slice(10, 12)) pred.push({ ...matched(r), target: dev[0].gold.target });
  for (const r of [rows[12], rows[13], rows[14], rows[16]]) pred.push(status(r, "refused"));
  pred.push(status(rows[15], "ambiguous"));
  for (const r of rows.slice(17)) pred.push({
    caseId: r.caseId, status: "matched", target: dev[12].gold.target, anchor: anchorOf(r, r.raw)
  });
  const s = scoreMatching(rows, pred);
  assert.deepEqual([s.coverage, s.answeredAccuracy, s.top1, s.falsePositiveRate, s.ambiguityHandled, s.strictPass],
    [12/14, 10/12, 10/14, 1/3, 1/2, 13/19]);
  const d = dev[12], partial = matched(d);
  partial.anchor = anchorOf(d, [d.gold.expanded[0]]);
  const p = scoreMatching([d], [partial]);
  assert.equal(p.top1, 1);
  assert.equal(p.strictTop1, 0);
  const miss = scoreMatching(dev, []);
  assert.deepEqual([miss.errors, miss.top1, miss.answeredAccuracy, miss.refusalSuccess], [16, 0, null, 0]);
  assert.throws(() => scoreMatching(dev, [matched(d), matched(d)]), /duplicate/);
});

test("模拟 E2｜约束×盲审四组人工计数，盲审一致不替代独立标签", () => {
  const arms = simulate();
  assert.deepEqual(Object.values(arms).map(s => [s.delivered, s.valid, s.cost]),
    [[94,68,100],[67,59,147],[90,79,110],[77,75,155]]);
  const s = arms.G11;
  assert.deepEqual([s.quality, s.validPerRequest, s.costPerValid, s.rejectedGood, s.rejectedBad],
    [75/77, 0.75, 155/75, 4, 9]);
  const candidate = { candidateId: "c", slot: 0, decision: "deliver", blindAnswerAgreed: true, humanValid: null };
  const input = [{ requestId: "r", slots: 1, attempts: [{ attemptIndex: 0, costUnits: 1, candidates: [candidate] }] }];
  assert.throws(() => scoreGeneration(input), /pending/);
  candidate.humanValid = false;
  assert.equal(scoreGeneration(input).valid, 0);
});

test("模拟 E2｜首轮对齐任务包、候选与独立标签，禁止盲审偷偷换题或引入重试", () => {
  const base = synthetic([6,68,0,0,100], "G0");
  const pair = changed => compareFirstPass({ G00: base, G01: changed, G10: base, G11: base });
  assert.throws(() => pair(base.slice(1)), /manifest/);
  const changed = clone(base);
  changed[7].attempts[0].candidates[0].humanValid = false;
  assert.throws(() => pair(changed), /identity/);
  changed[0].attempts.push({ attemptIndex: 1, costUnits: 1, candidates: [] });
  assert.throws(() => pair(changed), /retries/);
});

test("模拟 E2｜多目标、重试归原请求、失败成本、重复交付和零分母", () => {
  const attempt = (attemptIndex, ...candidateIds) => ({
    attemptIndex, costUnits: 2, candidates: candidateIds.map((candidateId, slot) =>
      ({ candidateId, slot, decision: "deliver", humanValid: true }))
  });
  const requests = [
    { requestId: "one", slots: 1, attempts: [attempt(0), attempt(1,"a")] },
    { requestId: "two", slots: 3, attempts: [attempt(0,"b","c")] },
    { requestId: "three", slots: 1, attempts: [attempt(0)] }
  ];
  const s = scoreGeneration(requests);
  assert.deepEqual([s.validPerRequest, s.slotYield, s.completeRate, s.retries, s.cost], [1, 3/5, 1/3, 1, 8]);
  const none = scoreGeneration([requests[2]]);
  assert.deepEqual([none.quality, none.validPerRequest, none.costPerValid, none.cost], [null, 0, null, 2]);
  assert.equal(scoreGeneration([]).validPerRequest, null);
  assert.throws(() => scoreGeneration([requests[0],requests[0]]), /duplicate request/);
  requests[0].attempts.push(attempt(2,"d"));
  assert.throws(() => scoreGeneration(requests), /duplicate delivery/);
});

const no = { demo: "no", hint: "no", translation: "no", answer: "no", repeat: "no" };
const application = { kind: "application", mode: "translation", verdict: "correct", exposure: no };
const memory = { kind: "memory", mode: "flash", grade: 3, exposure: no };
function event(id, evidence = application, priorFamilyExposure = "no") {
  return { event: {
    schemaVersion: 1, eventId: id, ownerId: "sim-owner", attemptId: "try-" + id,
    target: dev[0].gold.target, occurredAtMs: 123, policyVersion: 1, evidence,
    anchor: anchorOf(dev[0])
  }, snapshot: dev[0].snapshot, priorFamilyExposure };
}

test("模拟 E3｜记忆、自评、提示和未知暴露不充当独立应用，错误进入分母", () => {
  const stream = [event("a", memory), event("b"), event("b"),
    event("c", { ...application, exposure: { ...no, hint: "yes" } }),
    event("d", { ...application, verdict: "incorrect", mode: "ai-reading" }),
    event("e", application, "yes"), event("f", application, "unknown")];
  assert.deepEqual(scoreEvents(stream),
    { unique: 6, duplicate: 1, memory: 1, eligible: 2, correct: 1, partial: 0, accuracy: 0.5 });
  for (const k of Object.keys(no)) for (const v of ["yes", "unknown"]) {
    assert.equal(scoreEvents([event(k, { ...application, exposure: { ...no, [k]: v } })]).eligible, 0);
  }
  const unanchored = event("z");
  delete unanchored.event.anchor;
  assert.equal(scoreEvents([unanchored]).eligible, 0);
  assert.equal(scoreEvents([event("u", { ...application, verdict: "partial" })]).partial, 1);
  assert.equal(scoreEvents([event("u", { ...application, verdict: "unknown" })]).accuracy, null);
  assert.throws(() => scoreEvents([event("x"), event("x", memory)]), /event conflict/);
  const reused = event("y");
  reused.event.attemptId = "try-x";
  assert.throws(() => scoreEvents([event("x"), reused]), /attempt conflict/);
  assert.throws(() => scoreEvents([event("x", memory), reused]), /channel/);
});

test("原型｜ApplyMemory 只接受无辅助的记忆事件，应用评分不能调度", () => {
  const check = evidence => validateApplyMemory({ event: event("m", evidence).event, expectedRevision: 0 }, dev[0].snapshot);
  check(memory);
  check({ ...memory, mode: "recall", grade: 1, exposure: { ...no, repeat: "yes" } });
  assert.throws(() => check(application), /channel/);
  assert.throws(() => check({ ...memory, grade: 5 }), /memory/);
  assert.throws(() => check({ ...memory, exposure: { ...no, answer: "unknown" } }), /assisted/);
  assert.throws(() => check({ ...memory, verdict: "correct" }), /fields/);
});
