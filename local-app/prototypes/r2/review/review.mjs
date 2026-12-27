import { isDeepStrictEqual as equal } from 'node:util'
import { fields, integer, key, requireThat, seenKeys, snapshotIndex, validateEvent, validateUsage } from './contracts.mjs'

export const DAY = 86_400_000
export const defaults = Object.freeze({
  policyVersion: 1, timeZone: 'Asia/Shanghai', cooldownMs: DAY
})

function policy(config) {
  const p = { ...defaults, ...config }
  fields(p, ['policyVersion', 'timeZone', 'cooldownMs'])
  integer(p.policyVersion, 1)
  integer(p.cooldownMs)
  requireThat(typeof p.timeZone === 'string' && p.timeZone.length, 'invalid zone')
  new Intl.DateTimeFormat('en', { timeZone: p.timeZone })
  return p
}

// Make exposure sticky at submission. Opening a reference later does not revise the event.
export function translationAt(submittedAtMs, reveals) {
  integer(submittedAtMs)
  if (reveals == null) return 'unknown'
  reveals.forEach(v => integer(v))
  return reveals.some(v => v <= submittedAtMs) ? 'yes' : 'no'
}

// One account per replay. Sidecar metadata must never be added to a wire StudyEvent.
function canonical(rows, ownerId, catalog, index, p) {
  const ids = new Map(), attempts = new Set(), channels = new Map()
  for (const row of rows) {
    fields(row, ['event'], ['expectedRevision', 'guessed'])
    const { event: e } = row
    const snapshot = validateEvent(e, index, catalog, p.policyVersion)
    requireThat(e.ownerId === ownerId, 'owner mismatch')
    if ('guessed' in row) requireThat(['yes', 'no', 'unknown'].includes(row.guessed), 'invalid guess')
    if (e.evidence.kind === 'memory') integer(row.expectedRevision)
    else requireThat(!('expectedRevision' in row), 'application cannot schedule')
    const id = key(ownerId, e.eventId)
    if (ids.has(id)) {
      requireThat(equal(ids.get(id).row, row), 'event conflict')
      continue
    }
    const channel = key(ownerId, e.attemptId)
    const kind = e.evidence.kind
    requireThat(!channels.has(channel) || channels.get(channel) === kind, 'attempt channel conflict')
    const attempt = key(ownerId, e.attemptId, e.target.usageId, kind)
    requireThat(!attempts.has(attempt), 'attempt conflict')
    channels.set(channel, kind)
    attempts.add(attempt)
    ids.set(id, { row, snapshot })
  }
  // Use one ordering tuple for every pair. Comparing revisions only within
  // a usage and IDs otherwise would create cycles for interleaved usages.
  return [...ids.values()].sort(({ row: a }, { row: b }) =>
    a.event.occurredAtMs - b.event.occurredAtMs ||
    (a.expectedRevision ?? -1) - (b.expectedRevision ?? -1) ||
    compareId(a.event.eventId, b.event.eventId))
}

function compareId(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function exclusion(row) {
  const { kind, exposure } = row.event.evidence
  for (const k of seenKeys) {
    if (kind === 'memory' && k === 'repeat') continue
    if (exposure[k] === 'yes') return k
    if (exposure[k] === 'unknown') return 'unknown:' + k
  }
  if (row.guessed === 'yes') return 'guess'
  if (row.guessed === 'unknown') return 'unknown:guess'
  return null
}

// schedule is a pure injected adapter: (previousCard, ApplyMemory) => {dueMs, ...}.
// No writes or external callbacks with side effects are permitted during a rebuild.
export function replay({ ownerId, usages, snapshots = [], rows, config, schedule }) {
  const p = policy(config), catalog = new Map()
  for (const u of usages) {
    validateUsage(u)
    requireThat(!catalog.has(u.usageId), 'duplicate usage')
    catalog.set(u.usageId, u)
  }
  const ordered = canonical(rows, ownerId, catalog, snapshotIndex(snapshots), p)
  const targets = new Map(), audit = [], seen = new Set()
  for (const { row, snapshot } of ordered) {
    const { event: e } = row
    const { usageId } = e.target
    const state = targets.get(usageId) ?? {
      target: structuredClone(e.target), memory: [], application: [],
      card: null, revision: 0, recommendAfterMs: 0
    }
    targets.set(usageId, state)
    const { eventId, occurredAtMs, evidence } = e
    let reason = exclusion(row)
    if (evidence.kind === 'application') {
      // Reopening the same material under a new article version is still exposure.
      if (snapshot) {
        const fingerprint = key(ownerId, usageId, snapshot.materialFamilyId)
        if (seen.has(fingerprint)) reason ??= 'repeat'
        seen.add(fingerprint)
      }
      if (evidence.verdict === 'unknown') reason ??= 'unknown:verdict'
      if (!reason) {
        state.application.push({ eventId, occurredAtMs, mode: evidence.mode, verdict: evidence.verdict })
        // Even a manual observation can move the next automatic suggestion.
        state.recommendAfterMs = occurredAtMs + p.cooldownMs
      }
    } else if (!reason) {
      requireThat(row.expectedRevision === state.revision, 'revision conflict')
      requireThat(typeof schedule === 'function', 'missing scheduler')
      const request = { event: e, expectedRevision: state.revision }
      const next = schedule(structuredClone(state.card), structuredClone(request))
      integer(next?.dueMs)
      requireThat(next.dueMs >= occurredAtMs, 'invalid due')
      state.card = structuredClone(next)
      state.revision++
      state.memory.push({ eventId, occurredAtMs, grade: evidence.grade })
    }
    audit.push({ eventId, result: reason ?? evidence.kind })
  }
  return { ownerId, policy: p, targets, audit }
}

export function mayRecommend(state, nowMs, channel) {
  integer(nowMs)
  if (channel === 'manual') return true
  if (channel === 'due-memory') return !!state?.card && state.card.dueMs <= nowMs
  requireThat(channel === 'auto-context', 'unknown channel')
  return nowMs >= (state?.recommendAfterMs ?? 0)
}

// Use an as-of replay (only events through nowMs). Never label application mastery.
export function memoryStatus(rebuilt, usageId, nowMs) {
  integer(nowMs)
  const s = rebuilt.targets.get(usageId)
  const rows = s?.memory ?? []
  if (!rows.length) return { short: false, stable: false, due: false, days: 0 }
  requireThat(rows.at(-1).occurredAtMs <= nowMs, 'future memory')
  const format = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: rebuilt.policy.timeZone
  })
  const days = new Set(rows.map(r => format.format(r.occurredAtMs))).size
  const span = rows.at(-1).occurredAtMs - rows[0].occurredAtMs
  const short = rows.length >= 3 && rows.slice(-3).every(r => r.grade >= 3)
  const due = s.card.dueMs <= nowMs
  return { short, stable: short && days >= 3 && span >= 7 * DAY && !due, due, days }
}
