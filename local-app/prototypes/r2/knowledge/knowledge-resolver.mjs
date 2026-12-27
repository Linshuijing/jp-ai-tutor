// Pure offline projection. Only the caller's trusted registry supplies verified
// aliases, immutable article revisions and event-level review decisions.
import { isDeepStrictEqual as equal } from 'node:util'

function check(ok, message) {
  if (!ok) throw new Error(message)
}

const string = x => typeof x === 'string' && x.trim().length > 0 && x.isWellFormed()
const positive = n => Number.isSafeInteger(n) && n > 0
const tuple = (...parts) => JSON.stringify(parts)

function fields(obj, names) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    equal(Object.keys(obj).sort(), names.split(' ').sort()), 'Unexpected fields: ' + names)
}

function usageKey(t) {
  fields(t, 'entryId usageId usageVersion')
  check(string(t?.entryId) && string(t.usageId) && positive(t.usageVersion), 'Invalid usage')
  return tuple(t.entryId, t.usageId, t.usageVersion)
}

function legacyKey(a) {
  check(string(a?.namespace) && string(a.legacyKey) && positive(a.mappingVersion), 'Invalid alias identity')
  return tuple(a.namespace, a.legacyKey, a.mappingVersion)
}

function articleKey(a) {
  check(string(a?.articleId) && string(a.articleVersion), 'Invalid article identity')
  return tuple(a.articleId, a.articleVersion)
}

function eventKey(e) {
  check(string(e?.ownerId) && string(e.eventId), 'Invalid event identity')
  return tuple(e.ownerId, e.eventId)
}

function boundary(text, i) {
  return !(i > 0 && i < text.length &&
    /[\uD800-\uDBFF]/.test(text[i - 1]) && /[\uDC00-\uDFFF]/.test(text[i]))
}

function validateSpans(paragraphs, spans) {
  check(Array.isArray(spans) && spans.length, 'Empty spans')
  let last
  for (const s of spans) {
    check(Number.isSafeInteger(s?.p) && s.p >= 0 && s.p < paragraphs.length, 'Invalid paragraph')
    fields(s, 'p start end quote')
    const { p, start, end, quote } = s
    const text = paragraphs[p]
    check(Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
      start >= 0 && start < end && end <= text.length, 'Invalid span')
    check(boundary(text, start) && boundary(text, end), 'Split surrogate pair')
    check(text.slice(start, end) === quote, 'Quote mismatch')
    check(!last || last.p < p || (last.p === p && last.end <= start), 'Unordered or overlapping spans')
    last = s
  }
}

export function validateAnchor(anchor, snapshot) {
  fields(anchor, 'articleId articleVersion raw expanded')
  fields(snapshot, 'articleId articleVersion paragraphs materialFamilyId rights')
  fields(snapshot.rights, 'basis uses')
  const { uses, basis } = snapshot.rights
  check(string(snapshot.materialFamilyId) && Array.isArray(uses) && uses.every(string) &&
    (string(basis) || (basis === null && !uses.length)), 'Invalid snapshot metadata')
  check(articleKey(snapshot) === articleKey(anchor), 'Wrong article revision')
  const ps = snapshot.paragraphs
  check(Array.isArray(ps) && ps.length && ps.every(p => string(p) && !/[\r\n]/u.test(p)), 'Invalid paragraphs')
  validateSpans(ps, anchor.raw)
  validateSpans(ps, anchor.expanded)
  for (const raw of anchor.raw) {
    check(anchor.expanded.some(s => raw.p === s.p && raw.start < s.end && s.start < raw.end),
      'Unrelated expansion')
  }
  return anchor
}

function index(rows, key) {
  const result = new Map()
  for (const row of rows) {
    const id = key(row)
    check(!result.has(id), 'Duplicate registry identity: ' + id)
    result.set(id, row)
  }
  return result
}

export function createResolver(registry) {
  const { aliases, targets, snapshots = [], decisions = [] } = structuredClone(registry)
  const known = index(targets, usageKey)
  const articles = index(snapshots, articleKey)
  const mappings = index(aliases, legacyKey)
  const reviews = index(decisions, eventKey)
  const knownTarget = t => {
    const target = known.get(usageKey(t))
    check(target && equal(t, target), 'Unknown usage or version')
    return target
  }
  for (const a of aliases) {
    if (a.state === 'verified') {
      fields(a, 'namespace legacyKey mappingVersion state target')
      knownTarget(a.target)
    } else {
      check(a.state === 'pending' && !('target' in a) && Array.isArray(a.candidates), 'Invalid pending alias')
      fields(a, 'namespace legacyKey mappingVersion state candidates')
      index(a.candidates.map(knownTarget), t => t.usageId)
    }
  }
  for (const d of decisions) {
    const a = mappings.get(legacyKey(d))
    check(d.state === 'verified' && a?.state === 'pending' &&
      a.candidates.some(t => equal(t, d.target)), 'Review outside candidate set')
    validateAnchor(d.anchor, articles.get(articleKey(d.anchor)))
  }

  // Legacy rows do not yet have a trusted StudyEvent.target. Never spread a
  // schedule onto the candidates, even after resolving one historical event.
  function resolve(row) {
    const review = reviews.get(eventKey(row))
    const a = mappings.get(legacyKey(row))
    if (a?.state === 'verified') return { resolution: 'verified', target: a.target }
    if (!a) return { resolution: 'unresolved' }
    if (review && legacyKey(review) === legacyKey(row) && equal(row.anchor, review.anchor)) {
      return { resolution: 'event-only', target: review.target }
    }
    return { resolution: 'pending', candidates: a.candidates }
  }

  return function project(rows) {
    const seen = new Map()
    for (const row of rows) {
      const id = eventKey(row)
      if (seen.has(id)) check(equal(seen.get(id), row), 'Conflicting event payload')
      else seen.set(id, row)
    }
    return [...seen.keys()].sort().map(id => {
      const legacy = seen.get(id)
      return structuredClone({ legacy, ...resolve(legacy) })
    })
  }
}
