import { heading } from './catalog.mjs'
import { readingTerms, concordance, sourceOf } from './reading-terms.mjs'
import { sentenceAround } from './sentence-structure.mjs'
import { contextCue, priceClue } from './context-cues.mjs'

/** Return a stable provenance bucket for a knowledge card.
 * The graph can contain dictionary records, imported N2 annotations, and
 * passage-derived records. Keeping this explicit prevents a relation label
 * from being mistaken for a passage citation.
 */
export function cardProvenance(card) {
  const id = String(card?.id ?? '')
  if (id.startsWith('db:')) return { key: 'dictionary', label: 'dictionary', rank: 1 }
  if (id.startsWith('text:') || id.startsWith('part:')) return { key: 'passage', label: 'passage', rank: 0 }
  if (id.startsWith('sample:')) return { key: 'imported', label: 'imported-local', rank: 2 }
  return { key: 'unknown', label: 'unverified', rank: 3 }
}

/** Explain the evidence behind an edge without inventing a citation. */
export function edgeEvidence(edge) {
  if (!edge || !edge.card) return { key: 'unknown', label: 'unverified', stable: false }
  if (edge.pairs?.length) return { key: 'corpus', label: 'same-sentence corpus', stable: true, count: edge.pairs.length }
  const source = cardProvenance(edge.card)
  const stable = source.key !== 'unknown'
  return { key: source.key, label: source.label, stable, count: 0 }
}
export const relationGroup = (type) => {
  if (/^(近义|反义|辨析|易混|自他对应|对比|同音)$/u.test(type)) return '辨析'
  if (/[前后]项|组成/u.test(type)) return '构词'
  if (type === '真题同句') return '真题同句'
  return '搭配与用法'
}
const both = (a, b) => a.start < b.end && b.start < a.end
const useful = (c) =>
  c.kind === '词汇' &&
  /[\p{Script=Han}ァ-ヶ]/u.test(c.title) &&
  !/[〜～~]/u.test(c.title) &&
  heading(c).length >= 2 &&
  !/^(?:出来る|出来た|思う|考える|場合|自分|人々|必要|問題|以上|以下|内容|理由|筆者)$/u.test(c.title)

// Require a disjoint surface in exactly the same sentence. Count sentences
// rather than combinations of occurrences. Keep the real, versioned anchors.
export async function corpusLinks(card, index, archive, signal) {
  let started = performance.now()
  const hits = concordance(card, archive)
  if (!hits) return []
  const groups = new Map(),
    seen = new Set()
  for (const hit of hits) {
    if (signal?.aborted) return []
    if (performance.now() - started > 12) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (signal?.aborted) return []
      started = performance.now()
    }
    const {
      articleId,
      raw: [s],
    } = hit.anchor
    const { snapshot } = archive.get(articleId)
    const text = snapshot.paragraphs[s.p]
    const line = sentenceAround(text, s.start, s.end)
    const key = [articleId, s.p, line.start].join(':')
    if (seen.has(key)) continue
    const { words, expressions } = readingTerms(index, text, line.start, line.end)
    const all = [...words, ...expressions].filter((h) => h.start >= line.start && h.end <= line.end)
    const own = all.filter((h) => h.cards.some((c) => c.id === card.id))
    if (!own.some((h) => h.start === s.start && h.end === s.end)) continue
    seen.add(key)
    const used = new Set()
    for (const neighbor of words) {
      if (neighbor.start < line.start || neighbor.end > line.end || own.some((o) => both(o, neighbor)))
        continue
      if (!/[\p{Script=Han}ァ-ヶ]/u.test(neighbor.quote)) continue
      const other =
        neighbor.cards.find((c) => c.id.startsWith('db:') && useful(c)) ?? neighbor.cards.find(useful)
      if (!other || heading(other) === heading(card) || used.has(heading(other))) continue
      const t = heading(other)
      used.add(t)
      if (!groups.has(t)) groups.set(t, { card: other, type: '真题同句', pairs: [], units: new Set() })
      const g = groups.get(t)
      g.units.add(hit.unit)
      const right = {
        ...hit,
        anchor: sourceOf(snapshot, s.p, neighbor),
        form: neighbor.labels.get(other),
        markers: undefined,
      }
      g.pairs.push([hit, right])
    }
  }
  return [...groups.values()]
    .sort(
      (a, b) =>
        b.units.size - a.units.size ||
        b.pairs.length - a.pairs.length ||
        a.card.title.localeCompare(b.card.title, 'ja'),
    )
    .slice(0, 12)
    .map((g) => ({
      ...g,
      note:
        g.units.size +
        (g.pairs[0][0].level ? ' 篇真题的 ' : ' 篇原创材料的 ') +
        g.pairs.length +
        ' 句里同时出现。',
    }))
}

function usable(card, other, rows, except, archive) {
  // Literal matches can be ambiguous. Prefer attested headwords and avoid
  // showing the same shared inflection on both sides as if the senses were known.
  const own = heading(card),
    peer = heading(other)
  const shared = new Set(except.map((h) => h.anchor.raw[0].quote))
  const candidates = []
  for (const row of rows) {
    const {
      articleId,
      raw: [raw],
    } = row.anchor
    const text = archive.get(articleId).snapshot.paragraphs[raw.p]
    const price = priceClue(text, raw)
    if ((own === '高い' && peer === '安い') || (own === '安い' && peer === '高い')) {
      if (!price) continue
    }
    if (own === '高い' && peer === '低い' && price) continue
    let rank = raw.quote === own ? 1 : 2
    if (own === 'そうだ(传闻)' || own === 'そうだ(样态)' || own === 'そうだ(様態)') {
      const left = text.slice(0, raw.start)
      if (
        own === 'そうだ(传闻)'
          ? !/[うくぐすつぬぶむるいだた]$/u.test(left)
          : !/[しえれけみりきげべせめちびに]$/u.test(left)
      )
        continue
    }
    if (shared.has(raw.quote)) {
      if (['行く', '行う'].includes(own) && ['行く', '行う'].includes(peer)) {
        const cue = contextCue(text, { ...raw, cards: [card, other] })
        if (cue?.head !== own) continue
        rank = 0
      } else if (own.startsWith('そうだ(') && peer.startsWith('そうだ(')) {
        if (!/^そうだ\((传闻|样态|様態)\)$/u.test(own)) continue
      } else continue
    }
    candidates.push({ row, rank })
  }
  return candidates.sort((a, b) => a.rank - b.rank).map((c) => c.row)
}
export function compareExamples(card, edge, archive, level = '') {
  if (edge.pairs) {
    const pairs = edge.pairs.filter(([a]) => !level || a.level === level)
    return [pairs.map((x) => x[0]), pairs.map((x) => x[1])]
  }
  const other = edge.card
  const collect = (c) => (concordance(c, archive) ?? []).filter((h) => !level || h.level === level)
  const a = collect(card),
    b = collect(other)
  return [usable(card, other, a, b, archive), usable(other, card, b, a, archive)]
}
