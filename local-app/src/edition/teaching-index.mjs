import { segmentLine, teachingSource, teachingVersion } from './teaching-units.mjs'

export function teachingKey(item) {
  if (item.ambiguous || item.isolated || (item.category === '单词' && !item.teaching && !item.lexical)) return null
  return item.category + ':' + item.title
}

// Protected sidecar, loaded only on an explicit request. No answer keys,
// explanations or dictionary payloads. Pages lock the order and version.
export function newTeachingIndex() {
  return { version: teachingVersion, pages: [], entries: Object.create(null) }
}

export function indexPage(index, id, page) {
  const n = index.pages.length
  index.pages.push([id, page.articleVersion])
  for (const [p, tokens] of page.rows.entries()) {
    const text = tokens.map((x) => x.quote).join('')
    const { units, patterns } = segmentLine(text, tokens, page.articleVersion, p)
    for (const item of [...units, ...patterns]) {
      const key = teachingKey(item)
      if (!key) continue
      const marks = item.markers?.flatMap(({ start, end }) => [start, end]) ?? []
      const rows = index.entries[key] ??= []
      rows.push([n, p, item.start, item.end, ...marks])
    }
  }
}

export function teachingHits(index, archive, key) {
  if (!key || index.version !== teachingVersion || !index.entries) throw Error('用例索引不可用')
  if (!Object.hasOwn(index.entries, key)) return []
  return index.entries[key].map(([n, p, start, end, ...marks]) => {
    const [id, version] = index.pages[n]
    const page = archive.get(id)
    if (!page || page.snapshot.articleVersion !== version) throw Error('用例版本不一致')
    const { snapshot, exam, labels, layout, parentId } = page
    const text = snapshot.paragraphs[p]
    const span = (a, b) => {
      if (!(a >= start && b <= end && Number.isInteger(a) && Number.isInteger(b) && a < b))
        throw Error('用例范围不一致')
      return { start: a, end: b, quote: text.slice(a, b) }
    }
    const hit = span(start, end)
    if (marks.length) {
      hit.markers = []
      for (let i = 0; i < marks.length; i += 2) hit.markers.push(span(marks[i], marks[i + 1]))
    }
    const anchor = teachingSource(snapshot, p, hit)
    return {
      anchor, exam, level: exam.slice(0, 2), year: exam.slice(3, 7), unit: parentId ?? id,
      section: labels ? (p % 5 === 0 ? '题干' : '选项') : layout?.[p]?.columns ? '表格' : '正文',
      location: labels?.[p] ?? layout[p].label,
      teaching: key.startsWith('单词:') ? 'word' : key.slice(3),
    }
  }).sort((a, b) => b.exam.slice(3).localeCompare(a.exam.slice(3)))
}
