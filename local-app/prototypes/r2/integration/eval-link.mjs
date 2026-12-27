import { isDeepStrictEqual } from 'node:util'
import { validateSnapshot, validateEvent, validateAnchor } from '../contracts/validate.mjs'
import { resolveSelection } from '../reading/resolver.mjs'
import { createResolver } from '../knowledge/knowledge-resolver.mjs'
import { usages } from '../knowledge/seven.mjs'
import { events, syntheticVerifiedAliases as aliases } from '../knowledge/synthetic-legacy.mjs'
import { scoreEvents } from '../../../eval/score.mjs'

// Fixed engineering annotations for the authorized development texts.
// No case ID, title, gold target, expansion or expected status participates in routing.
const cues = [
  ['ある','a-general'], ['ことがある','a-verb',['ことがある']],
  ['中','b-general'], ['中','b-suffix',null,/^中$/],
  ['かけた','c-kana'], ['かける','c-kana'],
  ['そうだ','d-heard',['そうだ'],/によると/],
  ['そうだ','d-seems',['そうだ'],/降りそうだ/],
  ['ようになった','e-change',['ようになった']],
  ['ようにしている','e-effort',['ようにしている']],
  ['風邪を引いて','f-cold'], ['てしまった','f-finish',['てしまった']],
  ['読めば読むほど','g-wave',['ば','ほど']], ['考えれば考えるほど','g-wave',['ば','ほど']]
]
function permitted(s) {
  validateSnapshot(s)
  if (!s.rights.basis || !s.rights.uses.includes('offline-eval')) throw Error('offline-eval denied')
  return s
}

export function route(snapshot, raw) {
  permitted(snapshot)
  const { articleId, articleVersion, paragraphs } = snapshot
  const ref = { articleId, articleVersion }
  const occurrences = []
  paragraphs.forEach((text,p) => {
    const locate = quote => {
      const start = text.indexOf(quote)
      return { p, start, end:start + quote.length, quote }
    }
    for (const [surface,key,marks,condition] of cues) {
      if (!text.includes(surface) || (condition && !condition.test(text))) continue
      occurrences.push({ occurrenceId: String(occurrences.length), label: surface,
        kind: marks ? 'grammar' : key === 'f-cold' ? 'phrase' : 'word',
        scope: [locate(surface)], ...(marks && { anchors:marks.map(locate) }),
        legacyAlias: aliases.find(a => a.legacyKey === key) })
    }
  })
  const result = resolveSelection(snapshot, { ...ref, occurrences }, { ...ref, raw, mode:'grammar' })
  if (result.status !== 'matched') return { result, snapshot }
  validateAnchor(result.anchor, snapshot)
  const a = result.primary.legacyAlias
  const legacy = events.find(e => e.namespace === a.namespace && e.legacyKey === a.legacyKey && e.mappingVersion === a.mappingVersion)
  const [projection] = createResolver({ aliases, targets:usages.map(u => u.target), snapshots:[snapshot] })([{ ...legacy, anchor:result.anchor }])
  return { result, projection, snapshot }
}

export function predict({ caseId, snapshot, raw }) {
  const { result, projection } = route(snapshot, raw)
  if (result.status === 'ambiguous' || projection?.resolution === 'pending') return { caseId, status:'ambiguous' }
  if (result.status === 'unavailable') return { caseId, status:'refused' }
  if (projection?.resolution !== 'verified' || !isDeepStrictEqual(projection.target,result.primary.target))
    return { caseId, status:'error' }
  return { caseId, status:'matched', target:projection.target, anchor:result.anchor }
}

// Keep the same chronological tie break as 04 for applications. Reuse the
// original exposure on retransmission. Never infer complete history by default.
export function evaluate(rows, snapshots, complete = false) {
  const seen = new Set(), ids = new Map(), scored = [], withheld = []
  const ordered = [...rows].sort((a,b) => a.event.occurredAtMs - b.event.occurredAtMs ||
    (a.event.eventId < b.event.eventId ? -1 : a.event.eventId > b.event.eventId ? 1 : 0))
  for (const row of ordered) {
    const { event:e } = row
    const snapshot = permitted(snapshots.find(s => s.articleId === e.anchor?.articleId && s.articleVersion === e.anchor.articleVersion))
    validateEvent(e,snapshot)
    const id = JSON.stringify([e.ownerId,e.eventId])
    if (ids.has(id)) {
      const previous = ids.get(id)
      if (!isDeepStrictEqual(previous.row,row)) throw Error('event conflict')
      if (!previous.blocked) scored.push(previous.item)
      continue
    }
    const item = { event:e, snapshot }
    if (e.evidence.kind === 'application') {
      const key = JSON.stringify([e.ownerId,e.target.usageId,snapshot.materialFamilyId])
      item.priorFamilyExposure = seen.has(key) ? 'yes' : complete === true ? 'no' : 'unknown'
      seen.add(key)
    }
    const blocked = Object.hasOwn(row,'guessed') && row.guessed !== 'no'
    ids.set(id,{ row, item, blocked })
    if (blocked) withheld.push(item)
    else scored.push(item)
  }
  return { scored, withheld, totals:scoreEvents(scored) }
}
