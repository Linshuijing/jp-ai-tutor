import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  library,
  entries,
  examples,
  hints,
  book,
  inspect,
  example,
  confirm,
  ref,
  context,
} from '../src/edition/lookup.mjs'
import { empty, plan, transition } from '../src/edition/study.mjs'
import { isDeepStrictEqual } from '../src/edition/equal.mjs'

const start = Date.UTC(2026, 2, 1)
const add = (data, result) => transition(data, { type: 'save', result })
const first = () => add(empty(), example('D1'))
const rate = { type: 'rate', phase: 'grade', id: 'D1', attempt: 'once', at: start, revision: 0, grade: 3 }
const find = (article, part) => {
  const p = article.snapshot.paragraphs.findIndex((s) => s.includes(part))
  const i = article.snapshot.paragraphs[p].indexOf(part)
  return inspect(article, p, i, i + part.length)
}

test('4 original articles and 12 sample readings have aligned translations and replayable anchors', () => {
  assert.equal(library.filter(a=>!a.marks).length, 16)
  assert.equal(
    library.filter(a=>a.rows).reduce((n, a) => n + a.rows.length, 0),
    98
  )
  assert.equal(new Set(examples.filter(x=>!book(x.articleId).marks).map((a) => a.target.usageId)).size, 23)
  for (const entry of entries) assert.ok(example(entry.target.usageId))
  for (const a of library) {
    assert.equal(a.snapshot.paragraphs.length, a.translations.length)
    assert.ok(a.translations.every(Boolean))
    for (const hit of hints(a)) {
      assert.deepEqual(confirm(ref(hit)), hit)
      for (const x of hit.expanded) assert.ok(context(hit).text.includes(x.quote))
    }
  }
})
test('continuous selection keeps both separate markers and full scope', () => {
  const hit = find(library[0], '読めば読むほど')
  assert.equal(hit.raw.length, 1)
  assert.deepEqual(
    hit.markers.map((x) => x.quote),
    ['ば', 'ほど']
  )
  assert.deepEqual(hit.markers, hit.expanded)
  assert.equal(hit.scope[0].quote, '読めば読むほど')
})
test('shared て stays pending until expanded explicitly', () => {
  const hit = find(library[2], 'て')
  assert.equal(hit.status, 'ambiguous')
  assert.throws(() => add(empty(), hit))
  assert.equal(find(library[2], '風邪を引いて').target.usageId, 'F1')
  assert.equal(find(library[2], 'てしまった').target.usageId, 'F2')
  const d = transition(empty(), { type: 'clip', result: hit })
  assert.equal(d.clips.length, 1)
  assert.equal(plan(d, start).cards.length, 0)
  assert.equal(transition(d, { type: 'clip', result: hit }).clips.length, 0)
})
test('N2 partial お得な retains context and displays お得 without granting an identity', () => {
  const hit = find(book('n2-58'), 'お得')
  assert.equal(hit.gloss.lemma, 'お得')
  assert.equal(hit.headReading, 'おとく')
  assert.equal(hit.gloss.reading, 'おとくな')
  assert.equal(hit.expanded[0].quote, 'お得な')
  assert.throws(() => add(empty(), hit))
  const d = transition(empty(), { type: 'clip', result: hit })
  assert.deepEqual(confirm(d.clips[0]), hit)
  assert.equal(plan(d, start).queue.length, 0)
})
test('unrecognized selections can be clipped but never rated', () => {
  const r = find(library[2], '冬')
  assert.equal(r.status, 'refused')
  assert.throws(() => add(empty(), r))
  assert.throws(() => transition(transition(empty(), { type: 'clip', result: r }), rate))
})
test('homographs remain separate and repeated saves preserve the original', () => {
  const d = add(add(first(), example('D2')), example('D1'))
  assert.equal(d.favorites.length, 2)
  const p = plan(transition(d, rate), start)
  assert.deepEqual(
    p.queue.map((c) => c.id),
    ['D2']
  )
  assert.equal(p.cards[1].sources.length, 1)
  assert.equal(d.rows.length, 0)
})
test('same usage aggregates sources, records the actual rotating prompt', () => {
  const d = examples.filter((x) => x.target.usageId === 'G1').reduce(add, empty())
  assert.equal(d.favorites.length, 1)
  const a = transition(d, { ...rate, id: 'G1' })
  const b = transition(a, {
    ...rate,
    id: 'G1',
    revision: 1,
    attempt: 'twice',
    at: plan(a, start).cards[0].due,
  })
  assert.deepEqual(
    b.rows.map((r) => r.event.anchor.articleId),
    ['rain', 'radio']
  )
  assert.equal(plan(b, start).cards[0].revision, 2)
})
test('archive pauses and reactivation preserves notes and FSRS history', () => {
  const d = transition(first(), rate)
  const action = { type: 'note', id: 'D1', previous: '', text: '传闻' }
  const n = transition(d, action)
  assert.throws(() => transition(n, action))
  const paused = transition(n, { type: 'remove', id: 'D1' })
  assert.equal(plan(paused, start).cards.length, 0)
  const card = plan(add(paused, example('D1')), start).cards[0]
  assert.equal(card.note, '传闻')
  assert.equal(card.due, plan(d, start).cards[0].due)
})
test('FSRS rate retries are idempotent with stale, conflicting and early attempts rejected', () => {
  const d = transition(first(), rate)
  assert.equal(transition(d, rate), d)
  assert.throws(() => transition(d, { ...rate, grade: 4 }))
  assert.throws(() => transition(first(), { ...rate, source: ref(example('D2')) }))
  assert.throws(() => transition(d, { ...rate, attempt: 'other' }))
  assert.throws(() => transition(d, { ...rate, attempt: 'other', revision: 1 }))
  assert.throws(() => transition(first(), { ...rate, grade: 5 }))
  assert.equal(plan(d, start).queue.length, 0)
  assert.ok(plan(d, start).cards[0].due > start)
})
test('short run and multi-day stability are different states', () => {
  let d = first(),
    at = start
  for (let i = 0; i < 3; i++) {
    d = transition(d, { ...rate, grade: 3, attempt: 'day' + i, revision: i, at })
    const c = plan(d, at).cards[0]
    assert.equal(c.status.stable, i === 2)
    assert.equal(c.status.short, i === 2)
    assert.equal(plan(d, c.due).cards[0].status.stable, false)
    at = Math.max(c.due, at + 4 * 86400000)
  }
})
test('exposure excludes assisted recall from scheduling', () => {
  const d = transition(first(), rate)
  for (const field of ['hint', 'translation', 'answer', 'demo']) {
    const copy = structuredClone(d)
    copy.rows[0].event.evidence.exposure[field] = 'yes'
    assert.equal(plan(copy, start).cards[0].revision, 0)
  }
})
test('bad version, quote, identity, owner and substituted expanded positions fail closed', () => {
  const hit = example('D1')
  assert.throws(() => add(empty(), { ...hit, target: example('D2').target }))
  for (const alter of [
    (d) => (d.favorites[0].sources[0].articleVersion = 'stale'),
    (d) => (d.favorites[0].sources[0].raw[0].quote = 'x'),
    (d) => (d.rows[0].event.ownerId = 'other'),
    (d) => (d.rows[0].event.anchor.expanded = d.rows[0].event.anchor.raw),
    (d) => (d.scheduler = 'future'),
  ]) {
    const d = transition(first(), rate)
    alter(d)
    assert.throws(() => plan(d, start))
  }
})
test('browser equality ignores key order, preserves array order, shape and nulls', () => {
  assert.ok(isDeepStrictEqual({ a: [1, null], b: true }, { b: true, a: [1, null] }))
  for (const v of [{ 0: 1 }, [null, 1], [1], null]) assert.ok(!isDeepStrictEqual([1, null], v))
})

test('study-only, unconfirmed and context actions cannot schedule', () => {
  for (const phase of ['study', 'recall', undefined]) {
    assert.throws(() => transition(first(), { ...rate, phase }))
  }
  assert.throws(() => transition(first(), { ...rate, type: 'application' }))
})
test('every imported word can be selected without losing the surface text', () => {
  let count = 0
  for (const article of library.filter(a=>a.rows)) {
    for (const [p, line] of article.rows.entries()) {
      for (const w of line.words) {
        const result = inspect(article, p, w.start - line.start, w.end - line.start)
        assert.equal(result.raw[0].quote, w.text)
        if (result.status !== 'matched') assert.equal(result.target, undefined)
        count++
      }
    }
  }
  assert.equal(count, 2089)
})
