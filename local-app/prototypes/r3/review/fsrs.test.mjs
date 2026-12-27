import test from 'node:test'
import assert from 'node:assert/strict'
import { A, B, C, app, memory, rows, start } from '../../r2/review/fixtures.mjs'
import { DAY, mayRecommend, memoryStatus } from '../../r2/review/review.mjs'
import { loadFsrs } from './fsrs.mjs'

const { run, version, fuzz } = await loadFsrs(process.argv[2] ?? process.env.R3_NODE_MODULES)
const get = (result, target = A) => result.targets.get(target.usageId)
const full = run()
const crossDay = [memory(1, 0, 3, 0), memory(2, 3, 3, 1), memory(3, 7, 4, 2)]
const tied = [memory(9, 0, 3, 0, 'flash'), memory(1, 0, 4, 1)]

test('project-pinned ts-fsrs / FSRS-6.0, no fuzz or implicit dependency fallback', async () => {
  assert.equal(version, 'v5.4.2 using FSRS-6.0')
  assert.equal(fuzz, false)
  await assert.rejects(loadFsrs(''), /node_modules/)
})

test('R2 16-event replay retains native card state across two independent reviews', t => {
  assert.equal(full.audit.length, 16)
  const s = get(full)
  assert.deepEqual(s.memory.map(m => [m.eventId, m.grade]), [['e01', 3], ['e16', 1]])
  assert.deepEqual([A, B, C].map(u => get(full, u).application.length), [5, 1, 1])
  assert.deepEqual([A, B, C].map(u => get(full, u).revision), [2, 0, 0])
  const { native: card, dueMs } = s.card
  assert.equal(card.reps, 2)
  assert.equal(card.elapsed_days, 10)
  assert.equal(card.last_review.getTime(), start + 10 * DAY)
  assert.equal(dueMs, card.due.getTime())
  assert.equal(dueMs, start + 10 * DAY + 60_000)
  assert.equal(card.stability, 0.75916016)
  assert.equal(card.difficulty, 7.39450274)
  assert.deepEqual(s.card, get(run([rows[0], rows.at(-1)])).card)
  t.diagnostic(JSON.stringify({ version, fuzz, card }))
})

test('application alone never schedules, including failures, translations and exposed items', () => {
  const applications = rows.filter(r => r.event.evidence.kind === 'application')
  const result = run([...applications, app(90, 11, 'school', { answer: 'yes' }, 'incorrect', 'translation')])
  assert.equal(result.targets.size, 3)
  for (const s of result.targets.values()) {
    assert.equal(s.card, null)
    assert.equal(s.revision, 0)
    assert.deepEqual(s.memory, [])
  }
  const before = get(run([rows[0]])).card
  assert.deepEqual(get(run(rows.slice(0, -1))).card, before)
  assert.equal(before.dueMs, start + 600_000)
})

test('flash and recall require independence; guess and help do not change an existing card', () => {
  const initial = memory(1, 0, 3, 0, 'flash')
  const before = get(run([initial]))
  for (const flag of ['demo', 'hint', 'translation', 'answer', 'guessed']) {
    for (const value of ['yes', 'unknown']) {
      const blocked = memory(2, 1, 4, 1)
      if (flag === 'guessed') blocked.guessed = value
      else blocked.event.evidence.exposure[flag] = value
      assert.deepEqual(get(run([initial, blocked])), before)
    }
  }
  for (const repeat of ['no', 'yes', 'unknown']) {
    const normal = memory(2, 1, 4, 1)
    normal.event.evidence.exposure.repeat = repeat
    assert.equal(get(run([initial, normal])).card.native.reps, 2)
  }
  assert.throws(() => run([memory(1, 0, 3, 0, 'translation')]), /invalid memory/)
})

test('same entry, different usages: each card matches its isolated replay', () => {
  assert.equal(A.entryId, C.entryId)
  assert.notEqual(A.usageId, C.usageId)
  const other = [memory(10, 0, 4, 0, 'recall', C)]
  const combined = run([...crossDay, ...other])
  assert.deepEqual(get(combined), get(run(crossDay)))
  assert.deepEqual(get(combined, C), get(run(other), C))
  assert.equal(get(combined, C).card.dueMs, start + 8 * DAY)
  assert.equal(get(combined).card.native.reps, 3)
  assert.equal(get(combined, C).card.native.reps, 1)
})

test('transport retries are idempotent; reused attempts and changed event payloads fail', () => {
  const copy = JSON.parse(JSON.stringify(rows))
  assert.deepEqual(run([...copy.reverse(), ...rows]), full)
  const retry = structuredClone(rows[0])
  retry.event.eventId = 'other-id'
  assert.throws(() => run([rows[0], retry]), /attempt conflict/)
  const changed = structuredClone(rows[0])
  changed.event.evidence.grade = 4
  assert.throws(() => run([rows[0], changed]), /event conflict/)
})

test('same millisecond: revision 0 before 1 despite reverse lexical IDs and arrival order', t => {
  const normal = run(tied)
  assert.deepEqual(run([...tied].reverse()), normal)
  assert.deepEqual(get(normal).memory.map(m => m.eventId), ['e09', 'e01'])
  assert.equal(get(normal).card.native.reps, 2)
  assert.equal(get(normal).card.dueMs, start + 4 * DAY)
  for (const expectedRevision of [0, 2]) {
    assert.throws(() => run([{ ...tied[1], expectedRevision }, tied[0]]), /revision conflict/)
  }
  t.diagnostic(get(normal).card.native.due.toISOString())
})

test('elapsed days and actual due boundary drive R2 long-term memory status', t => {
  const r = run(crossDay)
  const { native: card, dueMs } = get(r).card
  assert.equal(card.elapsed_days, 4)
  assert.equal(card.scheduled_days, 43)
  assert.equal(dueMs, start + 50 * DAY)
  assert.deepEqual(memoryStatus(r, A.usageId, dueMs - 1),
    { days: 3, short: true, stable: true, due: false })
  assert.deepEqual(memoryStatus(r, A.usageId, dueMs),
    { days: 3, short: true, stable: false, due: true })
  assert.deepEqual(run([...crossDay].reverse()), r)
  t.diagnostic(card.due.toISOString())
})

test('three same-day successes prove only a short streak', () => {
  const log = [0, 1, 2].map(i => memory(i, i / 1440, 3, i))
  const r = run(log)
  assert.deepEqual(memoryStatus(r, A.usageId, start + 120_000),
    { days: 1, short: true, stable: false, due: false })
})

test('context cooldown never suppresses a due recall', () => {
  const s = get(run([memory(1, 0, 1, 0), app(2, 0, 'breakfast')]))
  assert.equal(mayRecommend(s, s.card.dueMs, 'auto-context'), false)
  assert.equal(mayRecommend(s, s.card.dueMs, 'due-memory'), true)
  assert.equal(mayRecommend(s, s.card.dueMs, 'manual'), true)
})
