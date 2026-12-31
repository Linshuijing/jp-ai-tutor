// Reconcile the frozen v1 audit independently of v2's residual queue.
// All inputs and outputs containing original text stay on the local machine.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { loadEnv } from 'vite'
import { readCards } from './local-lexicon.mjs'
import { overlay } from './approved-senses.mjs'
import { indexCards, core, heading } from '../src/edition/catalog.mjs'
import { alignWord, readingTerms } from '../src/edition/reading-terms.mjs'
import { segmentLine, teachingVersion } from '../src/edition/teaching-units.mjs'
import { voices } from '../src/edition/teaching-context.mjs'
import { wholeForms } from '../src/edition/compounds.mjs'
import { archive, registerArchive } from '../src/edition/jlpt.mjs'
import { reviewedPositions } from '../src/edition/reviewed-positions.mjs'

const { values } = parseArgs({ options: { source: { type: 'string' }, n3: { type: 'boolean' } } })
const source = resolve(values.source || '.')
const dir = '.private/teaching-v' + teachingVersion
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const json = file => JSON.parse(readFileSync(file))
const prefix = values.n3 ? '/n3-review-' : '/review-'
const audit = json(dir + '/summary.json')
const { buildId, resources } = json('.qw-pages/full-release-manifest.json')
assert.equal(audit.buildId, buildId, '请先对当前全量包运行 audit:teaching')
assert.equal(audit.teaching, resources.teaching)
assert.equal(audit.teachingVersion, teachingVersion)
assert.equal(audit.fingerprint, 'c9090c76e4ab8892017ca190fedd64b5de4774585768278ef7f36d4808ced9ba')
assert.equal(audit.dictionaryCards, 19928)
const cards = readCards(loadEnv('development', source, 'CHIDOKU_DICTIONARY').CHIDOKU_DICTIONARY).map(overlay)
assert.equal(cards.length, audit.dictionaryCards)
const dictionary = core.concat(indexCards(cards))
function pack(hash) {
  const bytes = gunzipSync(readFileSync('.qw-pages/chidoku-full/server/reading-pack/' + hash + '.json.gz'))
  assert.equal(digest(bytes), hash)
  return JSON.parse(bytes)
}
const { positions, ...payload } = pack(resources.archive)
assert.deepEqual(positions, [...reviewedPositions])
assert.equal(digest(JSON.stringify({ archive: digest(JSON.stringify(payload)), lines: resources.lines })), audit.fingerprint)

// Rebuild the frozen 9f562e4 queue from version-locked ranges, without a
// second copy of the question texts. The hash also pins the original order.
function originalN3() {
  registerArchive(payload)
  const rows = json('scripts/n3-review-ranges.json').map(([articleId,p,reason,...range]) => {
    const { exam, snapshot, layout, labels } = archive.get(articleId)
    assert(exam.startsWith('N3-'))
    const section = labels ? (p % 5 === 0 ? '题干' : '选项') : layout[p].columns ? '表格' : '正文'
    const quote = snapshot.paragraphs[p].slice(range[0],range[1])
    return { exam, articleId, articleVersion:snapshot.articleVersion, section, p,
      location:labels?.[p] ?? layout[p].label, reason, title:range[2], quote, range }
  })
  return Buffer.from(rows.map(row=>JSON.stringify(row)+'\n').join(''))
}
const input = values.n3 ? originalN3() : readFileSync(resolve(source, '.private/teaching-v1/pending.jsonl'))
const inputSha256 = digest(input)
assert.equal(inputSha256, values.n3 ? '4827f8465b66a712cbd41b4ca93e7aa1ce656287f0c28d58a459b867dde59bdb'
  : '36622b09f56e2751f40c0db615b7742ac449b85d61599b59255e6946761cf6ec',
  '请使用冻结待核清单，不可用新清单充当分母')
const rows = input.toString('utf8').trimEnd().split('\n').map(JSON.parse)

function resolveFlag(x, text, tokens, { units, patterns }) {
  const [start, end, title, markers] = x.range
  assert.equal(title, x.title)
  assert.equal(text.slice(start, end), x.quote)
  let hit = units.find(u => u.start <= start && u.end > start)
  function result(action, basis) {
    assert(action && basis)
    assert.equal(text.slice(hit.start, hit.end), hit.quote)
    return { action, basis, after: hit.title, surface: hit.quote,
      newRange: [hit.start, hit.end, hit.title, hit.markers?.map(m => [m.start, m.end]) ?? null],
      paper: hit.paper }
  }
  switch (x.reason) {
    case '呼应范围待核': {
      hit = patterns.find(h => h.start === start && h.title === title)
      assert(hit?.rangeReviewed && hit.markers?.length >= 2)
      const next = hit.markers.map(h => [h.start, h.end])
      const same = hit.end === end && JSON.stringify(markers) === JSON.stringify(next)
      return result(same ? '保留呼应范围' : '校正呼应范围', hit.markers.map(m => m.quote).join(' … '))
    }
    case '行く与行う':
      assert(hit.movement && !hit.ambiguous && hit.lemma === (hit.movement === 'G' ? '行く' : '行う'))
      return result((hit.lemma === title ? '确认' : '改为') + hit.lemma, hit.kana + ' · ' + hit.meaning)
    case '语态待辨':
      assert(voices[hit.voice])
      if (hit.voice === 'E') {
        assert(hit.paper && hit.isolated)
        return result(hit.paper.outcome, hit.meaning)
      }
      assert(hit.roles.some(r => r.includes(voices[hit.voice])))
      return result(voices[hit.voice].split(' · ')[0], voices[hit.voice])
    case '构词候选待核':
    case '构词待核':
      assert(hit.compoundReviewed && !hit.pendingCompound)
      if (hit.compound) {
        const [first, second, stem] = hit.compound
        assert.equal(stem + second, hit.lemma)
        return result('整词附构词分析', first + '（' + stem + '）＋' + second)
      }
      if (hit.suru) return result('サ变词干', hit.tokens[0].quote + ' ＋ する')
      if (wholeForms.has(hit.lemma)) return result('保留整体', wholeForms.get(hit.lemma))
      assert.equal(hit.lemma, '待ち伏せ')
      assert.equal(hit.pos, '名詞')
      return result('恢复名词', hit.meaning)
    case '词典未对齐': {
      if (hit.boundary) {
        assert.equal(title, ')する')
        hit = units.find(u => u.start === start + 1 && u.end === end && u.lemma === 'する')
        return result('剔除括号', '注释右括号不属于动词')
      }
      if (hit.isolated) return result(hit.paper?.outcome || '隔离片段', hit.meaning)
      const old = readingTerms(dictionary, text, hit.start, hit.end, tokens).words
      const aligned = alignWord(dictionary, old, hit)
      const match = aligned.find(h => h.start === hit.start && h.end === hit.end)
      const card = match?.cards.find(c => heading(c) === hit.lemma ||
        (hit.suru && heading(c) === hit.lemma.slice(0, -2)))
      if (card) return result('对齐词头', heading(card) + ' · ' + (match.labels.get(card) || '原形一致'))
      assert(hit.meaning, '缺少词条或精读提示')
      return result('精读提示', hit.meaning)
    }
    default: throw Error('未支持的复核原因 ' + x.reason)
  }
}

let lastExam, pages, lastLine, lesson, tokens, text
const groups = new Map(), flags = new Set(), locations = new Set(), results = []
const counts = {}, actions = {}
const add = (obj, key) => { obj[key] = (obj[key] || 0) + 1 }
for (const x of rows) {
  const { reason, title, quote, articleId, articleVersion, exam, p, range } = x
  const loc = [articleId, p, range[0], range[1]].join('/')
  const id = reason + ':' + loc
  assert(!flags.has(id), id)
  flags.add(id)
  locations.add(loc)
  if (exam !== lastExam) {
    pages = pack(resources.lines[exam])
    lastExam = exam
    lastLine = null
  }
  assert.equal(pages[articleId].articleVersion, articleVersion, loc)
  if (lastLine !== articleId + '/' + p) {
    lastLine = articleId + '/' + p
    tokens = pages[articleId].rows[p]
    text = tokens.map(t => t.quote).join('')
    lesson = segmentLine(text, tokens, articleVersion, p)
  }
  let decision
  try { decision = resolveFlag(x, text, tokens, lesson) }
  catch (e) { throw new Error('未核销 ' + id + ' ' + title + ' ' + quote, { cause: e }) }
  const key = JSON.stringify([reason, title, quote])
  if (!groups.has(key)) groups.set(key, { number: groups.size + 1, reason, title, quote,
    count: 0, variants: new Map(), loc })
  const group = groups.get(key)
  group.count++
  const prefix = decision.action + ' · '
  const detail = decision.basis.startsWith(prefix) ? decision.basis.slice(prefix.length) : decision.basis
  const label = [decision.action, decision.after, detail].join(' · ')
  group.variants.set(label, (group.variants.get(label) ?? 0) + 1)
  // Keep the neighboring text locally for spot checks, never in the app bundle.
  results.push(JSON.stringify({ group: group.number, ...x, ...decision,
    left: [...text.slice(0, range[0])].slice(-20).join(''),
    right: [...text.slice(range[1])].slice(0, 20).join('') }))
  add(counts, reason)
  add(actions[reason] ??= {}, decision.action)
}
assert.deepEqual([rows.length, flags.size, locations.size, groups.size], values.n3 ? [746, 746, 733, 437] : [6192, 6192, 5591, 3662])
const clean = s => String(s).replace(/[\t\r\n]/gu, ' ').replace(/^([=+\-@])/u, "'$1")
const lines = ['组号\t复核原因\t原形或模式\t原文词形\t标记数\t处理结果、词头及依据（分语境计数）\t首例材料/行/起点/终点（零基）']
for (const { number, reason, title, quote, count, variants, loc } of groups.values()) {
  const details = [...variants].map(([label, n]) => label + ' ×' + n).join(' ｜ ')
  lines.push([number, reason, title, quote, count, details, loc].map(clean).join('\t'))
}
const jsonl = results.join('\n') + '\n'
const table = '\uFEFF' + lines.join('\n') + '\n'
const summary = { scope: values.n3 ? 'N3' : 'N1/N2', inputSha256, buildId, teachingVersion, flags: flags.size, locations: locations.size,
  groups: groups.size, counts, actions, residual: audit.review, jsonlSha256: digest(jsonl), tsvSha256: digest(table) }
writeFileSync(dir + prefix + 'decisions.jsonl', jsonl)
writeFileSync(dir + prefix + 'decisions.tsv', table)
writeFileSync(dir + prefix + 'summary.json', JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify(summary, null, 2))
