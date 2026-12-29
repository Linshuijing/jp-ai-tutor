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

import { exportPractice, previewPractice, restorePractice } from '../src/edition/practice-backup.mjs'
const session = (id = 'a') => ({
  id,
  paper: paperFor(exams[0]),
  at: 1,
  answers: [],
  flags: [0],
  draft: '译文',
  done: false,
})
test('old and new practice backups merge without rewriting an existing answer or losing highlights', async () => {
  const old = session(),
    next = session('b')
  next.marks = [markFor(next.paper, 'q0-1', 0, 1)]
  next.done = true
  next.end = 3
  next.answers = next.paper.items.map((q) => q.answer)
  let raw = JSON.stringify([old])
  const storage = {
    getItem: () => raw,
    setItem: (_, text) => {
      raw = text
    },
  }
  const text = await exportPractice([old, next])
  const pending = await previewPractice([old], text)
  assert.equal(pending.duplicates, 1)
  assert.equal(pending.added.length, 1)
  raw = '[]'
  assert.throws(() => restorePractice(storage, pending), /预检/)
  assert.equal(raw, '[]')
  raw = JSON.stringify([old])
  const list = restorePractice(storage, pending)
  assert.deepEqual(list, [old, next])
  assert.equal((await previewPractice(list, text)).added.length, 0)
  await assert.rejects(previewPractice([{ ...old, draft: '修改' }], text), /不同内容/)
  await assert.rejects(previewPractice([], text.replace('译文', '改写')), /校验/)
  await assert.rejects(
    previewPractice(
      Array.from({ length: 40 }, (_, i) => session('n' + i)),
      text,
    ),
    /40/,
  )
})
test('altered question data and invalid marks fail before export', async () => {
  const altered = session()
  altered.paper.items[0].answer = 99
  await assert.rejects(exportPractice([altered]))
  await assert.rejects(
    exportPractice([{ ...session(), marks: [{ field: 'p0', start: 0, end: 1, quote: '篡改' }] }]),
  )
})
test('generated papers retain assisted status, guesses and feedback', async () => {
  const h = {
    ...session(),
    done: true,
    end: 10,
    answers: [0],
    helped: true,
    guesses: { 0: true },
    paper: {
      title: '雨',
      text: '雨が降るそうだ。',
      zh: '听说会下雨。',
      verified: true,
      items: [
        {
          id: 'D1',
          quote: '降るそうだ',
          answer: 0,
          options: ['甲', '乙', '丙', '丁'],
          stem: '意味',
          reason: '传闻',
        },
      ],
    },
    feedback: { feedback: '漏译', items: [{ id: 'D1', ok: false, reason: '传闻' }] },
  }
  const restored = await previewPractice([], await exportPractice([h]))
  assert.deepEqual(restored.added, [h])
})

import { reviewMarks } from '../src/edition/exam-marks.mjs'
import { editHistory } from '../src/edition/practice-backup.mjs'
test('only submitted papers expose marks in cross-paper search', () => {
  const h = session('a')
  h.marks = [markFor(h.paper, 'p0', 0, 3)]
  const list = [h, { ...h, id: 'b', done: true }, { ...h, id: 'c', done: true, marks: undefined }]
  assert.deepEqual(
    reviewMarks(list, h.marks[0].quote).map((x) => x.id),
    ['b'],
  )
  assert.equal(reviewMarks(list, '未匹配内容').length, 0)
})
test('40 papers never evict old drafts, updates still work, stale removal rejected', () => {
  const list = Array.from({ length: 40 }, (_, i) => session(String(i)))
  assert.throws(() => editHistory(list, list, session('new')), /40/)
  const next = editHistory(list, list, { ...list[39], draft: '新译文' })
  assert.equal(next.length, 40)
  assert.throws(() => editHistory(next, list, list[39], true), /其他窗口/)
  assert.equal(editHistory(next, next, next[0], true).length, 39)
})
