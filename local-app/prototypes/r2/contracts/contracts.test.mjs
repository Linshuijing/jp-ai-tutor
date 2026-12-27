import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { validateSnapshot, validateAnchor, toArticleSpan, validateAlias,
  validateEvent, validateApplyMemory, createRegistry } from "./validate.mjs"

const f = JSON.parse(readFileSync(new URL("./fixtures.json", import.meta.url), "utf8"))
const { snapshot: s, anchor, grammar, alias, application: app, memory: req } = f
const owner = app.ownerId, usage = app.target.usageId
const copy = structuredClone
const span = (p, start, end, quote) => ({ p, start, end, quote })

test("partial word and discontinuous grammar preserve raw selection and exact quotes", () => {
  assert.equal(validateSnapshot(s), s)
  assert.equal(validateAnchor(anchor, s), anchor)
  assert.equal(validateAnchor(grammar, s), grammar)
  const full = s.paragraphs.join("\n\n")
  assert.deepEqual(grammar.expanded.map(x => {
    const y = toArticleSpan(x, s)
    assert.equal(y.start, x.start + 11)
    return full.slice(y.start, y.end)
  }), ["も", "ば", "も"])
  const both = [anchor.raw[0], grammar.raw[0]]
  validateAnchor({ ...anchor, raw: both, expanded: [...anchor.expanded, ...grammar.expanded] }, s)
})

for (const [name, x, message] of [
  ["cross paragraph", span(0, 7, 12, "る。\n\n雨"), /outside/],
  ["negative", span(0, -1, 1, "🍵"), /integer/],
  ["fraction", span(0, 0.5, 2, "🍵"), /integer/],
  ["empty", span(0, 7, 7, ""), /outside/],
  ["missing paragraph", span(2, 0, 1, "雨"), /outside/],
  ["high surrogate", span(0, 0, 1, "\ud83c"), /surrogate/],
  ["low surrogate", span(0, 1, 2, "\udf75"), /surrogate/],
  ["quote mismatch", span(0, 6, 8, "いる"), /quote/]
]) test(name, () => assert.throws(() => toArticleSpan(x, s), message))

test("reject empty, overlapping, unsorted, unrelated or stale anchors", () => {
  for (const expanded of [[], [...grammar.expanded].reverse(), [...anchor.expanded, ...anchor.raw], grammar.expanded])
    assert.throws(() => validateAnchor({ ...anchor, expanded }, s))
  for (const k of ["articleId", "articleVersion"])
    assert.throws(() => validateAnchor({ ...anchor, [k]: "other" }, s), /snapshot/)
  assert.throws(() => validateSnapshot({ ...s, paragraphs: ["庭\n池"] }))
})

test("snapshot is pinned by value; rights independent and require basis", () => {
  const r = createRegistry(), input = copy(s)
  r.register(input)
  input.paragraphs[0] += "朝。"
  assert.throws(() => r.register(input), /snapshot conflict/)
  r.register({ ...input, articleVersion: "v2" })
  assert.throws(() => r.register({ ...s, rights: { uses: ["share"], basis: null } }), /basis/)
  r.register({ ...s, rights: { uses: ["test"], basis: "author-test-grant" } })
  const anchored = { ...app, anchor }
  assert.throws(() => validateEvent(anchored))
  assert.equal(r.application(owner, anchored), "accepted")
})

test("legacy key stays pending until verified; no title or standard fallback", () => {
  assert.equal(validateAlias(alias), alias)
  const { candidates, ...base } = alias
  validateAlias({ ...base, state: "verified", target: candidates[0] })
  validateAlias({ ...base, candidates: [] })
  for (const input of [{ ...alias, target: candidates[0] }, { ...alias, state: "verified" },
    { ...alias, candidates: [candidates[0], candidates[0]] }, { ...alias, standard: "aru" }])
    assert.throws(() => validateAlias(input))
})

test("AI and translation never advance revision, even without hints", () => {
  const r = createRegistry()
  for (const mode of ["ai-reading", "translation"]) {
    const event = { ...app, eventId: mode, attemptId: mode,
      evidence: { ...app.evidence, mode, exposure: req.event.evidence.exposure } }
    assert.equal(r.application(owner, event), "accepted")
    assert.throws(() => r.memory(owner, { event, expectedRevision: 0 }), /application/)
    assert.throws(() => validateEvent({ ...event, evidence: { ...event.evidence, grade: 3 } }))
  }
  assert.equal(r.revision(owner, usage), 0)
})

test("exposure flags are required; unknown is distinct from no", () => {
  for (const k of ["demo", "hint", "translation", "answer"]) {
    for (const value of ["yes", "unknown"]) {
      const x = copy(req)
      x.event.evidence.exposure[k] = value
      validateEvent(x.event)
      assert.throws(() => validateApplyMemory(x), /independent/)
    }
  }
  const a = copy(app)
  delete a.evidence.exposure.repeat
  assert.throws(() => validateEvent(a), /repeat/)
})

test("version, grade, source and channel checks", () => {
  for (const patch of [{ schemaVersion: 2 }, { policyVersion: 0 }, { occurredAtMs: -1 },
    { target: { ...app.target, usageVersion: 0 } }])
    assert.throws(() => validateEvent({ ...app, ...patch }))
  for (const patch of [{ grade: 5 }, { mode: "ai-reading" }])
    assert.throws(() => validateEvent({ ...req.event, evidence: { ...req.event.evidence, ...patch } }))
  assert.throws(() => createRegistry().application(owner, req.event), /channel/)
})

test("retries, conflicting payloads, stale revisions and distinct owners", () => {
  const r = createRegistry()
  assert.throws(() => r.memory("other", req), /owner/)
  assert.equal(r.memory(owner, req), "accepted")
  assert.equal(r.memory(owner, copy(req)), "duplicate")
  const next = copy(req)
  next.event.evidence.grade = 1
  assert.throws(() => r.memory(owner, next), /event conflict/)
  next.event.eventId = "next"
  assert.throws(() => r.memory(owner, next), /attempt conflict/)
  next.event.attemptId = "new-attempt"
  assert.throws(() => r.memory(owner, next), /revision conflict/)
  assert.equal(r.revision(owner, usage), 1)
  next.expectedRevision = 1
  assert.equal(r.memory(owner, next), "accepted")
  assert.equal(r.revision(owner, usage), 2)
  r.memory("other", { ...req, event: { ...req.event, ownerId: "other" } })
  assert.equal(r.revision("other", usage), 1)
})

test("one attempt may cover distinct usages without duplicating one", () => {
  const r = createRegistry()
  assert.equal(r.application(owner, app), "accepted")
  assert.equal(r.application(owner, app), "duplicate")
  const second = { ...app, eventId: "another", target: alias.candidates[1] }
  assert.equal(r.application(owner, second), "accepted")
  assert.throws(() => r.application(owner, { ...app, eventId: "retry" }), /attempt/)
})

test("an application attempt cannot be relabeled as recall", () => {
  const r = createRegistry()
  r.application(owner, app)
  const reused = copy(req)
  reused.event.attemptId = app.attemptId
  assert.throws(() => r.memory(owner, reused), /attempt channel/)
  assert.equal(r.revision(owner, usage), 0)
  assert.equal(r.memory(owner, req), "accepted")
})
