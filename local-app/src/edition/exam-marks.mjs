import { book } from './lookup.mjs'

export const storyLines = (paper) => paper.text.split(/\r?\n(?:\r?\n)*/)
export function fields(paper) {
  const rows = storyLines(paper).map((text, p) => ({
    field: 'p' + p,
    label: (paper.jlpt && book(paper.source)?.layout?.[p]?.label) || '正文 · 第 ' + (p + 1) + ' 段',
    text,
    p,
  }))
  let p = 0
  paper.items.forEach((q, i) =>
    [q.stem, ...q.options].forEach((text, j) => {
      rows.push({
        field: 'q' + i + '-' + j,
        label: '第 ' + (q.number ?? i + 1) + ' 题 · ' + (j ? '选项 ' + j : '题干'),
        text,
        p: p++,
        question: true,
      })
    }),
  )
  return rows
}
export function markFor(paper, field, start, end) {
  const row = fields(paper).find((r) => r.field === field)
  const bad = (i) =>
    !Number.isInteger(i) || i < 0 || i > row.text.length || /^[\uDC00-\uDFFF]/.test(row.text.slice(i))
  if (!row || bad(start) || bad(end) || start >= end || !row.text.slice(start, end).trim())
    throw Error('请在同一段、题干或选项内划选完整词句')
  return { field, start, end, quote: row.text.slice(start, end) }
}
export function checkMark(paper, m) {
  if (markFor(paper, m.field, m.start, m.end).quote !== m.quote) throw Error('标记与原文不一致')
}
export function markAnchor(paper, m) {
  checkMark(paper, m)
  if (!paper.source) return null
  const row = fields(paper).find((r) => r.field === m.field)
  const page = book(paper.source + (row.question ? '-questions' : ''))
  const { articleId, articleVersion, paragraphs } = page.snapshot
  if (articleVersion !== paper.version + (row.question ? '-q1' : '') || paragraphs[row.p] !== row.text)
    throw Error('标记对应材料已变化')
  const raw = [{ p: row.p, start: m.start, end: m.end, quote: m.quote }]
  return { articleId, articleVersion, raw, expanded: raw, readingClip: true }
}
export function addMark(paper, marks, m) {
  checkMark(paper, m)
  if (marks.some((x) => x.field === m.field && x.start === m.start && x.end === m.end)) return marks
  return [...marks, m]
}
export function chunks(text, marks) {
  const stops = [...new Set([0, text.length, ...marks.flatMap((m) => [m.start, m.end])])].sort(
    (a, b) => a - b,
  )
  return stops.slice(1).map((end, i) => ({
    text: text.slice(stops[i], end),
    marked: marks.some((m) => m.start < end && m.end > stops[i]),
  }))
}

export function reviewMarks(list, query = '') {
  const search = query.trim().normalize('NFKC')
  return list.flatMap(({ id, paper, done, marks = [], at }) => {
    if (!done || !marks.length) return []
    const rows = new Map(fields(paper).map((r) => [r.field, r]))
    return marks.flatMap((mark) => {
      const row = rows.get(mark.field)
      if (![paper.title, mark.quote, row.label].some((s) => s.normalize('NFKC').includes(search))) return []
      return [{ id, at, paper, mark, label: row.label }]
    })
  })
}
