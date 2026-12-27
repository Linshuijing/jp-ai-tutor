// Standalone checks for the R2 wire shapes. No repository imports.
import { isDeepStrictEqual } from 'node:util'

export function requireThat(ok, reason) {
  if (!ok) throw new TypeError(reason)
}
export const key = (...parts) => JSON.stringify(parts)
export const integer = (n, min = 0) =>
  requireThat(Number.isSafeInteger(n) && n >= min, 'invalid integer')
export const text = s => requireThat(typeof s === 'string' && s.trim() && s.isWellFormed(), 'invalid text')
export function fields(object, required, optional = []) {
  requireThat(object && typeof object === 'object' && !Array.isArray(object) &&
    required.every(k => Object.hasOwn(object, k)) &&
    Object.keys(object).every(k => required.includes(k) || optional.includes(k)), 'invalid fields')
}

export function validateUsage(u) {
  fields(u, ['entryId', 'usageId', 'usageVersion'])
  text(u.entryId)
  text(u.usageId)
  integer(u.usageVersion, 1)
}

export function resolveLegacy(ref, aliases) {
  const { namespace, legacyKey, mappingVersion } = ref
  text(namespace)
  text(legacyKey)
  integer(mappingVersion, 1)
  const hits = aliases.filter(a => a.namespace === namespace &&
    a.legacyKey === legacyKey && a.mappingVersion === mappingVersion)
  requireThat(hits.length <= 1, 'alias conflict')
  const a = hits[0]
  const retained = { namespace, legacyKey, mappingVersion }
  if (!a) return { retained }
  const common = ['namespace', 'legacyKey', 'mappingVersion', 'state']
  if (a.state === 'verified') {
    fields(a, [...common, 'target'])
    validateUsage(a.target)
    return { retained, target: structuredClone(a.target) }
  }
  fields(a, [...common, 'candidates'])
  requireThat(a.state === 'pending' && Array.isArray(a.candidates), 'invalid alias')
  a.candidates.forEach(validateUsage)
  requireThat(new Set(a.candidates.map(u => u.usageId)).size === a.candidates.length, 'duplicate candidate')
  return { retained }
}

export function snapshotIndex(snapshots) {
  const index = new Map()
  for (const s of snapshots) {
    fields(s, ['articleId', 'articleVersion', 'materialFamilyId', 'paragraphs', 'rights'])
    for (const v of [s.articleId, s.articleVersion, s.materialFamilyId]) text(v)
    requireThat(Array.isArray(s.paragraphs) && s.paragraphs.length, 'empty article')
    for (const p of s.paragraphs) {
      text(p)
      requireThat(!/[\r\n]/u.test(p), 'paragraph break')
    }
    fields(s.rights, ['uses', 'basis'])
    requireThat(Array.isArray(s.rights.uses), 'invalid rights')
    s.rights.uses.forEach(text)
    if (s.rights.basis !== null) text(s.rights.basis)
    else requireThat(!s.rights.uses.length, 'missing rights basis')
    const id = key(s.articleId, s.articleVersion)
    requireThat(!index.has(id) || isDeepStrictEqual(index.get(id), s), 'snapshot conflict')
    index.set(id, structuredClone(s))
  }
  return index
}

export function validateAnchor(a, index) {
  fields(a, ['articleId', 'articleVersion', 'raw', 'expanded'])
  const s = index.get(key(a.articleId, a.articleVersion))
  requireThat(s, 'unknown article version')
  for (const spans of [a.raw, a.expanded]) {
    requireThat(Array.isArray(spans) && spans.length, 'empty spans')
    let last
    for (const span of spans) {
      fields(span, ['p', 'start', 'end', 'quote'])
      const { p, start, end, quote } = span
      for (const n of [p, start, end]) integer(n)
      const para = s.paragraphs[p]
      requireThat(para && start < end && end <= para.length, 'span bounds')
      const slice = para.slice(start, end)
      requireThat(slice.isWellFormed(), 'split surrogate')
      requireThat(slice === quote, 'quote mismatch')
      requireThat(!last || p > last.p || (p === last.p && start >= last.end), 'span order')
      last = span
    }
  }
  for (const r of a.raw) requireThat(a.expanded.some(x =>
    x.p === r.p && x.start < r.end && r.start < x.end), 'unrelated selection')
  return s
}

export const seenKeys = ['demo', 'hint', 'translation', 'answer', 'repeat']
export function validateEvent(e, index, catalog, policyVersion) {
  fields(e, ['schemaVersion', 'ownerId', 'eventId', 'attemptId', 'target',
    'occurredAtMs', 'policyVersion', 'evidence'], ['anchor'])
  requireThat(e.schemaVersion === 1 && e.policyVersion === policyVersion, 'unsupported version')
  for (const v of [e.ownerId, e.eventId, e.attemptId]) text(v)
  integer(e.occurredAtMs)
  requireThat(Number.isFinite(new Date(e.occurredAtMs).getTime()), 'invalid timestamp')
  validateUsage(e.target)
  requireThat(isDeepStrictEqual(catalog.get(e.target.usageId), e.target), 'unknown usage version')
  const ev = e.evidence
  const memory = ev?.kind === 'memory'
  fields(ev, ['kind', 'mode', 'exposure', memory ? 'grade' : 'verdict'])
  fields(ev.exposure, seenKeys)
  for (const v of Object.values(ev.exposure))
    requireThat(['yes', 'no', 'unknown'].includes(v), 'invalid exposure')
  if (memory) {
    requireThat(['flash', 'recall'].includes(ev.mode) && [1, 2, 3, 4].includes(ev.grade), 'invalid memory')
  } else {
    requireThat(ev.kind === 'application' && ['ai-reading', 'translation'].includes(ev.mode) &&
      ['correct', 'incorrect', 'partial', 'unknown'].includes(ev.verdict), 'invalid application')
  }
  if (Object.hasOwn(e, 'anchor')) return validateAnchor(e.anchor, index)
}
