import assert from 'node:assert/strict'
import { loadTokenizer, tokenizeLine, lineFor } from './local-morphology.mjs'
import { archive, registerArchive } from '../src/edition/jlpt.mjs'
import { checkTokens, structureOf, sentenceRanges } from '../src/edition/sentence-structure.mjs'
import { contextCue, rankedGroups } from '../src/edition/context-cues.mjs'
import { core, indexCards, heading } from '../src/edition/catalog.mjs'
import { neighborhood } from '../src/edition/neighbors.mjs'
import { compareExamples, corpusLinks } from '../src/edition/graph-examples.mjs'
import { validateAnchor } from '../prototypes/r2/contracts/validate.mjs'
import { readingTerms } from '../src/edition/reading-terms.mjs'
const load = async (path) => {
  const res = await fetch('http://127.0.0.1:4195/api/' + path, {
    headers: { 'X-Chidoku': 'library' },
    redirect: 'error',
  })
  if (!res.ok) throw Error('请在 4195 启动本机 V1.3 和词典。')
  return res.json()
}
const [k, payload, cards] = await Promise.all([loadTokenizer(), load('edition-jlpt'), load('local-lexicon')])
registerArchive(payload)
const units = new Map(payload.units.map((u) => [u.id, u]))
const index = core.concat(indexCards(cards))
const stats = new Map()
for (const page of archive.values()) {
  const { articleId, articleVersion, paragraphs } = page.snapshot
  const unit = units.get(page.parentId ?? articleId)
  for (const [p, text] of paragraphs.entries()) {
    const section = page.labels ? (p % 5 === 0 ? '题干' : '选项') : page.layout[p].columns ? '表格' : '正文'
    if (!stats.has(section))
      stats.set(section, {
        rows: 0,
        tokens: 0,
        sentences: 0,
        predicates: 0,
        modifiers: 0,
        cues: 0,
        ranked: 0,
      })
    const count = stats.get(section)
    assert.equal(lineFor(unit, articleId, articleVersion, p), text)
    const tokens = tokenizeLine(k, text)
    assert.ok(checkTokens({ articleId, articleVersion, p, tokens }, page.snapshot, p), articleId + ' ' + p)
    count.rows++
    count.tokens += tokens.length
    const check = (span) => {
      assert.ok(!span.quote.includes('\t'))
      assert.equal(text.slice(span.start, span.end), span.quote)
      assert.ok(span.start >= 0 && span.end <= text.length && span.start < span.end)
    }
    const sentences = structureOf(text, { start: 0, end: text.length }, tokens)
    assert.equal(sentences.length, sentenceRanges(text).length)
    assert.equal(sentences.map((s) => s.quote).join(''), text.replaceAll('\t', ''))
    for (const sentence of sentences) {
      check(sentence)
      count.sentences++
      assert.ok(
        sentence.parts.map((s) => s.quote).join('') === sentence.quote,
        articleId + ' ' + p + ' ' + sentence.start,
      )
      if (sentence.main) {
        check(sentence.main)
        count.predicates++
      }
      for (const part of sentence.parts) {
        check(part)
        if (part.marker) check(part.marker)
      }
      for (const r of sentence.relations) {
        check(r.from)
        check(r.to)
        assert.equal(r.from.end, r.to.start)
        count.modifiers++
      }
    }
    const { words, expressions } = readingTerms(index, text, 0, text.length, tokens)
    for (const hit of [...words, ...expressions]) {
      const cue = contextCue(text, hit, tokens)
      if (!cue) continue
      check(cue.evidence)
      count.cues++
      const groups = rankedGroups(hit, cue)
      assert.deepEqual(new Set(groups.flat()), new Set(hit.cards))
      if (groups.length > 1) count.ranked++
      assert(!('target' in cue))
    }
  }
}
assert.equal(units.size, 720)
assert.equal(stats.get('题干').rows, 1435)
assert.equal(stats.get('选项').rows, 5740)
console.table(Object.fromEntries(stats))
console.log('计数只证明坐标、候选和结构可复现，未人工复核语言判断。')

const network = neighborhood(index),
  ids = new Set(index.map((x) => x.card.id))
const types = {}
let linked = 0,
  links = 0,
  anchors = 0
for (const { card } of index) {
  const related = network(card)
  if (related.length) linked++
  assert.equal(new Set(related.map((r) => heading(r.card))).size, related.length)
  for (const edge of related) {
    assert(ids.has(edge.card.id))
    assert.notEqual(heading(card), heading(edge.card))
    assert(!('target' in edge))
    types[edge.type] = (types[edge.type] ?? 0) + 1
    links++
  }
}
for (const title of ['湧き出る', '高い', '行く', '大切', '考える', 'ている', 'そうだ（传闻）', '増える']) {
  const card = cards.find((c) => c.title === title)
  assert(card)
  const co = await corpusLinks(card, index, archive)
  assert(co.length)
  for (const edge of [...network(card).slice(0, 3), ...co]) {
    for (const h of compareExamples(card, edge, archive).flat()) {
      validateAnchor(h.anchor, archive.get(h.anchor.articleId).snapshot)
      assert(!('answer' in h))
      anchors++
    }
  }
}
console.log({ indexed: index.length, linked, links, types, anchors })
