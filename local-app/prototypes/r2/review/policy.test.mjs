import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveLegacy, snapshotIndex, validateAnchor, validateUsage } from './contracts.mjs'
import { replay, memoryStatus, mayRecommend, DAY } from './review.mjs'
import { A, B, C, aliases, app, fixture, groups, legacy, memory, rows, start } from './fixtures.mjs'

const run = (rows, config) => replay({ ...fixture, rows, config })
const read = (r, u = A) => r.targets.get(u.usageId)
const status = (r, now) => memoryStatus(r, A.usageId, now)
test('auto-only cooldown has half-open boundaries and is per usage', () => {
  const first = run([app(1, 0, 'commute')])
  assert.equal(mayRecommend(read(first), start + DAY - 1, 'auto-context'), false)
  assert.equal(mayRecommend(read(first), start + DAY, 'auto-context'), true)
  assert.equal(mayRecommend(read(first), start + DAY + 1, 'auto-context'), true)
  assert.equal(mayRecommend(read(first, C), start + 1, 'auto-context'), true)
  assert.equal(mayRecommend(read(first, B), start + 1, 'auto-context'), true)
  assert.equal(mayRecommend(read(first), start + 1, 'manual'), true)
})
test('independent manual work is retained during cooldown, excluded work does not extend it', () => {
  const r = run(rows.slice(0, 4))
  assert.deepEqual(read(r).application.map(a => a.eventId), ['e02', 'e04'])
  const until = rows[3].event.occurredAtMs + DAY
  assert.equal(read(r).recommendAfterMs, until)
  assert.equal(read(run(rows.slice(0, 9))).recommendAfterMs, until)
})
test('memory due at boundary remains available while context automation is cooling', () => {
  const s = read(run([memory(1, 0, 1, 0), app(2, 0, 'commute')]))
  assert.equal(mayRecommend(s, start + 59_999, 'due-memory'), false)
  assert.equal(mayRecommend(s, start + 60_000, 'due-memory'), true)
  assert.equal(mayRecommend(s, start + 60_000, 'auto-context'), false)
})
test('policy version, cooldown duration and time zone configurable', () => {
  const row = structuredClone(rows[1])
  row.event.policyVersion = 2
  for (const cooldownMs of [0, 3600000]) {
    const s = read(run([row], { policyVersion: 2, cooldownMs }))
    assert.equal(s.recommendAfterMs, row.event.occurredAtMs + cooldownMs)
  }
  assert.throws(() => run([], { cooldownMs: -1 }))
  assert.throws(() => run([], { timeZone: 'Not/AZone' }))
})
const log = (days, grades = []) => days.map((d, i) => memory(i, d, grades[i] ?? 3, i))
test('same-day streak is short-term only; no application-only mastery', () => {
  assert.deepEqual(status(run(log([0, 0.001, 0.002])), start + 0.002 * DAY),
    { days: 1, due: false, short: true, stable: false })
  assert.deepEqual(status(run(rows.slice(1, -1)), start + 10 * DAY),
    { days: 0, due: false, short: false, stable: false })
})
test('seven elapsed days inclusive, three distinct study dates, latest three grades >= 3 and not due', () => {
  const r = run(log([0, 3, 7], [3, 4, 3]))
  assert.equal(status(r, start + 7 * DAY).stable, true)
  assert.equal(status(r, read(r).card.dueMs - 1).stable, true)
  assert.deepEqual(status(r, read(r).card.dueMs), { days: 3, due: true, short: true, stable: false })
  assert.equal(status(run(log([0, 3, 7 - 1 / DAY])), start + 7 * DAY).stable, false)
  assert.equal(status(run(log([0, 7, 7.001])), start + 7.001 * DAY).stable, false)
  assert.equal(status(run(log([0, 3, 7], [3, 2, 4])), start + 7 * DAY).short, false)
  assert.throws(() => status(r, start), /future memory/)
})
test('historic days count across full memory history, the last three determine the streak', () => {
  const r = run(log([0, 3, 8, 8.001, 8.002], [1, 2, 3, 4, 3]))
  assert.equal(status(r, start + 8.002 * DAY).stable, true)
})
test('study dates use configured zone, not host zone', () => {
  const records = log([0, 0.7, 7]) // 01:00Z and 17:48Z cross midnight only in Shanghai
  assert.equal(status(run(records), start + 7 * DAY).days, 3)
  assert.equal(status(run(records, { timeZone: 'UTC' }), start + 7 * DAY).days, 2)
})
test('legacy alias requires exact namespace, key and version and a single verified target', () => {
  for (const ref of [legacy, { ...legacy, namespace: 'other' }, { ...legacy, mappingVersion: 2 }])
    assert.deepEqual(resolveLegacy(ref, aliases), { retained: ref })
  const ref = { ...legacy, legacyKey: 'old-suru' }
  assert.deepEqual(resolveLegacy(ref, aliases), { retained: ref, target: B })
  assert.deepEqual(resolveLegacy(legacy, [{ ...aliases[0], candidates: [A] }]), { retained: legacy })
  assert.throws(() => resolveLegacy(ref, [aliases[1], aliases[1]]), /alias conflict/)
  assert.throws(() => resolveLegacy(ref, [{ ...aliases[1], candidates: [A] }]))
  assert.throws(() => resolveLegacy(legacy, [{ ...aliases[0], candidates: [A, A] }]))
})
test('unversioned legacy attempts cannot masquerade as independent StudyEvents', () => {
  assert.throws(() => run([{ event: { at: start, correct: true, grade: 3, mode: 'choice' } }]))
  assert.equal(run([]).targets.size, 0)
})
const all = Object.values(groups).flat()
const index = snapshotIndex(all.map(c => c.snapshot))
for (const [name, entries] of Object.entries(groups)) test('anchor roundtrip ' + name, () => {
  assert.equal(Object.keys(groups).length, 7)
  for (const { target, anchor, snapshot } of entries) {
    validateUsage(target)
    assert.deepEqual(validateAnchor(anchor, index), snapshot)
  }
})
test('UTF16 ranges reject split surrogates, mismatched text, empty, unrelated and unordered spans', () => {
  const anchor = groups['～ば～ほど'][0].anchor
  for (const modify of [
    a => { a.raw = [] }, a => { a.expanded = [] }, a => { a.expanded.reverse() },
    a => { a.expanded.push(a.expanded[1]) }, a => { a.raw[0].p = 1 },
    a => { a.raw[0].quote = '違う' }, a => { a.raw[0].end = 4 },
    a => { a.raw[0] = { p: 0, start: 0, end: 2, quote: '📘' } },
    a => { a.raw[0].end = 1000 }
  ]) {
    const bad = structuredClone(anchor)
    modify(bad)
    assert.throws(() => validateAnchor(bad, index))
  }
  const bad = structuredClone(anchor)
  bad.expanded[0].start = 1
  assert.throws(() => validateAnchor(bad, index), /split surrogate/)
})
test('same article version cannot silently change text or family, rights require basis', () => {
  const s = all[0].snapshot
  for (const patch of [{ paragraphs: ['変化'] }, { materialFamilyId: 'other' }, { rights: { uses: ['x'], basis: null } }])
    assert.throws(() => snapshotIndex([s, { ...s, ...patch }]))
})
