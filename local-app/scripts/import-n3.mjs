// Local, deterministic importer. Read the four independent exports, never execute
// user-supplied code, and never copy original scans, PDF paths or answer lists.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { n3Kind, n3Sessions, n3Status } from '../shared/n3.mjs'

const root = resolve(process.argv.slice(2).find(arg => !arg.startsWith('--')) || process.env.CHIDOKU_N3 || 'D:/ownagent/outputs/jlpt-n3-reading')
const sha = data => createHash('sha256').update(data).digest('hex')
const file = f => readFileSync(resolve(root, f))
const inputs = {}
function read(name) {
  const bytes = file('04-dataset/n3-reading' + name + '.json')
  inputs[name || 'full'] = sha(bytes)
  const rows = JSON.parse(bytes).articles
  const map = new Map(rows.map(t => [t.id, t]))
  assert.equal(map.size, rows.length)
  return map
}
const raw = read(''), reviewed = read('-verified'), practice = read('-web-practice'), uncertain = read('-review')
assert.deepEqual([raw.size, reviewed.size, uncertain.size, practice.size], [248, 200, 48, 240])
const source = {}, articles = []
let links = 0, paragraphs = 0, questions = 0, restored = 0, supplemented = 0
const mdTable = p => p.split('\n').map(r => '| ' + r.split('\t').join(' | ') + ' |').join('\n')
const sourceQuestion = q => ['**' + q.number + '**　' + q.stem, '', ...q.options.map((o,j) => (j+1) + '. ' + o)].join('\n')

// Preserve each contiguous range, including leading/trailing tabs and spaces.
// Split text and grids sharing a paragraph and retain a map into the immutable source.
function layout(t) {
  const paragraphs = [], origins = [], tables = [], annotations = [], underlines = []
  for (const [p, text] of t.paragraphs.entries()) {
    let start = 0, block
    for (const line of text.split('\n')) {
      assert.equal(text.slice(start, start + line.length), line)
      if (line.length) {
        assert(line.trim())
        const columns = line.split('\t').length
        if (columns > 1 && block?.columns === columns) {
          paragraphs[block.p] += '\n' + line
          block.rows++
        } else {
          const i = paragraphs.length
          paragraphs.push(line)
          origins.push([p, start])
          block = columns > 1 ? { p: i, columns, rows: 1 } : null
          if (block) tables.push(block)
          if (/^(?:（注|\(注|※)/u.test(line) || t.annotations.some(o => o.text === line)) annotations.push(i)
        }
      } else block = null
      start += line.length + 1
    }
  }
  for (const [i,[p,start]] of origins.entries())
    assert.equal(t.paragraphs[p].slice(start,start + paragraphs[i].length), paragraphs[i])
  for (const u of t.underlines) {
    const p = origins.findIndex(([i, s], j) => i === u.p && s <= u.start && s + paragraphs[j].length >= u.end)
    assert(p >= 0, t.id + ' underline')
    const start = u.start - origins[p][1], end = u.end - origins[p][1]
    assert.equal(paragraphs[p].slice(start,end), u.text)
    underlines.push({ p, start, end })
  }
  for (const [i, note] of t.annotations.entries()) {
    if (t.paragraphs.some(p => p.includes(note.text))) continue
    if (/^(読解 問題|原文中に「2016年12月)/u.test(note.text)) continue // editorial OCR notes
    assert(/^(?:2011-07|2015-12|2025-07)$/.test(t.exam) && !note.text.includes('\n'))
    annotations.push(paragraphs.length)
    paragraphs.push(note.text)
    origins.push(['note', i])
    restored++
  }
  return { paragraphs, origins, tables, annotations, underlines }
}

for (const exam of n3Sessions) {
  const md = file('阅读整理稿/' + exam + '.md').toString('utf8').replaceAll('\r\n','\n')
  const sections = md.split(/^## /gm)
  assert.equal(sections.length, 9)
  source[exam] = sha(md)
  for (const [,asset] of md.matchAll(/\]\(\.\.\/(05-assets\/原卷\/[^)]+\.jpg)\)/gu)) {
    const path = resolve(root,asset)
    assert(path.startsWith(root + sep) && existsSync(path))
    links++
  }
  const status = n3Status(exam)
  for (let i = 1; i <= 8; i++) {
    const paperId = 'jlpt-n3-' + exam + '-reading'
    const id = paperId + '-0' + i
    const t = raw.get(id), w = practice.get(id), body = sections[i]
    assert.deepEqual([t.paperId,t.exam,t.passageIndex,t.year,t.section], [paperId,exam,i,+exam.slice(0,4),'reading'])
    assert.deepEqual(t, (status === 'machine-reviewed' ? reviewed : uncertain).get(id))
    if (status === 'ungraded') assert(!w)
    else {
      assert.equal(w.verificationStatus, status)
      assert.deepEqual(t.paragraphs, w.paragraphs)
      assert.equal(t.readingQuestions.length, w.readingQuestions.length)
    }
    assert.equal(t.readingQuestions.length,[1,1,1,1,3,3,4,2][i-1])
    for (const p of t.paragraphs) {
      assert(body.includes(p) || body.includes(mdTable(p)),id)
      paragraphs++
    }
    const readingQuestions = t.readingQuestions.map((q,j) => {
      assert(body.includes(sourceQuestion(q)), id + '/' + j)
      questions++
      const { number, stem, options } = q
      const r = w?.readingQuestions[j]
      if (r) {
        assert.equal(r.number,number)
        assert(r.autoGrade && [1,2,3,4].includes(r.answer))
        if (status === 'machine-reviewed') assert.equal(r.answer,q.answer)
        if (exam === '2012-07' && number === 38) {
          assert.deepEqual(options, ['①','②','③','④'])
          assert.deepEqual(r.options, ['1つ','2つ','3つ','4つ'])
          assert.equal(stem.replace('いくつか。','いくつあるか。'),r.stem)
        } else {
          assert.equal(stem,r.stem)
          assert.deepEqual(options,r.options)
        }
        if (r.answer !== q.answer) {
          assert.equal(status, 'web-supplemented-practice')
          assert.equal(q.answer, null, '已有答案出现分歧，须单独核对后再导入')
          supplemented++
        }
      }
      // Four OCR option numbers are already rendered by the reader. Record their
      // exact prefixes separately. U+2028 preserves visual breaks and UTF-16 length.
      const prefixes = options.map((o,k) => o.match(/^[1-4１-４][ 　]+/u)?.[0] ?? '')
      const numbered = prefixes.every((s,k) => +s.normalize('NFKC') === k+1)
      const clean = options.map((o,k) => {
        assert(!o.includes('\u2028'))
        return o.slice(numbered ? prefixes[k].length : 0).replaceAll('\n','\u2028')
      })
      return { number, stem, options: clean, answer: r?.answer ?? null, ...(numbered ? { prefixes } : {}) }
    })
    const title = /^(?:読解 \d+|\[不明\])$/u.test(t.title) ? n3Kind(i) + ' ' + i : t.title
    articles.push({ id, paperId, exam, year: t.year, section: 'reading', passageIndex:i,
      readingKind:n3Kind(i), title:'N3 ' + exam + ' · ' + title, ...layout(t), readingQuestions,
      verificationStatus:status,
      sources:[{ locator:'阅读整理稿/' + exam + '.md#' + i, license:'user-provided' }] })
  }
}
assert.deepEqual([links,paragraphs,questions,restored,supplemented], [538,994,496,11,21])
const result = { version:1, count:articles.length, inputs, source, articles }
const bytes = JSON.stringify(result,null,2) + '\n'
const target = new URL('../data/n3-reading.json',import.meta.url)
if (process.argv.includes('--check')) assert.equal(readFileSync(target,'utf8').replaceAll('\r\n','\n'),bytes)
else writeFileSync(target,bytes)
console.log({ sha256:sha(bytes), articles:articles.length, links, paragraphs, questions, restored, supplemented })
