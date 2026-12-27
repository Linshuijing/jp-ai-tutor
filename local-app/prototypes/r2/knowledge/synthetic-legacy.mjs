// Synthetic stand-ins for the A-stage projection shape. None are real user
// keys, approval records or schedules. Titles are display labels only.
import { usages } from './seven.mjs'

const vocab = 'synthetic/vocab'
const grammar = 'synthetic/grammar'
const rows = [
  [vocab,'a-verb','ある','A1 A3'],
  [vocab,'a-det','ある','A2'],
  [vocab,'a-general','ある','A1 A2 A3'],
  [vocab,'b-duration','中','B2'],
  [vocab,'b-inside','中','B1'],
  [vocab,'b-general','中','B1 B2 B3'],
  [grammar,'b-suffix','〜中','B2 B3'],
  [grammar,'b-period','中','B2 B3'],
  [vocab,'c-kana','かける','C1 C2 C3 C4'],
  [vocab,'c-hang','掛ける','C1 C2 C3 C4'],
  [vocab,'c-lack','欠ける','C5 C7'],
  [grammar,'c-start','かける','C6'],
  [grammar,'c-start-alt','〜かける','C6'],
  [vocab,'d-aux','そうだ','D1'],
  [grammar,'d-heard','～そうだ（传闻）','D1'],
  [grammar,'d-seems','～そうだ（样态）','D2'],
  [grammar,'d-cn-seems','そうだ（样态）','D2'],
  [grammar,'d-cn-heard','そうだ（传闻）','D1'],
  [grammar,'d-ja-seems','そうだ（様態）','D2'],
  [grammar,'d-en-seems','〜そうだ（appearance）','D2'],
  [grammar,'d-en-heard','〜そうだ（hearsay）','D1'],
  [grammar,'e-change','～ようになる','E1 E2'],
  [grammar,'e-effort','～ようにする','E3'],
  [grammar,'e-change-wave','〜ようになる','E1 E2'],
  [grammar,'e-habit','ようにする（习惯化）','E3'],
  [grammar,'e-effort-wave','〜ようにする','E3'],
  [vocab,'e-polite-effort','~ようにします','E3'],
  [vocab,'e-polite-change','~ようになります','E1 E2'],
  [grammar,'e-progress','ようにしている','E3'],
  [vocab,'f-cold','風邪を引きます','F1'],
  [grammar,'f-finish','てしまう','F2 F3'],
  [grammar,'f-contract','〜てしまう / 〜ちゃう','F2 F3'],
  [vocab,'g-text','~ば~ほど','G1'],
  [grammar,'g-cn','ば～ほど','G1'],
  [grammar,'g-wave','〜ば〜ほど','G1'],
]

const byUsage = new Map(usages.map(u => [u.target.usageId, u]))
const identity = ([namespace, legacyKey]) => ({ namespace, legacyKey, mappingVersion: 1 })
export const pendingAliases = rows.map(row => ({
  ...identity(row), state: 'pending',
  candidates: row[3].split(' ').map(id => byUsage.get(id).target),
}))

// Explicit independent fake review ledger. Never infer approval from count,
// spelling, a candidate's confidence, or a user-supplied event.
const syntheticVerified = new Map([
  ['a-det','A2'], ['b-duration','B2'], ['b-inside','B1'],
  ['c-start','C6'], ['c-start-alt','C6'],
  ['d-aux','D1'], ['d-heard','D1'], ['d-seems','D2'],
  ['d-cn-seems','D2'], ['d-cn-heard','D1'], ['d-ja-seems','D2'],
  ['d-en-seems','D2'], ['d-en-heard','D1'],
  ['e-effort','E3'], ['e-habit','E3'], ['e-effort-wave','E3'],
  ['e-polite-effort','E3'], ['e-progress','E3'], ['f-cold','F1'],
  ['g-text','G1'], ['g-cn','G1'], ['g-wave','G1'],
])

export const syntheticVerifiedAliases = pendingAliases.map((a, i) => {
  const id = syntheticVerified.get(a.legacyKey)
  return id ? { ...identity(rows[i]), state: 'verified', target: byUsage.get(id).target } : a
})

export const events = [...rows, [vocab,'orphan','ある']].map((row, i) => ({
  ...identity(row), title: row[2], ownerId: 'synthetic-learner', eventId: 'old-' + row[1],
  schedule: { nextDueMs: 1700000000000 + i, revision: 5 },
}))

// Only a specific event with its exact quote and original expansion is reviewed.
export const syntheticDecisions = [
  ['a-verb','A1'], ['a-verb','A3'], ['b-general','B1'],
  ['b-general','B2'], ['e-change','E1'], ['e-change','E2'],
].map(([key,id]) => {
  const { anchor, target } = byUsage.get(id)
  return {
    ...identity(rows.find(r => r[1] === key)), ownerId: 'synthetic-learner',
    eventId: 'review-' + id, anchor, target, state: 'verified',
  }
})

export const anchoredEvents = syntheticDecisions.map(({ state, target, ...e }) => ({
  ...structuredClone(e), schedule: { nextDueMs: 1710000000000, revision: 3 },
}))
