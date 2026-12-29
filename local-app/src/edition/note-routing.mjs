import { normalize, wordClasses } from './catalog.mjs'
import { fromCard, senseOptions } from './notebook.mjs'

// Exact headings only. A shared category is not evidence of a shared meaning.
const key = (text) =>
  String(text ?? '')
    .normalize('NFKC')
    .trim()
export function noteIndex(index) {
  const byTitle = new Map()
  for (const { card } of index) {
    const name = key(card.title)
    if (!byTitle.has(name)) byTitle.set(name, [])
    byTitle.get(name).push(card)
  }
  return byTitle
}
export function suggestNote(index, draft) {
  const title = key(draft.title)
  if (!title) return null
  const cards = (index.get(title) ?? []).filter(
    (c) =>
      !draft.reading || !c.reads?.length || c.reads.some((r) => normalize(r) === normalize(draft.reading)),
  )
  if (!cards.length) return /[。！？!?]$/u.test(title) ? { category: '句子', pos: '', cards: [] } : null
  const kinds = new Set(cards.map((c) => fromCard(c).category))
  const positions = new Set(cards.flatMap(wordClasses).filter((pos) => pos !== '其他或待定'))
  const category = kinds.size === 1 ? [...kinds][0] : ''
  const pos = category === '单词' && positions.size === 1 ? [...positions][0] : ''
  return { category, pos, cards }
}
export function fillNote(index, draft) {
  if (draft.link) return draft
  const hint = suggestNote(index, draft)
  if (!hint?.category) return draft
  if (draft.category === '待整理') return { ...draft, category: hint.category, pos: hint.pos }
  if (draft.category === '单词' && !draft.pos && hint.pos) return { ...draft, pos: hint.pos }
  return draft
}
export function linkedNotes(notes, card) {
  const ids = new Set(['card:' + card.id, ...senseOptions(card).map((n) => n.id)])
  return notes.filter((n) => n.link === card.id || (!n.link && ids.has(n.id)))
}
