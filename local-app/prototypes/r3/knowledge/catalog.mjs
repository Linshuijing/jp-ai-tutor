// Stable identities, separate from both the reading candidate and the learner's state.
// Import only the existing R2 identities and metadata. No examples enter the matcher.
import { usages } from '../../r2/knowledge/seven.mjs'

const descriptors = {
  A1: ['ある', 'existence'], A2: ['ある', 'indefinite-determiner'],
  A3: ['である', 'copula'],
  B1: ['中', 'inside'], B2: ['中', 'throughout-or-deadline'], B3: ['中', 'during'],
  C1: ['掛ける', 'hang'], C2: ['掛ける', 'telephone'], C3: ['掛ける', 'spend'],
  C4: ['掛ける', 'wear-glasses'], C5: ['欠ける', 'lack'],
  C6: ['かける', 'incomplete-action'], C7: ['欠ける', 'chip'],
  D1: ['そうだ', 'hearsay'], D2: ['そうだ', 'appearance'],
  E1: ['ようになる', 'acquired-ability'], E2: ['ようになる', 'habit-or-state-change'],
  E3: ['ようにする', 'deliberate-effort'],
  F1: ['風邪を引く', 'catch-cold'], F2: ['てしまう', 'unintended-result'],
  F3: ['てしまう', 'completion'], G1: ['ば…ほど', 'proportional-change'],
}

const source = 'local-app/prototypes/r2/knowledge/seven.mjs'
const inherited = usages.map(({target, reading, meaningZh, formation}) => {
  const [lemma, sense] = descriptors[target.usageId]
  return { target: {...target}, lemma, sense, reading, meaningZh, formation,
    source: source + '#' + target.usageId, reviewStatus: 'candidate' }
})

const experience = {
  target: { entryId: 'ta-koto-ga-aru.g', usageId: 'A4', usageVersion: 1 },
  lemma: 'たことがある', sense: 'past-experience', reading: 'たことがある',
  meaningZh: '曾有过某种经历', formation: '动词た形＋ことがある',
  source: 'local-app/prototypes/r3/knowledge/catalog.mjs#experience', reviewStatus: 'candidate',
}

export const registry = Object.freeze([...inherited, experience].map(u => {
  Object.freeze(u.target)
  return Object.freeze(u)
}))

// Only locally traceable node IDs and their standard references. Pending even
// for a singleton. A standard pointer here is not verification of an external DB.
const legacy = [
  ['492d1dccd0973f94', 'vocab', 'A1 A3', '3e73d866c969c91eefd2'],
  ['c8a7e7c0b13ecfb2', 'vocab', 'A2', '3e73d866c969c91eefd2'],
  ['41cd058aec41d2bd', 'vocab', 'B2', '80ff338700b0b8f79471'],
  ['103990d036d9bf70', 'vocab', 'B1', '80ff338700b0b8f79471'],
  ['f41dcaf03b3ee0d2', 'vocab', 'A3', '8cb8b02f0afc110c9c51'],
  ['a50041bf8bbd3ce2', 'grammar', 'A3'],
  ['6e37cc7e6ad787bb', 'vocab', 'D1', '551de6fe05ffe3368a24'],
  ['9e25e4c2e6e2390e', 'grammar', 'D1'],
  ['5a79aad440e97911', 'grammar', 'D2'],
  ['91bb10fcc353613f', 'grammar', 'E1 E2'],
  ['b854136ad50f3894', 'grammar', 'E3'],
]
export function legacyCrosswalk() {
  return legacy.map(([id, namespace, ids, standardRef]) => ({
    source: 'local-app/src/n2/sample.json#/nodes/' + id, standardRef,
    alias: { namespace, legacyKey: 'n2:' + id, mappingVersion: 1, state: 'pending',
      candidates: ids.split(' ').map(uid => registry.find(u => u.target.usageId === uid).target) },
  }))
}
