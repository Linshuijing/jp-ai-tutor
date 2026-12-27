import test from 'node:test'
import assert from 'node:assert/strict'
import { seenKeys } from './contracts.mjs'
import { replay, translationAt, memoryStatus, DAY } from './review.mjs'
import { A, B, C, app, fixture, memory, rows, schedule, start } from './fixtures.mjs'

const run = (log, options = {}) => replay({ ...fixture, rows: log, ...options })
const target = (r, u = A) => r.targets.get(u.usageId)
const edit = (row, change) => {
  const copy = structuredClone(row)
  change(copy.event, copy)
  return copy
}
const state = replay(fixture)

test('16 observations, two scheduled recalls and seven independent application records', () => {
  assert.equal(rows.length, 16)
  assert.deepEqual(state.audit.map(x => x.result), [
    'memory', 'application', 'hint', 'application', 'application', 'translation', 'translation',
    'guess', 'demo', 'application', 'repeat', 'application', 'application', 'application',
    'unknown:demo', 'memory'
  ])
  assert.deepEqual(target(state).card.grades, [3, 1])
  assert.deepEqual(target(state).application.map(r => r.eventId), ['e02', 'e04', 'e10', 'e12', 'e14'])
  assert.equal(target(state).application[0].verdict, 'incorrect')
  assert.equal(target(state, B).application.length, 1)
  assert.equal(target(state, C).application.length, 1)
  assert.equal(target(state, C).card, null)
  assert.equal(memoryStatus(state, A.usageId, start + 10 * DAY).stable, false)
})

test('reverse delivery, JSON roundtrip and full retry yield identical replay', () => {
  const copies = JSON.parse(JSON.stringify(rows))
  assert.deepEqual(run(copies.reverse()), state)
  assert.deepEqual(run([...copies, ...rows]), state)
})
test('equal timestamps sort consistently by eventId', () => {
  const a = app(1, 1, 'commute'), b = app(2, 1, 'commute')
  assert.deepEqual(run([a, b]), run([b, a]))
  assert.deepEqual(run([b, a]).audit.map(r => r.result), ['application', 'repeat'])
})
test('same eventId with altered payload or sidecar rejected before adapter invocation', () => {
  for (const change of [(e) => { e.evidence.grade = 1 }, (_, r) => { r.guessed = 'yes' }]) {
    assert.throws(() => run([rows[0], edit(rows[0], change)],
      { schedule: () => assert.fail('scheduler executed') }), /event conflict/)
  }
})
test('new eventId cannot bypass the attempt tuple; separate usages are allowed', () => {
  const newId = e => { e.eventId = 'new' }
  for (const r of [rows[0], rows[1]]) assert.throws(() => run([r, edit(r, newId)]), /attempt conflict/)
  const other = edit(rows[4], e => { e.attemptId = rows[1].event.attemptId })
  assert.equal(run([rows[1], other]).audit.length, 2)
})
test('cross-channel reuse of an attempt and cross-account injection fail closed', () => {
  const wrong = edit(rows[1], e => { e.attemptId = 'a1' })
  assert.throws(() => run([rows[0], wrong]), /channel conflict/)
  const other = edit(rows[0], e => { e.ownerId = 'other' })
  assert.throws(() => run([rows[0], other]), /owner mismatch/)
  assert.equal(target(run([other], { ownerId: 'other' })).revision, 1)
})
test('wrong memory revision and missing adapter fail, retries use original revision', () => {
  assert.throws(() => run([memory(1, 0, 3, 1)]), /revision conflict/)
  assert.throws(() => run([rows[0]], { schedule: undefined }), /missing scheduler/)
  assert.equal(target(run([rows[0], structuredClone(rows[0])])).revision, 1)
})
test('adapter receives only ApplyMemory, no application action or sidecar', () => {
  const calls = []
  const actual = run(rows, { schedule(prev, req) {
    calls.push(req)
    return schedule(prev, req)
  } })
  assert.deepEqual(calls, [rows[0], rows[15]])
  assert.deepEqual(target(actual).card, target(run([rows[0], rows[15]])).card)
  const onlyApp = run(rows.slice(1, -1), { schedule: undefined })
  for (const s of onlyApp.targets.values()) {
    assert.equal(s.revision, 0)
    assert.equal(s.card, null)
    assert.equal('mastery' in s, false)
  }
})
test('reject mixed kinds, scores outside 1–4, application revision and invalid modes', () => {
  for (const grade of [0, 5, 2.5, '3']) assert.throws(() => run([memory(1, 0, grade, 0)]))
  assert.throws(() => run([memory(1, 0, 3, 0, 'ai-reading')]))
  assert.throws(() => run([app(1, 0, 'school', {}, 'correct', 'flash')]))
  assert.throws(() => run([{ ...rows[1], expectedRevision: 0 }]))
  assert.throws(() => run([edit(rows[1], e => { e.evidence.grade = 4 })]))
  assert.throws(() => run([edit(rows[0], e => { e.evidence.verdict = 'correct' })]))
})

for (const k of seenKeys) test('exposure ' + k + ' requires a known no for independent evidence', () => {
  for (const row of [rows[0], rows[1]]) {
    for (const value of ['yes', 'unknown']) {
      const r = edit(row, e => { e.evidence.exposure[k] = value })
      const s = target(run([r], { schedule: undefined }))
      assert.equal(s.memory.length + s.application.length, 0)
      assert.equal(s.recommendAfterMs, 0)
    }
    assert.throws(() => run([edit(row, e => { delete e.evidence.exposure[k] })]))
    assert.throws(() => run([edit(row, e => { e.evidence.exposure[k] = false })]))
  }
})
test('translation timing: prior, simultaneous, later and unknown', () => {
  for (const [times, seen] of [[[start - 1], 'yes'], [[start], 'yes'], [[start + 1], 'no'], [null, 'unknown']]) {
    const translation = translationAt(start, times)
    assert.equal(translation, seen)
    const s = target(run([app(1, 0, 'school', { translation })]))
    assert.equal(s.application.length, Number(seen === 'no'))
  }
})
test('translation verdict may be partial; unknown and explicit guesses remain audit only', () => {
  const tr = app(1, 0, 'school', {}, 'partial', 'translation')
  assert.equal(target(run([tr])).application[0].verdict, 'partial')
  assert.equal(target(run([app(2, 0, 'school', {}, 'unknown')])).application.length, 0)
  for (const guessed of ['yes', 'unknown']) {
    assert.equal(target(run([{ ...tr, guessed }])).application.length, 0)
    assert.equal(target(run([{ ...rows[0], guessed }])).revision, 0)
  }
})
test('a later article version in the same material family is still repeat exposure', () => {
  const r = app(2, 1, 'school')
  const v2 = edit(r, e => { e.anchor.articleVersion = 'v2' })
  const s = fixture.snapshots.find(x => x.articleId === 'school')
  const result = run([app(1, 0, 'school'), v2], { snapshots: [...fixture.snapshots, { ...s, articleVersion: 'v2' }] })
  assert.equal(result.audit[1].result, 'repeat')
})
test('unknown schema, policy, target, article or time cannot silently cross versions', () => {
  for (const change of [
    e => { e.schemaVersion++ }, e => { e.policyVersion++ }, e => { e.target.usageVersion++ },
    e => { e.target.entryId = 'other' }, e => { e.anchor.articleVersion = 'missing' },
    e => { e.occurredAtMs = -1 }
  ]) assert.throws(() => run([edit(rows[1], change)]))
  assert.throws(() => run([], { usages: [A, { ...A, usageVersion: 2 }] }), /duplicate usage/)
})
