import { validateSnapshot, validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'

const text = (s) => typeof s === 'string' && s.trim() && s.length <= 3000
function check(value, message) {
  if (!value) throw Error(message)
}

// Content packages are local editorial input. Anchors take precedence over the rule-based fallback.
export function compilePacks(packs, existing, registry) {
  const ids = new Set(existing.map((a) => a.snapshot.articleId))
  const senses = new Map(registry.map((u) => [u.target.usageId, u]))
  const additions = []
  const books = packs.map((pack) => {
    const { snapshot: s, title, zh, translations, annotations, questions } = pack
    validateSnapshot(s)
    check(
      s.paragraphs.every((p) => p.isWellFormed() && !/\?{3,}|�/.test(p)),
      '原文编码异常',
    )
    check(pack.version === 1 && text(title) && text(zh) && text(pack.source), '缺少版本、标题或出处')
    check(!ids.has(s.articleId) && /^pack-[a-z0-9-]+$/.test(s.articleId), '文章编号重复或非法')
    ids.add(s.articleId)
    check(s.rights.uses.includes('local-study') && text(s.rights.basis), '缺少本机学习依据')
    check(
      Array.isArray(translations) &&
        translations.length === s.paragraphs.length &&
        translations.every(text),
      '译文未对齐',
    )
    check(Array.isArray(annotations) && annotations.length, '缺少标注')
    const span = (x) =>
      validateAnchor(
        { articleId: s.articleId, articleVersion: s.articleVersion, raw: [x], expanded: [x] },
        s,
      )
    for (const u of pack.entries) {
      const { usageId, usageVersion, entryId } = u.target
      check(
        typeof usageId === 'string' &&
          /^H[1-9]\d*$/.test(usageId) &&
          !senses.has(usageId) &&
          usageVersion === 1 &&
          [entryId, u.lemma, u.formation, u.meaningZh, u.reading].every(text),
        '新增义项重复或字段不完整',
      )
      senses.set(usageId, u)
      additions.push(u)
    }
    const marks = annotations.map(({ range, usageId, usageVersion, note, pos }) => {
      span(range)
      const u = senses.get(usageId)
      check(
        u && u.target.usageVersion === usageVersion && text(note) && text(pos),
        '义项、版本或用法说明无效',
      )
      return { range, u, note, pos }
    })
    for (const { range: r } of marks) {
      check(
        marks.every(({ range: q }) => r === q || r.p !== q.p || q.end <= r.start || q.start >= r.end),
        '重叠标注须人工消歧',
      )
    }
    check(Array.isArray(questions), '缺少练习列表')
    for (const q of questions) {
      span(q.evidence)
      check(
        text(q.stem) &&
          text(q.reason) &&
          Array.isArray(q.options) &&
          q.options.length === 4 &&
          q.options.every(text) &&
          new Set(q.options.map((o) => o.trim())).size === 4 &&
          Number.isInteger(q.answer) &&
          q.answer >= 0 &&
          q.answer < 4,
        '练习题或答案无效',
      )
    }
    return { snapshot: s, title, zh, translations, marks, questions, source: pack.source }
  })
  check(
    additions.every((u) => books.some((b) => b.marks.some((m) => m.u === u))),
    '新增义项缺少出处',
  )
  return { books, additions }
}

export function annotatedHit(article, raw) {
  const { articleId, articleVersion } = article.snapshot
  const m = article.marks?.find(({ range: r }) => r.p === raw.p && r.start <= raw.start && raw.end <= r.end)
  if (!m) return null
  const expanded = [m.range]
  validateAnchor({ articleId, articleVersion, raw: [raw], expanded }, article.snapshot)
  return {
    status: 'matched',
    articleId,
    articleVersion,
    raw: [raw],
    expanded,
    markers: [],
    scope: expanded,
    target: m.u.target,
    annotated: true,
    candidates: [
      {
        signals: [article.source, m.range.quote],
        pos: m.pos,
        lemma: m.u.lemma,
        expanded,
        binding: { basis: [m.note] },
      },
    ],
  }
}
