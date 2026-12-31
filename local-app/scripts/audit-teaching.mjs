import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { loadEnv } from 'vite'
import { readCards } from './local-lexicon.mjs'
import { overlay } from './approved-senses.mjs'
import { archive, registerArchive } from '../src/edition/jlpt.mjs'
import { indexCards, core, heading } from '../src/edition/catalog.mjs'
import { checkTokens } from '../src/edition/sentence-structure.mjs'
import { readingTerms, alignWord } from '../src/edition/reading-terms.mjs'
import { segmentLine, teachingAt, teachingNote, teachingVersion } from '../src/edition/teaching-units.mjs'
import { wholeForms } from '../src/edition/compounds.mjs'
import { reviewedPositions } from '../src/edition/reviewed-positions.mjs'
import { teachingHits, teachingKey } from '../src/edition/teaching-index.mjs'
import { validateFields, fieldsOf } from '../src/edition/notebook.mjs'

const out = '.private/teaching-v' + teachingVersion
const manifest = JSON.parse(readFileSync('.qw-pages/full-release-manifest.json'))
const { archive: corpus, lines, teaching } = manifest.resources
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const baseline = '946cf4fd051d1190f851a22594b499d7b049c56f'
// Pinned before implementing the new layer. No generated file can silently
// replace the old archive, paper ordering, token readings or offsets.
const { positions, ...payload } = readPack(corpus)
assert.deepEqual(positions, [...reviewedPositions], '构建中的精读批注与当前版本不一致')
const fingerprint = digest(JSON.stringify({ archive: digest(JSON.stringify(payload)), lines }))
assert.equal(fingerprint, 'c9090c76e4ab8892017ca190fedd64b5de4774585768278ef7f36d4808ced9ba',
  '底层语料或分词变化，须先核对旧基线与版本')
function readPack(hash) {
  const bytes = gunzipSync(readFileSync('.qw-pages/chidoku-full/server/reading-pack/' + hash + '.json.gz'))
  assert.equal(digest(bytes), hash)
  return JSON.parse(bytes)
}
// Compare the original N1/N2 units and all token pack identities against the previous release separately.
const prior = {
  units: payload.units.filter(u => !u.exam.startsWith('N3-')),
  lines: Object.fromEntries(Object.entries(lines).filter(([k]) => !k.startsWith('N3-'))),
}
assert.equal(digest(JSON.stringify(prior)), '77e13a5cb6a53eeeb61ebd5f0640ce760e7f33e971a6afb0f870b5cdd1ec8d08')
registerArchive(payload)
const index = readPack(teaching)
const local = loadEnv('development', process.cwd(), 'CHIDOKU_DICTIONARY').CHIDOKU_DICTIONARY
const cards = local && existsSync(local) ? readCards(local).map(overlay) : []
const dictionary = core.concat(indexCards(cards))
const empty = () => ({
  rows: 0, oldTokens: 0, newUnits: 0, joined: 0, classified: 0, compounds: 0, inflected: 0, suru: 0,
  phrases: 0, grammar: 0, paired: 0, taps: 0, firstChoice: 0, oldExact: 0, newExact: 0, indexed: 0,
})
const totals = empty(), sections = {}, exams = {}, levels = {}
const counts = {}, coverage = {}, pending = [], review = new Map(), records = [], seen = new Set()
const legacyRows = []
const paperNotes = []
const add = (obj, key) => { obj[key] = (obj[key] || 0) + 1 }
const target = (hit) => [hit.start, hit.end, hit.title, hit.markers?.map((s) => [s.start, s.end])]
const match = (word, hits) => hits.some((h) => h.start === word.start && h.end === word.end &&
  h.cards.some((c) => heading(c) === word.lemma || (word.suru && heading(c) === word.lemma.slice(0, -2))))
function row(page, p, tokens) {
  const { snapshot, exam, labels, layout } = page
  const { articleId, articleVersion, paragraphs } = snapshot
  const text = paragraphs[p]
  const section = labels ? (p % 5 === 0 ? '题干' : '选项') : layout[p].columns ? '表格' : '正文'
  const loc = { exam, articleId, articleVersion, section, p, location: labels?.[p] ?? layout[p].label }
  const stats = empty()
  function flag(hit, reason) {
    const key = [reason, hit.title, hit.quote].join('\t')
    if (!review.has(key)) review.set(key, { reason, title: hit.title, quote: hit.quote, count: 0,
      articleId, p, start: hit.start, end: hit.end })
    review.get(key).count++
    pending.push(JSON.stringify({ ...loc, reason, title: hit.title, quote: hit.quote, range: target(hit) }))
    add(counts, reason)
  }
  assert(checkTokens({ articleId, articleVersion, p, tokens }, snapshot, p), articleId + '/' + p)
  const lesson = segmentLine(text, tokens, articleVersion, p)
  const { units, patterns } = lesson
  stats.rows++
  stats.oldTokens = tokens.length
  stats.newUnits = units.length
  assert.equal(units.map((x) => x.quote).join(''), text)
  let offset = 0
  for (const u of units) {
    assert.equal(offset, u.start)
    assert.equal(u.tokens.map((t) => t.quote).join(''), u.quote)
    assert.equal(text.slice(u.start, u.end), u.quote)
    offset = u.end
    if (u.tokens.length > 1) {
      stats.joined++
      assert.doesNotMatch(u.quote, /[。、！？\s「」『』（）]/u)
    }
    if (u.compound) {
      stats.compounds++
      if (u.pendingCompound) flag(u, '构词候选待核')
      assert.equal(u.compound[2] + u.compound[1], u.lemma)
    } else if (u.pos === '動詞' && /\p{Script=Han}[ぁ-ん]+\p{Script=Han}/u.test(u.lemma) &&
      !(u.compoundReviewed && (u.suru || wholeForms.has(u.lemma))) &&
      !patterns.some((v) => v.category === '词组' && v.start === u.start && v.end === u.end))
      flag(u, '构词待核')
    if (u.suru) stats.suru++
    if (u.tokens.some((t) => t.detail === '接尾' && /^(られる|れる)$/u.test(t.base))) {
      if (!u.voice) flag(u, '语态待辨')
      else add(coverage, '语态已处理')
    }
    if (u.paper) {
      paperNotes.push(JSON.stringify({ ...loc, start: u.start, end: u.end, quote: u.quote, ...u.paper }))
      add(coverage, '原卷对照·' + u.paper.outcome)
    } else if (u.voice === 'E') flag(u, '原文存疑')
    if (u.ambiguous) flag(u, '行く与行う')
    if (!u.teaching) continue
    stats.classified++
    if (u.steps.length > 1) stats.inflected++
    // Test each original morpheme as a tap, even if grammar wins by design.
    for (const t of u.tokens) {
      const start = t.start, end = start + String.fromCodePoint(text.codePointAt(start)).length
      const raw = { p, start, end, quote: text.slice(start, end) }
      const choice = teachingAt(lesson, raw)
      assert.equal(choice.unit, u)
      assert.equal(teachingAt(lesson, raw, 'word').main, u)
      const note = teachingNote(snapshot, p, u, raw)
      validateFields(fieldsOf(note))
      assert.deepEqual(note.sources[0].raw, [raw])
      assert.equal(note.sources[0].expanded[0].quote, u.quote)
      stats.taps++
      if (choice.main === u) stats.firstChoice++
    }
    // Identical selection for both runs. Compare one whole surface AND its
    // lemma, not mere substring presence. These are lookup counts, not gold.
    const old = readingTerms(dictionary, text, u.start, u.end, tokens).words
    const next = alignWord(dictionary, old, u)
    const before = match(u, old)
    const after = match(u, next)
    if (before) stats.oldExact++
    if (after) stats.newExact++
    else if (u.isolated) add(coverage, '隔离片段')
    else if (u.meaning) add(coverage, '精读提示')
    else if (cards.length) flag(u, '词典未对齐')
    assert(!before || after || u.isolated)
  }
  assert.equal(offset, text.length)
  for (const h of patterns) {
    assert.doesNotMatch(h.quote, /[。！？!?「」『』（）()\t\r\n]/u)
    assert.equal(text.slice(h.start, h.end), h.quote)
    if (h.category === '词组') stats.phrases++
    else stats.grammar++
    if (h.markers) {
      stats.paired++
      assert(h.markers.length >= 2)
      if (h.title !== '～ば～ほど' && !h.rangeReviewed) flag(h, '呼应范围待核')
    }
    for (const s of h.markers ?? [h]) {
      const raw = { p, ...s }
      const choice = teachingAt(lesson, raw, h.title)
      assert.equal(choice.main, h)
      const note = teachingNote(snapshot, p, h, raw)
      validateFields(fieldsOf(note))
      assert.equal(note.sources[0].expanded.length, h.markers?.length ?? 1)
      assert.deepEqual(note.sources[0].raw, [{ p, start: s.start, end: s.end, quote: s.quote }])
    }
  }
  for (const h of [...units, ...patterns]) {
    const key = teachingKey(h)
    if (!key) continue
    const ref = JSON.stringify([articleId, p, key, ...target(h)])
    assert(!seen.has(ref))
    seen.add(ref)
    stats.indexed++
  }
  for (const bucket of [totals, sections[section] ??= empty(), exams[exam] ??= empty(),
    levels[exam.slice(0, 2)] ??= empty()])
    for (const k of Object.keys(stats)) bucket[k] += stats[k]
  records.push(JSON.stringify({ ...loc, digest: digest(text), before: tokens.map((t) => t.end),
    units: units.map((u) => [u.start, u.end, u.lemma, u.pos, u.compound?.slice(0, 2)]),
    patterns: patterns.map((h) => [h.category, ...target(h)]), stats }))
  if (!exam.startsWith('N3-')) legacyRows.push(records.at(-1))
}

for (const [exam, hash] of Object.entries(lines)) {
  if (exam === 'originals') continue
  const pack = readPack(hash)
  for (const [id, page] of archive) {
    if (page.exam !== exam) continue
    const data = pack[id]
    assert.equal(data.articleVersion, page.snapshot.articleVersion)
    assert.equal(data.rows.length, page.snapshot.paragraphs.length)
    data.rows.forEach((tokens, p) => row(page, p, tokens))
  }
}
assert.equal(archive.size, 1936)
assert.equal(index.pages.length, archive.size)
assert.equal(Object.keys(exams).length, 95)
assert.deepEqual(['正文', '表格', '题干', '选项'].map((s) => sections[s].rows), [7063, 703, 1931, 7724])
assert.equal(levels.N1.oldTokens + levels.N2.oldTokens, 364576)
assert.equal(levels.N3.oldTokens, 98941)
for (const key of Object.keys(index.entries)) {
  for (const { anchor } of teachingHits(index, archive, key)) {
    const { p, start, end } = anchor.raw[0]
    const markers = anchor.expanded.length > 1 ? anchor.expanded.map((s) => [s.start, s.end]) : null
    assert(seen.delete(JSON.stringify([anchor.articleId, p, key, start, end, key.slice(3), markers])))
  }
}
assert.equal(seen.size, 0)
assert.equal(legacyRows.length, 13084)
const legacyRowsSha256 = digest(legacyRows.join('\n') + '\n')
// Row statistics include dictionary alignment. This comparison is only
// meaningful with the local 19,928-card dictionary used by the v2 audit.
if (cards.length === 19928)
  assert.equal(legacyRowsSha256, '6573015e563b6ac5a2ad5a4f5025a93d5e4ba8b5f4810f94dec82a4628173e73',
    'N1/N2 划分或命中统计与 946cf4f 的核验结果不一致')
const summary = { baseline, legacyRowsSha256, fingerprint, teachingVersion, buildId: manifest.buildId, teaching,
  dictionaryCards: cards.length, coreCards: core.length, totals, levels, sections, exams,
  indexKeys: Object.keys(index.entries).length, coverage, review: { counts, occurrences: pending.length, groups: review.size } }
mkdirSync(out, { recursive: true })
const grouped = [...review.values()].sort((a, b) => b.count - a.count)
const clean = (v) => String(v).replace(/[\r\n\t]/gu, ' ').replace(/^([=+\-@])/u, "'$1")
const table = grouped.map((g) => Object.values(g).map(clean).join('\t'))
writeFileSync(out + '/review.tsv', '\uFEFF原因\t原形或模式\t原文词形\t次数\t首例材料\t行号（零基）\t起点\t终点\n' + table.join('\n') + '\n')
writeFileSync(out + '/paper-notes.jsonl', paperNotes.map(line => line + '\n').join(''))
writeFileSync(out + '/pending.jsonl', pending.map(line => line + '\n').join(''))
writeFileSync(out + '/rows.jsonl.gz', gzipSync(records.join('\n') + '\n'))
writeFileSync(out + '/summary.json', JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify({ ...summary, exams: Object.keys(exams).length, levels: undefined, sections: undefined }, null, 2))
