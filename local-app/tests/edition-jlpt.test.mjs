import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { editionUnit, readingUnits, auditSummary } from '../shared/jlpt-corpus.mjs'
import { registerArchive, passages, selectPassages, archive } from '../src/edition/jlpt.mjs'
import { literalConcordance, filterExamples } from '../src/edition/reading-terms.mjs'
import { book, library, confirm, selectionAnchor } from '../src/edition/lookup.mjs'
import { fields, markAnchor, markFor } from '../src/edition/exam-marks.mjs'
import { evaluate, paperFor, practiceStats } from '../src/edition/practice.mjs'
import { exportPractice, previewPractice } from '../src/edition/practice-backup.mjs'
import { readingSelection } from '../src/edition/reading-guide.mjs'
import { empty, transition } from '../src/edition/study.mjs'
import { listNotes, readingNote } from '../src/edition/notebook.mjs'
import { exportBackup, readBackup } from '../src/edition/backup.mjs'

const load = (file) => JSON.parse(readFileSync(new URL('../data/' + file + '.json', import.meta.url)))
const units = readingUnits(load('n2-reading').articles, load('jlpt-reading').articles, load('n3-reading').articles)
const payload = { units: units.map(editionUnit), audit: auditSummary(load('jlpt-v13-validation')) }
registerArchive(payload)

test('95 场分篇与题页可逆，表格保留行偏移和单元格，所有原题与答案逐项核对', () => {
  assert.equal(library.length, 18)
  assert.equal(passages.length, 968)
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
      a.readingQuestions.map((q) => q.answer === null ? 0 : q.answer - 1),
    )
    assert.ok(result.every((r) => r.correct === (a.verificationStatus === 'ungraded' ? null : true) && r.id === null))
    count += result.length
    for (const row of fields(paper)) {
      const mark = markFor(paper, row.field, 0, row.text.length)
      const anchor = markAnchor(paper, mark)
      assert.equal(anchor.articleId, row.question ? a.id + '-questions' : a.id)
      assert.equal(anchor.raw[0].p, row.p)
      assert.equal(anchor.raw[0].quote, row.text)
    }
  }
  assert.equal(count, 1931)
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

test('选卷覆盖全部场次，题号不误搜年份或题文数字，正文、题干和选项可检索', () => {
  assert.equal(selectPassages().length, 968)
  for (const level of ['N1', 'N2']) {
    const rows = selectPassages({ level })
    assert.equal(rows.length, 360)
    assert.equal(new Set(rows.map((a) => a.exam)).size, 32)
  }
  for (const query of ['55', ' 第 ５５ 题 ', 'Q55']) {
    const actual = selectPassages({ query })
    assert.ok(actual.length > 0)
    assert.deepEqual(actual, passages.filter((a) => a.questions.some((q) => q.number === 55)))
  }
  assert.equal(selectPassages({ query: '1' }).length, 0)
  const first = book('jlpt-n1-2010-07-reading-01')
  for (const query of [first.snapshot.paragraphs[0], first.questions[0].stem, ...first.questions[0].options]) {
    assert.ok(selectPassages({ query, year: '2010' }).includes(first))
    assert.equal(selectPassages({ query, level: 'N2' }).includes(first), false)
  }
})

test('未收词只按原文字面查找，题页与正文均可定位，不猜词义或跨单元格匹配', () => {
  const term = 'コミュニケーション'
  const hits = literalConcordance(term, archive)
  for (const section of ['正文', '题干', '选项']) {
    const { rows } = filterExamples(hits, { section })
    assert.ok(rows.length, section)
    for (const { anchor } of rows) {
      const page = book(anchor.articleId)
      const { p, start, end } = anchor.raw[0]
      assert.equal(anchor.articleVersion, page.snapshot.articleVersion)
      assert.equal(page.snapshot.paragraphs[p].slice(start, end), term)
      assert.equal(anchor.target, undefined)
    }
  }
  assert.deepEqual(literalConcordance(term + '.*', archive), [])
  for (const query of ['に', '', 'a', '先。生', '先\t生', '漢'.repeat(65)]) assert.equal(literalConcordance(query, archive), null)
})

test('缺少义项的临时划词可以回到原选区，存量坏坐标与过期版本仍被拒绝', () => {
  const page = book('jlpt-n1-2010-07-reading-01')
  const text = 'コミュニケーション'
  const start = page.snapshot.paragraphs[0].indexOf(text)
  assert.ok(start >= 0)
  const focus = readingSelection(page, 0, start, start + text.length)
  assert.equal(focus.expanded, undefined)
  assert.throws(() => confirm(focus))
  const anchor = selectionAnchor(focus)
  assert.deepEqual(anchor.expanded, focus.raw)
  assert.deepEqual(confirm(anchor).raw, focus.raw)
  assert.deepEqual(readingNote(focus).sources[0], anchor)
  assert.throws(() => selectionAnchor({ ...focus, articleVersion: 'old' }))
  assert.throws(() => selectionAnchor({ ...focus, expanded: [] }))
  assert.throws(() => selectionAnchor({ ...focus, raw: [{ ...focus.raw[0], start: start + 1 }] }))
})

test('场次、题数或同场题号冲突时，拒绝用部分载入结果覆盖已注册的正文和题页', () => {
  const id = payload.units[0].id
  const before = [book(id), book(id + '-questions')]
  for (const modify of [
    (value) => value.audit.exams.total--,
    (value) => value.audit.reading.totalQuestions--,
    (value) => { value.units[1].questions[0].number = value.units[0].questions[0].number },
  ]) {
    const bad = structuredClone(payload)
    modify(bad)
    assert.throws(() => registerArchive(bad))
    assert.equal(book(id), before[0])
    assert.equal(book(id + '-questions'), before[1])
    assert.equal(passages.length, 968)
  }
})
