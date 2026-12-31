import { validateSnapshot } from '../../prototypes/r2/contracts/validate.mjs'

import { n3Mode } from '../../shared/n3.mjs'

// Keep the local archive separate from the curated library, which is indexed on startup.
export const archive = new Map()
export const passages = []
export let audit = null

export function registerArchive(payload) {
  const pages = new Map()
  const list = []
  const questionKeys = new Set()
  const exams = new Set()
  for (const unit of payload.units) {
    const { id, exam, paragraphs: original, questions, version, title, kind } = unit
    if (
      !/^jlpt-n[123]-\d{4}-\d{2}-reading-\d+$/.test(id) ||
      exam !== id.slice(5, 15).toUpperCase() ||
      pages.has(id) ||
      !/^[a-f0-9]{64}$/.test(version)
    )
      throw Error('真题编号或版本异常')
    const labels = [],
      lines = []
    exams.add(exam)
    if (!questions?.length) throw Error('缺少题目')
    const grading = n3Mode(exam, unit.verificationStatus)
    const ungraded = grading === 'ungraded'
    for (const [slot, q] of questions.entries()) {
      // Only the disputed paper reuses printed numbers 25 and 27.
      const key = ungraded ? id + ':' + slot : exam + ':' + q.number
      if (!Number.isInteger(q.number) || q.number < 1 || questionKeys.has(key) ||
          !Array.isArray(q.options) || q.options.length !== 4 || (ungraded ? q.answer !== null : !Number.isInteger(q.answer) || q.answer < 1 || q.answer > 4))
        throw Error('题目结构异常')
      questionKeys.add(key)
      for (const [i, line] of [q.stem, ...q.options].entries()) {
        labels.push('第 ' + q.number + ' 题 · ' + (i ? '选项 ' + i : '题干'))
        lines.push(line)
      }
    }
    // Source tables use LF between rows and tabs between cells. Keep an explicit
    // reversible map to source offsets without weakening the paragraph contract.
    const paragraphs = [],
      layout = []
    original.forEach((text, p) => {
      const table = unit.tables?.find((t) => t.p === p)
      let offset = 0
      for (const [row, line] of text.split('\n').entries()) {
        const underlines = (unit.underlines ?? [])
          .filter((u) => u.p === p && u.end > offset && u.start < offset + line.length)
          .map((u) => ({ start: Math.max(0, u.start - offset), end: Math.min(line.length, u.end - offset) }))
        paragraphs.push(line)
        layout.push({
          p,
          offset,
          underlines,
          columns: table?.columns,
          row,
          label: table ? '表格 · 第 ' + (row + 1) + ' 行' : '第 ' + (p + 1) + ' 段',
          footnote: unit.annotations?.includes(p),
        })
        offset += line.length + 1
      }
    })
    const snapshot = {
      articleId: id,
      articleVersion: version,
      paragraphs,
      materialFamilyId: id,
      rights: { uses: [], basis: null },
    }
    const other = {
      ...snapshot,
      articleId: id + '-questions',
      articleVersion: version + '-q1',
      paragraphs: lines,
    }
    validateSnapshot(snapshot)
    validateSnapshot(other)
    const flags = payload.audit?.flags?.[exam]
    const warning = [
      ungraded && '本场题号重复、答案有冲突。保留原题号，可作答和复盘，不判分。',
      grading === 'reference' && '本场采用补证参考答案，仅供练习。',
      exam === 'N3-2012-07' && questions.some(q => q.number === 38) && '第 38 题的参考答案按场地数量理解圈号。',
      flags?.sources.includes(id) && '本篇与来源文字有差异，请对照原卷。',
      ...questions
        .filter((q) => flags?.referenceQuestions.includes(q.number))
        .map((q) => '第 ' + q.number + ' 题的保留答案与答案表不一致，判分仅供参考。'),
    ]
      .filter(Boolean)
      .join(' ')
    const common = {
      exam,
      kind,
      warning,
      jlpt: true,
      zh: kind + ' · 第 ' + questions.map((q) => q.number).join('、') + ' 题',
      ...(grading && { grading }),
      source: ungraded ? '原卷待核 · 不判分' : grading === 'reference' ? '补证练习 · 参考答案'
        : grading === 'machine' ? '整理稿 · 机审答案' : unit.verificationStatus === 'verified' ? '已校对' : '机器整理 · 待人工核对',
    }
    const book = {
      ...common,
      snapshot,
      title,
      translations: paragraphs.map(() => ''),
      layout,
      questions: questions.map((q) => ({ ...q, answer: ungraded ? null : q.answer - 1 })),
    }
    pages.set(id, book)
    list.push(book)
    pages.set(other.articleId, {
      ...common,
      snapshot: other,
      labels,
      parentId: id,
      title: title + ' · 题目',
      translations: lines.map(() => ''),
    })
  }
  const report = payload.audit
  if (!list.length || (report && (
    report.ok !== true || report.exams.total !== exams.size ||
    report.reading.totalArticles !== list.length || report.reading.totalQuestions !== questionKeys.size
  )))
    throw Error('真题清单不完整')
  archive.clear()
  for (const [key, page] of pages) archive.set(key, page)
  passages.splice(0, passages.length, ...list)
  audit = payload.audit
}

const normalize = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, '')
const texts = new WeakMap()
function matches(a, term, number) {
  if (!term) return true
  if (number) return a.questions.some((q) => q.number === Number(number))
  if (!texts.has(a)) {
    // Keep paragraph and option boundaries. Answers never enter the index.
    const fields = [a.title, a.exam, ...a.snapshot.paragraphs, ...a.questions.flatMap((q) => [q.stem, ...q.options])]
    texts.set(a, fields.flatMap((text) => text.split('\t')).map(normalize).join('\n'))
  }
  return texts.get(a).includes(term)
}

export function selectPassages({ level, year, session, kind, query = '' } = {}) {
  const term = normalize(query)
  const number = /^(?:第|q)?(\d{1,3})(?:题|問)?$/.exec(term)?.[1]
  return passages.filter(
    (a) =>
      (!level || a.exam.startsWith(level + '-')) &&
      (!year || a.exam.slice(3, 7) === year) &&
      (!session || a.exam === session) &&
      (!kind || a.kind === kind) &&
      matches(a, term, number),
  )
}
