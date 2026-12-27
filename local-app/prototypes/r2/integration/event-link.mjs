import { isDeepStrictEqual } from 'node:util'
import { validateEvent, validateApplyMemory } from '../contracts/validate.mjs'
import { replay } from '../review/review.mjs'
import { schedule, clear, start, ownerId } from '../review/fixtures.mjs'
import { snapshots, usages } from '../knowledge/seven.mjs'

// Only a fresh, synthetic response consumes an approved binding. No old score is reused.
export function response(link, id, { revision, grade = 3, exposure, guessed, at = start,
  mode = 'ai-reading', verdict = 'correct' } = {}) {
  const { snapshot, result, projection } = link
  if (result.status !== 'matched' || projection?.resolution !== 'verified' ||
    !isDeepStrictEqual(result.primary.target, projection.target) ||
    !isDeepStrictEqual(result.anchor, projection.legacy.anchor)) return null
  const flags = { ...clear, ...exposure }
  const evidence = revision === undefined
    ? { kind: 'application', mode, verdict, exposure: flags }
    : { kind: 'memory', mode: 'recall', grade, exposure: flags }
  const event = validateEvent({ schemaVersion: 1, ownerId, eventId: id, attemptId: 'try-' + id,
    target: projection.target, anchor: result.anchor, occurredAtMs: at, policyVersion: 1, evidence }, snapshot)
  const row = revision === undefined ? { event } : { event, expectedRevision: revision }
  if (guessed !== undefined) row.guessed = guessed
  return row
}

export function run(rows) {
  return replay({ ownerId, usages: usages.map(u => u.target), snapshots, rows,
    schedule(previous, request) {
      const a = request.event.anchor
      validateApplyMemory(request, snapshots.find(s => s.articleId === a.articleId && s.articleVersion === a.articleVersion))
      return schedule(previous, request)
    }
  })
}
