import { library, entries, hints, example, confirm } from '../src/edition/lookup.mjs'
import { readingSelection, guide, contrast } from '../src/edition/reading-guide.mjs'

import {textCards,core} from '../src/edition/catalog.mjs'

const report = {
  searchableTeachingCards:core.length,
  originalOccurrences:textCards.filter(c=>!c.id.startsWith('sample:')).reduce((n,c)=>n+c.refs.length,0),
  sampleOccurrences:textCards.filter(c=>c.id.startsWith('sample:')).reduce((n,c)=>n+c.refs.length,0),
  relatedPairs:textCards.reduce((n,c)=>n+(c.links?.length??0),0)/2,
  articles: library.length,
  paragraphs: 0,
  guided: 0,
  withPoints: 0,
  anchors: 0,
  usageCount: entries.length,
  withExamples: 0,
  withContrast: 0,
  words: 0,
  bound: 0,
  glossOnly: 0,
  unresolved: 0,
}
for (const u of entries) {
  const id = u.target.usageId
  if (example(id)) report.withExamples++
  if (contrast(id)) report.withContrast++
}
for (const a of library) {
  for (const hit of hints(a)) {
    if (confirm(hit).target?.usageId !== hit.target.usageId) throw Error('用法不能回放')
    report.anchors++
  }
  for (const [p, t] of a.snapshot.paragraphs.entries()) {
    report.paragraphs++
    const r = readingSelection(a, p, 0, t.length)
    const g = guide(a, p)
    if (r.paragraphGuide && !r.target && g.translation && g.structure) report.guided++
    if (g.points.length) report.withPoints++
    const row = a.rows?.[p]
    for (const w of row?.words ?? []) {
      if (!w.entry) continue
      const x = readingSelection(a, p, w.start - row.start, w.end - row.start)
      report.words++
      if (x.target) report.bound++
      else if (x.gloss) report.glossOnly++
      else report.unresolved++
    }
  }
}
console.log(JSON.stringify(report, null, 2))
console.log('已收录材料的可查阅性检查。词注不等于已确认义项，命中不代表语义正确。')
if (report.guided !== report.paragraphs || report.withExamples !== entries.length || report.unresolved)
  process.exitCode = 1
