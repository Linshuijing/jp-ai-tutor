import { DAY, translationAt } from './review.mjs'

export const start = Date.parse('2026-01-01T01:00:00Z')
export const ownerId = 'offline-learner'
export const usage = (entryId, usageId) => ({ entryId, usageId, usageVersion: 1 })
export const A = usage('you-ni-naru', 'naru.habit')
export const B = usage('you-ni-suru', 'suru.effort')
export const C = usage('you-ni-naru', 'naru.ability')
export const usages = [A, B, C]
export const legacy = { namespace: 'r2-original', legacyKey: 'old-naru', mappingVersion: 1 }
export const aliases = [
  { ...legacy, state: 'pending', candidates: [A, C] },
  { ...legacy, legacyKey: 'old-suru', state: 'verified', target: B }
]

function sample(id, target, sentence, raw, expanded) {
  const ref = { articleId: id, articleVersion: 'v1' }
  const spans = parts => parts.map(([start, end, quote]) => ({ p: 0, start, end, quote }))
  return {
    target,
    snapshot: { ...ref, paragraphs: [sentence], materialFamilyId: id,
      rights: { uses: ['offline-evaluation'], basis: 'original' } },
    anchor: { ...ref, raw: spans(raw), expanded: spans(expanded) }
  }
}

// Seven groups. The contrast pair and the two overlapping targets each share a group.
export const groups = {
  'ある': [sample('book', usage('aru', 'aru.exist'), '机の上に本がある。',
    [[6, 8, 'ある']], [[6, 8, 'ある']])],
  '中': [sample('meeting', usage('chu', 'chu.during'), 'ただいま会議中です。',
    [[6, 7, '中']], [[4, 7, '会議中']])],
  'かける': [sample('phone', usage('kakeru', 'kakeru.phone'), '母に電話をかけた。',
    [[5, 7, 'かけ']], [[2, 8, '電話をかけた']])],
  'そうだ': [sample('weather', usage('souda', 'souda.hearsay'), '明日は雨だそうだ。',
    [[5, 7, 'そう']], [[5, 8, 'そうだ']])],
  'ようになる／ようにする': [
    sample('walking-change', A, '毎朝、公園を歩くようになった。',
      [[8, 11, 'ように']], [[6, 14, '歩くようになった']]),
    sample('walking-effort', B, '毎朝、公園を歩くようにしている。',
      [[8, 11, 'ように']], [[6, 15, '歩くようにしている']])
  ],
  '風邪を引いてしまった': [
    sample('cold', usage('kaze-wo-hiku', 'kaze.illness'), '風邪を引いてしまった。',
      [[3, 5, '引い']], [[0, 6, '風邪を引いて']]),
    sample('cold', usage('te-shimau', 'shimau.completion'), '風邪を引いてしまった。',
      [[6, 8, 'しま']], [[5, 10, 'てしまった']])
  ],
  '～ば～ほど': [sample('book-ratio', usage('ba-hodo', 'ba.proportion'), '📘読めば、読むほど面白い。',
    [[4, 5, 'ば']], [[2, 5, '読めば'], [6, 10, '読むほど']])]
}

const contexts = [
  ['breakfast', A, '転職してから朝食を食べるようになった。'],
  ['contrast', A, '寮に入ってから自炊するようになった。'],
  ['commute', A, '引っ越してから駅まで歩くようになった。'],
  ['library', B, '図書館では静かに話すようにしている。'],
  ['school', A, '入学してから毎週泳ぐようになった。'],
  ['radio', A, '毎朝ラジオを聞くようになった。'],
  ['shopping', A, '買い物の前にメモを書くようになった。'],
  ['newspaper', A, '就職してから新聞を読むようになった。'],
  ['payment', A, '最近はカードで払うようになった。'],
  ['ability', C, '練習の結果、泳げるようになった。'],
  ['recycling', A, '引っ越してからごみを分別するようになった。']
].map(([id, target, sentence]) => {
  const pos = sentence.indexOf('ように')
  return sample(id, target, sentence, [[pos, pos + 3, 'ように']],
    [[pos, sentence.length - 1, sentence.slice(pos, -1)]])
})
export const snapshots = contexts.map(c => c.snapshot)
export const clear = { demo: 'no', hint: 'no', translation: 'no', answer: 'no', repeat: 'no' }
function base(i, day, target) {
  return {
    schemaVersion: 1, ownerId, eventId: 'e' + String(i).padStart(2, '0'), attemptId: 'a' + i,
    target, occurredAtMs: start + Math.round(day * DAY), policyVersion: 1
  }
}
export function memory(i, day, grade, expectedRevision, mode = 'recall', target = A) {
  return { expectedRevision, event: { ...base(i, day, target),
    evidence: { kind: 'memory', mode, grade, exposure: { ...clear } } } }
}
export function app(i, day, id, exposure = {}, verdict = 'correct', mode = 'ai-reading') {
  const { target, anchor } = contexts.find(c => c.snapshot.articleId === id)
  return { event: { ...base(i, day, target), anchor,
    evidence: { kind: 'application', mode, verdict, exposure: { ...clear, ...exposure } } } }
}

// E02's distractor represents intentional effort. The wire verdict alone cannot prove that attribution.
export const schoolReveals = [start + 0.05 * DAY]
export const rows = [
  memory(1, 0, 3, 0, 'flash'),
  app(2, 0.01, 'breakfast', {}, 'incorrect'),
  app(3, 0.02, 'contrast', { hint: 'yes' }),
  app(4, 0.03, 'commute'), // manual application inside the auto-recommendation cooldown
  app(5, 0.04, 'library'),
  app(6, 0.05, 'school', { translation: 'yes' }, 'partial', 'translation'),
  app(7, 1.1, 'school', { translation: translationAt(start + 1.1 * DAY, schoolReveals) }),
  { ...app(8, 1.2, 'radio'), guessed: 'yes' },
  app(9, 1.3, 'shopping', { demo: 'yes' }),
  app(10, 2, 'newspaper'),
  app(11, 3, 'newspaper'), // same family even though client says repeat=no
  app(12, 4, 'payment'),
  app(13, 4.1, 'ability'),
  app(14, 9, 'recycling'),
  app(15, 9.1, 'contrast', Object.fromEntries(Object.keys(clear).map(k => [k, 'unknown']))),
  memory(16, 10, 1, 1)
]

// A deterministic test double. These delays are deliberately unrelated to FSRS.
export function schedule(previous, { event, expectedRevision }) {
  return {
    dueMs: event.occurredAtMs + (event.evidence.grade === 1 ? 60_000 : 600_000),
    grades: [...(previous?.grades ?? []), event.evidence.grade],
    revision: expectedRevision + 1
  }
}
export const fixture = { ownerId, rows, usages, snapshots, schedule }
