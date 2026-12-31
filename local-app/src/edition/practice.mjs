import { usage, newResolver } from './lookup.mjs'
import { verifyReading, parseLesson } from '../../shared/context-reading.mjs'

export function recent(data) {
  const active = new Set(data.favorites.filter((f) => f.active).map((f) => f.target.usageId))
  const ids = data.rows
    .map((r) => r.event)
    .sort((a, b) => b.occurredAtMs - a.occurredAtMs)
    .map((e) => e.target.usageId)
  return [...new Set([...ids, ...active])].filter((id) => active.has(id))
}
// Only the original in-project teaching dictionary is approved for model prompts.
export const eligible = (id) =>
  Boolean(usage(id)) && (!id.startsWith('H') || usage(id).modelUse === 'project-original')
export function targets(ids) {
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 5 || new Set(ids).size !== ids.length)
    throw Error('请选择 1 至 5 个不同用法')
  return ids.map((id) => {
    const u = usage(id)
    if (!eligible(id)) throw Error('用法尚未开放给模型')
    return { id, title: u.lemma, meaning: u.meaningZh, formation: u.formation }
  })
}
export function paperFor(article) {
  return {
    title: article.title,
    text: article.snapshot.paragraphs.join('\n\n'),
    zh: article.translations.join('\n\n'),
    source: article.snapshot.articleId,
    version: article.snapshot.articleVersion,
    ...(article.jlpt ? { jlpt:true, warning:article.warning, sourceLabel:article.source } : {}),
    ...(article.grading && { grading:article.grading }),
    items: article.jlpt ? article.questions : article.questions.map((q) => ({ ...q, quote: q.evidence.quote })),
  }
}
export function evaluate(paper, answers) {
  return paper.items.map((q, i) => {
    const n = answers[i]
    if (!Number.isInteger(n) || n < 0 || n >= q.options.length) throw Error('请先答完所有题目')
    const ungraded = paper.jlpt && paper.grading === 'ungraded'
    if (ungraded ? q.answer !== null : !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length)
      throw Error('判分依据不完整')
    return { id: q.id ?? null, correct: ungraded ? null : n === q.answer, choice: n }
  })
}
export function parseGenerated(json, goals) {
  if (!Array.isArray(json?.items) || json.items.length !== goals.length) throw Error('题目数量不一致')
  if (typeof json.text !== 'string' || json.text.length > 1200) throw Error('正文过长')
  const snapshot = {
    articleId: 'generated',
    articleVersion: '1',
    materialFamilyId: 'generated',
    rights: { uses: [], basis: null },
    paragraphs: json.text.split(/\r?\n/).filter((s) => s.trim()),
  }
  const resolve = newResolver()
  const forms = goals.map(({ id, title }, i) => {
    const q = json.items[i]
    if (
      q.id !== id ||
      typeof q.form !== 'string' ||
      !q.form.trim() ||
      !q.quote.includes(q.form) ||
      !json.text.includes(q.quote)
    )
      throw Error('目标缺失')
    const p = snapshot.paragraphs.findIndex((s) => s.includes(q.quote))
    if (p < 0) throw Error('引文跨段')
    const start = snapshot.paragraphs[p].indexOf(q.quote) + q.quote.indexOf(q.form)
    const r = resolve({ snapshot, raw: [{ p, start, end: start + q.form.length, quote: q.form }] })
    if (r.target?.usageId !== id && !(id.startsWith('H') && !r.target && q.form === title))
      throw Error('用法未核实')
    return { title, form: q.form }
  })
  const paper = parseLesson(json, { targets: forms })
  paper.items.forEach((q, i) => {
    q.id = goals[i].id
  })
  return paper
}
export function verifyLesson(paper, review) {
  if (!review.answers.every((a) => a.sense === true) || review.translationAccurate !== true)
    throw Error('语义或翻译复核未通过')
  return verifyReading(paper, review)
}
export function practiceStats(history) {
  const stats = new Map(),
    seen = new Set()
  for (const h of [...history].sort((a, b) => a.at - b.at)) {
    if (!h.paper.verified) continue
    const norm = h.paper.text.replace(/\s/g, '')
    if (seen.has(norm)) continue
    seen.add(norm)
    if (!h.done || h.helped) continue
    for (const [i, r] of evaluate(h.paper, h.answers).entries()) {
      if (h.guesses?.[i]) continue
      if (!r.id) continue
      const s = stats.get(r.id) ?? { id: r.id, total: 0, correct: 0 }
      s.total++
      if (r.correct) s.correct++
      stats.set(r.id, s)
    }
  }
  return [...stats.values()].sort((a, b) => a.correct / a.total - b.correct / b.total)
}
