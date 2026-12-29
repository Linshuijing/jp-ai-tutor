// Read-only local replay. Report structure and candidate coverage, never sense accuracy.
import assert from 'node:assert/strict'
import { core, indexCards } from '../src/edition/catalog.mjs'
import { registerArchive, archive, passages } from '../src/edition/jlpt.mjs'
import { readingTerms, sourceOf, concordance } from '../src/edition/reading-terms.mjs'

async function load(path) {
  const r = await fetch('http://127.0.0.1:4195/api/' + path, {
    headers: { 'X-Chidoku': 'library' },
    redirect: 'error',
  })
  if (!r.ok) throw Error('请先在 4195 启动带有本机词典的开发服务。')
  return r.json()
}
const [cards, payload] = await Promise.all([load('local-lexicon'), load('edition-jlpt')])
const index = core.concat(indexCards(cards))
registerArchive(payload)
const stats = {}
for (const { snapshot, layout, labels } of archive.values()) {
  for (const [p, text] of snapshot.paragraphs.entries()) {
    const section = labels ? (p % 5 === 0 ? '题干' : '选项') : layout[p].columns ? '表格' : '正文'
    const counts = (stats[section] ??= { rows: 0, withCandidates: 0, words: 0, grammar: 0, paired: 0 })
    counts.rows++
    const { words, expressions } = readingTerms(index, text, 0, text.length)
    counts.words += words.length
    counts.grammar += expressions.length
    if (words.length || expressions.length) counts.withCandidates++
    for (const hit of [...words, ...expressions]) {
      assert(hit.cards.length > 0)
      assert.equal(text.slice(hit.start, hit.end), hit.quote)
      assert(!hit.quote.includes('\t'))
      assert.equal(hit.cards.length, new Set(hit.cards.map((x) => x.id)).size)
      for (const card of hit.cards) assert(hit.labels.has(card))
      sourceOf(snapshot, p, hit)
      if (hit.markers) {
        counts.paired++
        for (const marker of hit.markers) {
          assert(marker.start >= hit.start && marker.end <= hit.end)
          assert.equal(text.slice(marker.start, marker.end), marker.quote)
        }
      }
    }
  }
}
assert.equal(passages.length, payload.audit.reading.totalArticles)
assert.equal(stats.题干.rows, payload.audit.reading.totalQuestions)
assert.equal(stats.选项.rows, stats.题干.rows * 4)
const cases = ['使う', '考える', '湧き出る', '申し込む', 'なければならない']
let examples = 0
for (const head of cases) {
  const card = cards.find((c) => c.title === head)
  assert(card)
  const hits = concordance(card, archive)
  assert(hits.length)
  for (const { anchor } of hits) {
    const s = anchor.raw[0]
    const text = archive.get(anchor.articleId).snapshot.paragraphs[s.p]
    assert.equal(text.slice(s.start, s.end), s.quote)
    const terms = readingTerms(index, text, s.start, s.end)
    assert(
      [...terms.words, ...terms.expressions].some(
        (h) => h.start === s.start && h.end === s.end && h.cards.some((c) => c.id === card.id),
      ),
    )
  }
  examples += hits.length
}
console.log(JSON.stringify({ passages: passages.length, sections: stats, exampleAnchors: examples }, null, 2))
console.log('仅检查候选与坐标可回放性，未核验日语语义。')
