import { validateSnapshot } from '../../prototypes/r2/contracts/validate.mjs'

// Keep the local archive separate from the curated library, which is indexed on startup.
export const archive = new Map()
export const passages = []
export let audit = null

export function registerArchive(payload) {
  const pages = new Map()
  const list = []
  for (const unit of payload.units) {
    const { id, exam, paragraphs: original, questions, version, title, kind } = unit
    if (
      !/^jlpt-n[12]-\d{4}-\d{2}-reading-\d+$/.test(id) ||
      exam !== id.slice(5, 15).toUpperCase() ||
      pages.has(id) ||
      !/^[a-f0-9]{64}$/.test(version)
    )
      throw Error('真题编号或版本异常')
    const labels = [],
      lines = []
    if (!questions?.length) throw Error('缺少题目')
    for (const q of questions) {
      if (q.options.length !== 4 || !Number.isInteger(q.answer) || q.answer < 1 || q.answer > 4)
        throw Error('题目结构异常')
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
      source: unit.verificationStatus === 'verified' ? '已校对' : '机器整理 · 待人工核对',
    }
    const book = {
      ...common,
      snapshot,
      title,
      translations: paragraphs.map(() => ''),
      layout,
      questions: questions.map((q) => ({ ...q, answer: q.answer - 1 })),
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
  if (
    !list.length ||
    (payload.audit && (!payload.audit.ok || payload.audit.reading.totalArticles !== list.length))
  )
    throw Error('真题清单不完整')
  archive.clear()
  for (const [key, page] of pages) archive.set(key, page)
  passages.splice(0, passages.length, ...list)
  audit = payload.audit
}

export function selectPassages({ level, year, session, kind, query = '' }) {
  const term = query.trim().normalize('NFKC')
  return passages.filter(
    (a) =>
      (!level || a.exam.startsWith(level + '-')) &&
      (!year || a.exam.slice(3, 7) === year) &&
      (!session || a.exam === session) &&
      (!kind || a.kind === kind) &&
      (!term ||
        a.title.normalize('NFKC').includes(term) ||
        a.questions.some((q) => String(q.number) === term)),
  )
}

// The hosted full-release build embeds the reviewed JLPT archive so the
// authenticated site can work without exposing the local corpus endpoint.
// Local development keeps the existing API hydration path instead.
if (typeof __CHIDOKU_FULL_ARCHIVE__ !== 'undefined' && __CHIDOKU_FULL_ARCHIVE__) {
  registerArchive(__CHIDOKU_FULL_ARCHIVE__)
}
