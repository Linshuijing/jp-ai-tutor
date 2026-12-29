import test from 'node:test'
import assert from 'node:assert/strict'
import { library, confirm, book } from '../src/edition/lookup.mjs'
import { paperFor } from '../src/edition/practice.mjs'
import { fields, markFor, addMark, markAnchor, chunks } from '../src/edition/exam-marks.mjs'
const exams = library.filter((a) => a.questions?.length)
test('all practice articles, stems and options round trip through the production reader', () => {
  assert(exams.length)
  for (const a of exams) {
    const paper = paperFor(a)
    for (const row of fields(paper)) {
      const m = markFor(paper, row.field, 0, row.text.length)
      const anchor = markAnchor(paper, m)
      assert.equal(book(anchor.articleId).snapshot.paragraphs[row.p], row.text)
      assert.equal(confirm(anchor).raw[0].quote, row.text)
      assert.throws(() => markAnchor({ ...paper, version: 'old' }, m))
      assert.throws(() => markAnchor(paper, { ...m, quote: 'x' }))
    }
  }
})
test('repeated text, overlap and duplicate selection retain the original coordinates', () => {
  const paper = { text: '日本語と日本語。\n\n𠮷野家', items: [] }
  let marks = []
  for (const [a, b] of [
    [0, 2],
    [4, 6],
    [4, 7],
    [4, 6],
  ])
    marks = addMark(paper, marks, markFor(paper, 'p0', a, b))
  assert.equal(marks.length, 3)
  assert.equal(
    chunks(fields(paper)[0].text, marks)
      .map((x) => x.text)
      .join(''),
    '日本語と日本語。',
  )
  assert.equal(markAnchor(paper, marks[0]), null)
  for (const range of [
    [0, 1],
    [1, 3],
    [1, 1],
    [0, 10],
    [-1, 2],
  ])
    assert.throws(() => markFor(paper, 'p1', ...range))
  assert.equal(markFor(paper, 'p1', 0, 2).quote, '𠮷')
  assert.throws(() => markFor(paper, 'q1-1', 0, 1))
})
