import { test } from 'node:test'
import assert from 'node:assert/strict'
import { empty, plan, transition } from '../src/edition/study.mjs'
import { book, example, examples, inspect } from '../src/edition/lookup.mjs'
import {
  exportBackup,
  readBackup,
  previewBackup,
  mergeBackup,
  MAX_BYTES,
} from '../src/edition/backup.mjs'

const now = Date.UTC(2026, 8, 1)
const save = (d, id) => transition(d, { type: 'save', result: example(id) })
const note = (d, text) => transition(d, { type: 'note', id: 'D1', previous: '', text })
const rate = (d, attempt = 'trial', grade = 3) => {
  const c = plan(d, now).cards.find((c) => c.id === 'D1')
  return transition(d, {
    type: 'rate',
    id: 'D1',
    phase: 'grade',
    revision: c.revision,
    at: c.due || now,
    grade,
    attempt,
  })
}
function sample() {
  let d = rate(note(save(empty(), 'D1'), '传闻 🍂\n第二行'))
  for (const result of examples.filter((x) => x.target.usageId === 'G1'))
    d = transition(d, { type: 'save', result })
  d = transition(d, { type: 'remove', id: 'G1' })
  return transition(d, { type: 'clip', result: inspect(book('radio'), 0, 10, 11) })
}
test('empty device round trip preserves notes, archived sources, clips and exact FSRS due', async () => {
  const data = sample(),
    text = await exportBackup(data)
  const p = await previewBackup(empty(), text)
  assert.deepEqual(p.after, { favorites: 2, paused: 1, notes: 1, sources: 3, clips: 1, rows: 1 })
  const restored = mergeBackup(empty(), (await readBackup(p.action.text)).data, p.action.expected)
  assert.deepEqual(restored, data)
  assert.deepEqual(plan(restored, now).cards, plan(data, now).cards)
  assert.deepEqual(plan(save(restored, 'G1'), now).cards.find((c) => c.id === 'G1').sources.length, 2)
})
test('duplicate or older prefix is a no-op, newer prefix extends only the missing tail', async () => {
  const old = sample(),
    fresh = rate(old, 'second')
  for (const d of [old, fresh])
    assert.equal((await previewBackup(fresh, await exportBackup(d))).action, null)
  assert.equal(mergeBackup(fresh, old, fresh), fresh)
  assert.deepEqual(mergeBackup(old, fresh, old), fresh)
})
test('independent cards coexist and missing notes are filled without losing local ones', () => {
  const local = save(save(empty(), 'D2'), 'D1'),
    incoming = sample()
  const combined = mergeBackup(local, incoming, local)
  assert.equal(combined.favorites.length, 3)
  assert.equal(combined.favorites.find((f) => f.target.usageId === 'D1').note, '传闻 🍂\n第二行')
  assert.equal(mergeBackup(combined, local, combined), combined)
  assert.equal(local.rows.length, 0)
})
test('divergent note, history or paused state rejects the entire batch', async () => {
  const first = save(empty(), 'D1'),
    file = await exportBackup(sample())
  for (const d of [
    note(first, '本机笔记'),
    rate(first, 'fork'),
    rate(first, 'trial', 4),
    transition(first, { type: 'remove', id: 'D1' }),
  ]) {
    const baseline = structuredClone(d)
    await assert.rejects(previewBackup(d, file), /冲突|不同|分歧/)
    assert.deepEqual(d, baseline)
  }
})
test('post-preview edit invalidates restore, even for an unrelated card', async () => {
  const current = empty()
  const { action } = await previewBackup(current, await exportBackup(sample()))
  const modified = save(current, 'C1')
  assert.throws(() => mergeBackup(modified, sample(), action.expected), /预检后/)
  assert.deepEqual(modified, save(current, 'C1'))
})
test('reject malformed, incompatible, oversized or corrupted files', async () => {
  const text = await exportBackup(sample())
  for (const invalid of [
    '',
    text.slice(0, -2),
    'null',
    '{}',
    ' '.repeat(MAX_BYTES + 1),
    text.replace('传闻', '损坏'),
    JSON.stringify({ ...JSON.parse(text), version: 2 }),
  ]) {
    await assert.rejects(previewBackup(empty(), invalid))
  }
})
test('validate content independently of digest and reject orphaned or invalid evidence', async () => {
  for (const change of [
    (d) => (d.favorites[0].note = 4),
    (d) => (d.favorites[0].active = 'true'),
    (d) => d.favorites.push(d.favorites[0]),
    (d) => d.clips.push(d.clips[0]),
    (d) => d.rows.push(d.rows[0]),
    (d) => (d.rows[0].event.ownerId = 'wrong'),
    (d) => (d.rows[0].event.anchor.articleVersion = 'wrong'),
    (d) => (d.rows[0].event.evidence.grade = 5),
    (d) => (d.rows[0].event.evidence.exposure.hint = 'yes'),
    (d) => (d.rows[0].expectedRevision = 1),
    (d) => d.favorites.pop(),
    (d) => (d.scheduler = 'other'),
    (d) => (d.unknown = true),
  ]) {
    const d = sample()
    change(d)
    assert.throws(() => mergeBackup(empty(), d, empty()))
    await assert.rejects(exportBackup(d))
  }
})
test('IDB read/write boundary refuses stale plans and aborts without a partial write', async (t) => {
  // Minimal isolated transaction double. Only oncomplete commits the staged copy.
  let stored = empty(),
    writes = 0,
    abort = false
  const db = {
    transaction() {
      let pending,
        aborted = false
      const tx = {
        abort() {
          aborted = true
          tx.onabort()
        },
        objectStore: () => ({
          get() {
            const req = { result: structuredClone(stored) }
            queueMicrotask(() => {
              req.onsuccess()
              if (aborted) return
              if (abort) return tx.abort()
              if (pending) {
                stored = pending
                writes++
              }
              tx.oncomplete()
            })
            return req
          },
          put(value) {
            pending = structuredClone(value)
          },
        }),
      }
      return tx
    },
  }
  const previous = globalThis.indexedDB
  t.after(() => {
    if (previous === undefined) delete globalThis.indexedDB
    else globalThis.indexedDB = previous
  })
  globalThis.indexedDB = {
    open() {
      const req = { result: db }
      queueMicrotask(() => req.onsuccess())
      return req
    },
  }
  const { transact } = await import('../src/edition/store.mjs?isolated')
  const text = await exportBackup(sample())
  const { action } = await previewBackup(empty(), text)
  abort = true
  await assert.rejects(transact(action))
  assert.deepEqual(stored, empty())
  abort = false
  await transact({ type: 'save', result: example('D2') })
  await assert.rejects(transact(action), /预检后/)
  assert.deepEqual(stored, save(empty(), 'D2'))
  const approved = (await previewBackup(stored, text)).action
  await assert.rejects(transact({ ...approved, text: 'invalid' }))
  const result = await transact(approved)
  assert.deepEqual(result, stored)
  assert.equal(result.favorites.length, 3)
  assert.equal((await previewBackup(stored, text)).action, null)
  assert.equal(writes, 2)
})

test('same occurrence with different raw selections keeps local selection and historical prompt', () => {
  const hit = example('D1')
  const { p, start, end } = hit.expanded[0]
  const result = inspect(book(hit.articleId), p, start, end)
  const local = transition(empty(), { type: 'save', result })
  const incoming = rate(save(empty(), 'D1'))
  const merged = mergeBackup(local, incoming, local)
  assert.equal(merged.favorites[0].sources.length, 1)
  assert.deepEqual(merged.favorites[0].sources[0].raw, result.raw)
  assert.deepEqual(merged.rows[0].event.anchor.raw, hit.raw)
  assert.equal(plan(merged, now).cards[0].due, plan(incoming, now).cards[0].due)
})
