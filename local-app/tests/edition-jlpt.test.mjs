import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { editionUnit, readingUnits, auditSummary } from '../shared/jlpt-corpus.mjs'
import { registerArchive, passages, selectPassages } from '../src/edition/jlpt.mjs'
import { book, library } from '../src/edition/lookup.mjs'
import { fields, markAnchor, markFor } from '../src/edition/exam-marks.mjs'
import { evaluate, paperFor, practiceStats } from '../src/edition/practice.mjs'
import { exportPractice, previewPractice } from '../src/edition/practice-backup.mjs'
import { readingSelection } from '../src/edition/reading-guide.mjs'
import { empty, transition } from '../src/edition/study.mjs'
import { listNotes, readingNote } from '../src/edition/notebook.mjs'
import { exportBackup, readBackup } from '../src/edition/backup.mjs'

const load = (file) => JSON.parse(readFileSync(new URL('../data/' + file + '.json', import.meta.url)))
const units = readingUnits(load('n2-reading').articles, load('jlpt-reading').articles)
const payload = { units: units.map(editionUnit), audit: auditSummary(load('jlpt-v13-validation')) }
registerArchive(payload)

test('64 场分篇与题页可逆，表格保留行偏移和单元格，所有原题与答案逐项核对', () => {
  assert.equal(library.length, 18)
  assert.equal(passages.length, 720)
  let count = 0
  for (const a of units) {
    const b = book(a.id)
    const page = book(a.id + '-questions')
    assert.equal(b.questions.length, a.readingQuestions.length)
    assert.equal(b.snapshot.paragraphs.length, b.layout.length)
    const reconstructed = a.paragraphs.map(() => [])
    b.layout.forEach(({ p, offset, columns, underlines }, i) => {
      const line = b.snapshot.paragraphs[i]
      assert.equal(a.paragraphs[p].slice(offset, offset + line.length), line)
      if (columns) assert.equal(line.split('\t').length, columns)
      reconstructed[p].push(line)
      for (const u of underlines) assert.ok(u.start >= 0 && u.end <= line.length && u.start < u.end)
    })
    assert.deepEqual(
      reconstructed.map((parts) => parts.join('\n')),
      a.paragraphs,
    )
    assert.deepEqual(
      page.snapshot.paragraphs,
      a.readingQuestions.flatMap((q) => [q.stem, ...q.options]),
    )
    const paper = paperFor(b)
    const result = evaluate(
      paper,
      a.readingQuestions.map((q) => q.answer - 1),
    )
    assert.ok(result.every((r) => r.correct && r.id === null))
    count += result.length
    for (const row of fields(paper)) {
      const mark = markFor(paper, row.field, 0, row.text.length)
      const anchor = markAnchor(paper, mark)
      assert.equal(anchor.articleId, row.question ? a.id + '-questions' : a.id)
      assert.equal(anchor.raw[0].p, row.p)
      assert.equal(anchor.raw[0].quote, row.text)
    }
  }
  assert.equal(count, 1435)
})

test('筛选不混卷，答案分歧明示，变更原题后旧标记不能误跳', () => {
  const [a] = selectPassages({ session: 'N2-2011-12', query: '55' })
  assert.match(a.warning, /55/)
  assert.equal(selectPassages({ level: 'N1', year: '2011', session: 'N2-2011-12' }).length, 0)
  assert.equal(selectPassages({ level: 'N1', kind: '信息检索' }).length, 32)
  const paper = paperFor(a)
  const mark = markFor(paper, 'q0-1', 0, 2)
  assert.throws(() => markAnchor({ ...paper, version: 'stale' }, mark))
  assert.throws(() => markAnchor(paper, { ...mark, quote: '改文' }))
  const original = units.find((x) => x.id === a.snapshot.articleId)
  assert.notEqual(editionUnit({ ...original, paragraphs: ['改文'] }).version, paper.version)
  assert.throws(() => registerArchive({ ...payload, units: payload.units.slice(1) }))
  assert.equal(book(original.id), a)
})

test('真题表格、题干、选项的答卷与收藏随备份恢复，练习不生成记忆排期', async () => {
  const a = book('jlpt-n1-2020-12-reading-11')
  const paper = paperFor(a)
  const row = a.layout.findIndex((x) => x.columns === 8)
  const marks = ['p' + row, 'q0-0', 'q0-1'].map((field) => {
    const value = fields(paper).find((r) => r.field === field)
    return markFor(paper, field, 0, value.text.length)
  })
  const session = {
    id: 'exam',
    paper,
    at: 1,
    end: 1000,
    done: true,
    answers: paper.items.map((q) => q.answer),
    flags: [],
    marks,
    draft: '',
  }
  const preview = await previewPractice([], await exportPractice([session]))
  assert.deepEqual(preview.added, [session])
  assert.deepEqual(practiceStats(preview.added), practiceStats([]))
  let data = empty()
  for (const m of marks) {
    const {
      articleId,
      raw: [{ p, start, end }],
    } = markAnchor(paper, m)
    const item = readingNote(readingSelection(book(articleId), p, start, end))
    assert.equal(item.category, '句子')
    data = transition(data, { type: 'collect', id: item.id, item })
  }
  const { data: restored } = await readBackup(await exportBackup(data))
  assert.equal(listNotes(restored).length, 3)
  assert.deepEqual(restored.rows, [])
  assert.deepEqual(restored.favorites, [])
})
