import { resolveSelection } from '../reading/resolver.mjs'
import { span } from '../reading/seven.dev.mjs'
import { snapshots, usages } from '../knowledge/seven.mjs'
import { createResolver } from '../knowledge/knowledge-resolver.mjs'
import { events, anchoredEvents, pendingAliases, syntheticVerifiedAliases, syntheticDecisions } from '../knowledge/synthetic-legacy.mjs'
import { validateAlias, validateAnchor, validateSnapshot, validateUsage } from '../contracts/validate.mjs'

// Hand-authored inputs: article suffix, raw quote, teaching scope, legacy key,
// optional grammar marks. No target or expected expansion is read from usages.
export const inputs = [
  ['A1','ある','ある','a-verb'], ['A2','ある','ある','a-det'],
  ['A3','ありません','ではありません','a-verb',['ではありません']],
  ['B1','中','中','b-general'], ['B2','中','中','b-general'], ['B3','中','中','b-suffix'],
  ['C1','掛け','掛けた','c-hang'], ['C2','かけ','かけた','c-kana'],
  ['C3','かける','かける','c-kana'], ['C4','かけて','かけて','c-kana'],
  ['C5','欠けて','欠けている','c-lack'], ['C6','かけて','かけて','c-start',['かけて']],
  ['C7','欠けた','欠けた','c-lack'],
  ['D1','そう','雨だそうだ','d-heard',['そうだ']], ['D2','そう','降りそうだ','d-seems',['そうだ']],
  ['E1','ように','読めるようになった','e-change',['ようになった']],
  ['E2','ように','歩くようになった','e-change',['ようになった']],
  ['E3','ように','歩くようにしている','e-effort',['ようにしている']],
  ['F1','風邪を引いて','風邪を引いて','f-cold'],
  ['F1','しまった','てしまった','f-finish',['てしまった']],
  ['F3','しまった','でしまった','f-finish',['でしまった']],
  ['G1','ば','読めば読むほど','g-wave',['ば','ほど']]
]
const targets = usages.map(u => validateUsage(u.target))
export function read(input, { verified = false, rawQuote, version = 'v1', reviewed = false } = {}) {
  const [article, quote, , legacyKey, marks] = input
  const snapshot = validateSnapshot(snapshots.find(s => s.articleId === 'original-' + article))
  const locate = q => span(snapshot.paragraphs[0], q)
  const aliases = verified ? syntheticVerifiedAliases : pendingAliases
  const ref = { articleId: snapshot.articleId, articleVersion: version }
  const occurrences = inputs.filter(row => row[0] === article).map(([, , scope, key, anchors]) => ({
    occurrenceId: article + '/' + key, label: scope, scope: [locate(scope)],
    kind: anchors ? 'grammar' : key === 'f-cold' ? 'phrase' : 'word',
    ...(anchors && { anchors: anchors.map(locate) }),
    legacyAlias: validateAlias(aliases.find(a => a.legacyKey === key))
  }))
  const result = resolveSelection(snapshot, { ...ref, occurrences },
    { ...ref, raw: [locate(rawQuote ?? quote)], mode: marks ? 'grammar' : 'original' })
  if (result.status !== 'matched') return { snapshot, result }
  const anchor = validateAnchor(result.anchor, snapshot)
  const a = result.primary.legacyAlias
  const source = reviewed ? anchoredEvents : events
  const legacy = source.find(e => e.namespace === a.namespace && e.legacyKey === a.legacyKey &&
    e.mappingVersion === a.mappingVersion && (!reviewed || e.anchor.articleId === anchor.articleId))
  if (!legacy || a.legacyKey !== legacyKey) throw Error('unlinked legacy row')
  const project = createResolver({ aliases, targets, snapshots, decisions: reviewed ? syntheticDecisions : [] })
  const [projection] = project([{ ...legacy, anchor }])
  return { snapshot, result, projection }
}
