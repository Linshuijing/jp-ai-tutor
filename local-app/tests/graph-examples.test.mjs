import test from 'node:test'
import assert from 'node:assert/strict'
import { indexCards, heading } from '../src/edition/catalog.mjs'
import { neighborhood } from '../src/edition/neighbors.mjs'
import { corpusLinks, relationGroup, compareExamples, cardProvenance, edgeEvidence } from '../src/edition/graph-examples.mjs'
import { registerArchive, archive } from '../src/edition/jlpt.mjs'
import { validateAnchor } from '../prototypes/r2/contracts/validate.mjs'
import { filterExamples } from '../src/edition/reading-terms.mjs'

const card = (title, pos = 'n', kind = '词汇') => ({ title, id: 'db:' + title, pos: [pos], kind })
const text = '値段が高い。山が高い。安い料金で入る。低い山。'
const high = card('高い', 'adj-i'),
  low = card('低い', 'adj-i'),
  cheap = card('安い', 'adj-i')
const read = card('読む', 'v5m'),
  book = card('図書'),
  idea = card('提案')
const go = card('行く', 'v5k-s'),
  doIt = card('行う', 'v5u')
const grammar = (t) => card(t, '', '语法')
const naru = grammar('〜ようになる'),
  suru = grammar('～ようにする')
const rewrite = card('書き直す', 'v5s'),
  write = card('書く', 'v5k'),
  fix = card('直す', 'v5s')
const index = indexCards([
  high,
  low,
  cheap,
  read,
  book,
  idea,
  go,
  doIt,
  naru,
  suru,
  rewrite,
  write,
  fix,
  card('～方'),
])
const graph = neighborhood(index)
const unit = {
  id: 'jlpt-n2-2022-12-reading-01',
  exam: 'N2-2022-12',
  version: '1'.repeat(64),
  title: '開館',
  kind: '短篇',
  paragraphs: [
    text,
    '図書を読む。図書を読み、図書を読む。提案がある。',
    '図書を読む\t提案',
    '駅へ行った。調査を行った。道を行った。',
  ],
  questions: [{ number: 1, stem: '図書を読む。', options: ['図書', '提案', '読み方', '読む'], answer: 4 }],
}
registerArchive({ units: [unit] })

test('语义、辨析、构词均可双向浏览，信息不依赖链接的进入方向', () => {
  for (const [a, b, group] of [
    [naru, suru, '辨析'],
    [rewrite, write, '构词'],
    [go, doIt, '辨析'],
    [high, low, '辨析'],
    [high, cheap, '辨析'],
  ]) {
    for (const [src, tgt] of [
      [a, b],
      [b, a],
    ]) {
      const edges = graph(src)
      assert.equal(new Set(edges.map((e) => heading(e.card))).size, edges.length)
      const edge = edges.find((e) => e.card.id === tgt.id)
      assert.equal(relationGroup(edge.type), group)
      if (group === '辨析') assert.ok(edge.note?.length)
      assert.equal(edge.target, undefined)
    }
  }
  assert.equal(
    graph(high)
      .find((x) => x.card === low)
      .note.includes('高度'),
    true,
  )
  assert.equal(
    graph(high)
      .find((x) => x.card === cheap)
      .note.includes('价格'),
    true,
  )
})
test('同形的「高い」按比较维度筛选真题，不拿山的高度与价格对照', () => {
  const examples = (other) =>
    compareExamples(
      high,
      graph(high).find((x) => x.card === other),
      archive,
      'N2',
    )
  assert.deepEqual(
    examples(cheap)[0].map((h) => h.anchor.raw[0].start),
    [text.indexOf('高い')],
  )
  assert.deepEqual(
    examples(low)[0].map((h) => h.anchor.raw[0].start),
    [text.lastIndexOf('高い')],
  )
  assert.equal(examples(cheap)[1].length, 1)
  assert.deepEqual(compareExamples(high, graph(high)[0], archive, 'N1'), [[], []])
})
test('共享动词词形只在有明确的方向和对象时进入对照', () => {
  const [left, right] = compareExamples(
    go,
    graph(go).find((x) => x.card === doIt),
    archive,
  )
  assert.equal(left.length, 1)
  assert.equal(right.length, 1)
  assert.equal(left[0].anchor.raw[0].start, 2)
  assert.equal(right[0].anchor.raw[0].start, unit.paragraphs[3].indexOf('調査を') + '調査を'.length)
})
test('同句词按句计数、不跨单元格和题目，不与词条自身重叠', async () => {
  const result = await corpusLinks(read, index, archive)
  assert.equal(result.length, 1)
  const [edge] = result
  assert.equal(edge.card.id, book.id)
  assert.equal(edge.units.size, 1)
  assert.equal(edge.pairs.length, 4)
  for (const [l, r] of edge.pairs) {
    const a = l.anchor,
      b = r.anchor
    for (const anchor of [a, b]) validateAnchor(anchor, archive.get(anchor.articleId).snapshot)
    assert.equal(a.articleId, b.articleId)
    assert.equal(a.raw[0].p, b.raw[0].p)
    assert.equal(b.raw[0].quote, '図書')
    assert.ok(b.raw[0].end <= a.raw[0].start)
    assert.ok(!('answer' in l))
  }
  assert.deepEqual(
    compareExamples(read, edge, archive, 'N2')[0],
    edge.pairs.map((pair) => pair[0]),
  )
  assert.deepEqual(await corpusLinks(read, index, archive, AbortSignal.abort()), [])
})
test('可筛选明确线索，也可只看没有证据的用例，不重写其他义项', () => {
  const rows = [{ clue: 'kakeru.wear', level: 'N2' }, { level: 'N2' }, { clue: 'kakeru.spend', level: 'N1' }]
  assert.deepEqual(filterExamples(rows, { clue: 'unknown' }).rows, [rows[1]])
  assert.deepEqual(filterExamples(rows, { clue: 'kakeru.spend', level: 'N2' }).rows, [])
  assert.equal(filterExamples(rows).rows.length, 3)
})

test('graph edges expose provenance without presenting imported records as citations', () => {
  assert.deepEqual(cardProvenance({ id: 'db:1' }), { key: 'dictionary', label: 'dictionary', rank: 1 })
  assert.equal(cardProvenance({ id: 'sample:1' }).key, 'imported')
  assert.equal(edgeEvidence({ card: { id: 'sample:1' } }).stable, true)
  assert.deepEqual(edgeEvidence({ card: { id: 'text:1' } }).key, 'passage')
  assert.equal(edgeEvidence({ card: { id: 'db:1' }, pairs: [{}, {}] }).key, 'corpus')
})
