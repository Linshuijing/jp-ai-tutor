import test from 'node:test'
import assert from 'node:assert/strict'
import { book, library, entries, example, confirm, inspect } from '../src/edition/lookup.mjs'
import {
  readingLayers,
  readingSelection,
  guide,
  contrast,
  searchGloss,
} from '../src/edition/reading-guide.mjs'
import { transition, empty } from '../src/edition/study.mjs'
import { exportBackup, readBackup } from '../src/edition/backup.mjs'

test('all existing paragraphs open a readable guide instead of a lexical target', () => {
  for (const a of library) {
    for (const [p, t] of a.snapshot.paragraphs.entries()) {
      const r = readingSelection(a, p, 0, t.length)
      assert.equal(r.paragraphGuide, true)
      assert.equal(r.raw[0].quote, t)
      assert.equal(r.target, undefined)
      const g = guide(a, p)
      assert.ok(g.structure?.trim())
      assert.equal(g.translation, a.translations[p])
      assert.ok(g.points.every((h) => h.raw[0].p === p))
    }
  }
})
test('sentence with or without punctuation limits links to that sentence', () => {
  const a = book('rain')
  const end = a.snapshot.paragraphs[0].indexOf('。')
  for (const i of [end, end + 1]) {
    assert.ok(readingSelection(a, 0, 0, i).paragraphGuide)
    assert.deepEqual(
      guide(a, 0, 0, i).points.map((h) => h.target.usageId),
      ['A1'],
    )
  }
  assert.deepEqual(
    guide(a, 0, end + 1).points.map((h) => h.target.usageId),
    ['A2', 'D2'],
  )
  assert.deepEqual(
    guide(a, 2).points[0].markers.map((x) => x.quote),
    ['ば', 'ほど'],
  )
})
test('lexical lookup remains available and comparison examples replay', () => {
  const a = book('rain')
  const start = a.snapshot.paragraphs[0].indexOf('そうだった')
  assert.equal(readingSelection(a, 0, start, start + 2).target.usageId, 'D2')
  for (const u of entries) {
    const c = contrast(u.target.usageId)
    if (!c) continue
    assert.ok(c.explanation && c.entries.length >= 2)
    for (const v of c.entries)
      assert.equal(confirm(example(v.target.usageId)).target.usageId, v.target.usageId)
  }
})
test('ambiguous imported word exposes its exact gloss without binding progress', async () => {
  const a = book('n2-66'),
    p = 5,
    start = a.snapshot.paragraphs[p].indexOf('出掛ける')
  const r = readingSelection(a, p, start, start + 4)
  assert.equal(r.status, 'ambiguous')
  assert.equal(r.gloss.lemma, '出掛ける')
  assert.equal(r.target, undefined)
  assert.throws(() => transition(empty(), { type: 'save', result: r }))
  const d = transition(empty(), { type: 'clip', result: r })
  assert.deepEqual((await readBackup(await exportBackup(d))).data, d)
})
test('changing reader intent does not change replay of existing versioned anchors', () => {
  const a = book('n2-58'),
    end = a.snapshot.paragraphs[0].length
  const old = inspect(a, 0, 0, end)
  assert.ok(old.target)
  assert.equal(confirm(old).target.usageId, old.target.usageId)
  assert.equal(readingSelection(a, 0, 0, end).target, undefined)
  assert.throws(() => transition(empty(), { type: 'save', result: readingSelection(a, 0, 0, end) }))
})

test('original gloss search accepts lemma, surface, normalized kana and Chinese with replayable offsets', () => {
  const matches = searchGloss('お得')
  const hit = matches.find((m) => m.entry.text === 'お得な')
  assert.ok(hit)
  for (const q of ['お得な', 'オトクナ', 'ｵﾄｸﾅ', hit.entry.meaning]) {
    assert.ok(searchGloss(q).includes(hit), q)
  }
  assert.equal(confirm(hit.anchor).gloss.lemma, 'お得')
  assert.deepEqual(searchGloss('  '), [])
  const multi = searchGloss('ある')
  assert.ok(multi.length > 1)
  assert.ok(multi.every((m) => !m.anchor.target))
})

test('new sentence clips survive backup without replacing legacy word anchors or creating cards', async () => {
  const a = book('n2-58'),
    end = a.snapshot.paragraphs[0].length
  const old = inspect(a, 0, 0, end)
  const result = readingSelection(a, 0, 0, end)
  const saved = transition(empty(), { type: 'clip', result })
  assert.equal(saved.favorites.length, 0)
  assert.equal(saved.rows.length, 0)
  const restored = (await readBackup(await exportBackup(saved))).data
  assert.deepEqual(restored, saved)
  assert.equal(confirm(old).target.usageId, 'A3')
  const forged = structuredClone(saved)
  forged.clips[0].expanded = [{ p: 0, start: 0, end: 1, quote: a.snapshot.paragraphs[0][0] }]
  await assert.rejects(exportBackup(forged))
})

test('a partial selection offers separate word, construction, sentence and paragraph scopes', () => {
  const a = book('rain')
  const list = readingLayers(a, { p: 2, start: 2, end: 3 })
  assert.deepEqual(
    list.map((x) => x.label),
    ['单词 · 不思議な', '语法 · 不思議なことに', '原句', '整段'],
  )
  assert.equal(list[0].result.raw[0].quote, '議')
  assert.equal(list[1].result.expanded[0].quote, '不思議なことに')
  assert.equal(list[2].result.raw[0].quote, a.snapshot.paragraphs[2].split('。')[0] + '。')
  assert.equal(list[3].result.raw[0].quote, a.snapshot.paragraphs[2])
})
test('discontinuous grammar markers can be opened from either half', () => {
  const a = book('rain')
  for (const marker of ['ば', 'ほど']) {
    const start = a.snapshot.paragraphs[2].indexOf(marker)
    const results = readingLayers(a, { p: 2, start, end: start + marker.length })
    const grammar = results.find((x) => x.result.target?.usageId === 'G1')
    assert.deepEqual(
      grammar.result.markers.map((m) => m.quote),
      ['ば', 'ほど'],
    )
  }
})

test('stale DOM offsets clamp to a stable UTF-16 anchor', () => {
  const a = book('rain')
  const text = a.snapshot.paragraphs[0]
  const r = readingSelection(a, 0, -50, text.length + 50)
  assert.equal(r.raw[0].start, 0)
  assert.equal(r.raw[0].end, text.length)
  assert.equal(r.raw[0].quote, text)
  assert.throws(() => readingSelection(a, 999, 0, 1))
})

test('reading layers expose each scope once when indexes overlap', () => {
  const a = book('rain')
  const layers = readingLayers(a, { p: 2, start: 2, end: 3 })
  const keys = layers.map(({ label, result }) => {
    const span = result.raw?.[0] ?? result.expanded?.[0]
    return [label, result.target?.usageId ?? '', span?.p, span?.start, span?.end].join('|')
  })
  assert.equal(keys.length, new Set(keys).size)
})
