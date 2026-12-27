import { isDeepStrictEqual } from "node:util"

function check(ok, message) {
  if (!ok) throw new TypeError(message)
}
function fields(obj, required, optional = []) {
  check(obj && typeof obj === "object" && !Array.isArray(obj), "object required")
  for (const k of required) check(Object.hasOwn(obj, k), "missing " + k)
  for (const k of Object.keys(obj)) check(required.includes(k) || optional.includes(k), "unexpected " + k)
}
function text(s) {
  check(typeof s === "string" && s.trim() && s.isWellFormed(), "invalid text")
}
function integer(n, min = 0) {
  check(Number.isSafeInteger(n) && n >= min, "invalid integer")
}
function list(xs, min = 0) {
  check(Array.isArray(xs) && xs.length >= min, "invalid list")
}
function one(value, choices) {
  check(choices.includes(value), "invalid enum")
}
const articleKeys = ["articleId", "articleVersion"]
export function validateSnapshot(s) {
  fields(s, [...articleKeys, "paragraphs", "materialFamilyId", "rights"])
  text(s.articleId)
  text(s.articleVersion)
  text(s.materialFamilyId)
  list(s.paragraphs, 1)
  for (const p of s.paragraphs) {
    text(p)
    check(!/[\r\n]/u.test(p), "paragraph contains line break")
  }
  const r = s.rights
  fields(r, ["uses", "basis"])
  list(r.uses)
  for (const use of r.uses) text(use)
  if (r.basis === null) check(!r.uses.length, "uses require basis")
  else text(r.basis)
  return s
}

function spanIn(span, snapshot) {
  fields(span, ["p", "start", "end", "quote"])
  const { p, start, end, quote } = span
  for (const n of [p, start, end]) integer(n)
  const paragraph = snapshot.paragraphs[p]
  check(paragraph !== undefined && start < end && end <= paragraph.length, "span outside paragraph")
  const slice = paragraph.slice(start, end)
  check(slice.isWellFormed(), "split surrogate")
  check(slice === quote, "quote mismatch")
}

export function toArticleSpan(span, snapshot) {
  validateSnapshot(snapshot)
  spanIn(span, snapshot)
  const offset = snapshot.paragraphs.slice(0, span.p).reduce((n, p) => n + p.length + 2, 0)
  return { start: offset + span.start, end: offset + span.end, quote: span.quote }
}

export function validateAnchor(a, snapshot) {
  validateSnapshot(snapshot)
  fields(a, [...articleKeys, "raw", "expanded"])
  for (const k of articleKeys) check(a[k] === snapshot[k], "snapshot mismatch")
  for (const spans of [a.raw, a.expanded]) {
    list(spans, 1)
    let prev
    for (const span of spans) {
      spanIn(span, snapshot)
      check(!prev || span.p > prev.p || (span.p === prev.p && span.start >= prev.end), "span order or overlap")
      prev = span
    }
  }
  for (const r of a.raw) {
    check(a.expanded.some(x => x.p === r.p && x.start < r.end && r.start < x.end), "unrelated selection")
  }
  return a
}

export function validateUsage(u) {
  fields(u, ["entryId", "usageId", "usageVersion"])
  text(u.entryId)
  text(u.usageId)
  integer(u.usageVersion, 1)
  return u
}

export function validateAlias(a) {
  const pending = a?.state === "pending"
  fields(a, ["namespace", "legacyKey", "mappingVersion", "state", pending ? "candidates" : "target"])
  text(a.namespace)
  text(a.legacyKey)
  integer(a.mappingVersion, 1)
  one(a.state, ["verified", "pending"])
  if (pending) {
    list(a.candidates)
    const seen = new Set()
    for (const u of a.candidates) {
      validateUsage(u)
      check(!seen.has(u.usageId), "duplicate candidate")
      seen.add(u.usageId)
    }
  } else validateUsage(a.target)
  return a
}

const exposureKeys = ["demo", "hint", "translation", "answer", "repeat"]
export function validateEvent(e, snapshot) {
  fields(e, ["schemaVersion", "ownerId", "eventId", "attemptId", "target", "occurredAtMs", "policyVersion", "evidence"], ["anchor"])
  check(e.schemaVersion === 1, "schema version")
  for (const k of ["ownerId", "eventId", "attemptId"]) text(e[k])
  validateUsage(e.target)
  integer(e.occurredAtMs)
  integer(e.policyVersion, 1)
  if (Object.hasOwn(e, "anchor")) validateAnchor(e.anchor, snapshot)
  const ev = e.evidence
  const memory = ev?.kind === "memory"
  fields(ev, ["kind", "mode", "exposure", memory ? "grade" : "verdict"])
  one(ev.kind, ["application", "memory"])
  fields(ev.exposure, exposureKeys)
  for (const k of exposureKeys) one(ev.exposure[k], ["yes", "no", "unknown"])
  if (memory) {
    one(ev.mode, ["flash", "recall"])
    one(ev.grade, [1, 2, 3, 4])
  } else {
    one(ev.mode, ["ai-reading", "translation"])
    one(ev.verdict, ["correct", "incorrect", "partial", "unknown"])
  }
  return e
}

export function validateApplyMemory(request, snapshot) {
  fields(request, ["event", "expectedRevision"])
  validateEvent(request.event, snapshot)
  integer(request.expectedRevision)
  const ev = request.event.evidence
  check(ev.kind === "memory", "application cannot schedule")
  for (const k of ["demo", "hint", "translation", "answer"])
    check(ev.exposure[k] === "no", "independent recall required")
  return request
}

// Offline conformance model only. No scheduling, persistence or authentication.
export function createRegistry() {
  const channels = new Map(), snapshots = new Map(), ids = new Map(), attempts = new Map(), revisions = new Map()
  const key = (...xs) => JSON.stringify(xs)
  function register(s) {
    validateSnapshot(s)
    const k = key(s.articleId, s.articleVersion)
    const old = snapshots.get(k)
    if (old) check(isDeepStrictEqual(old.paragraphs, s.paragraphs) &&
      old.materialFamilyId === s.materialFamilyId, "snapshot conflict")
    snapshots.set(k, structuredClone(s))
    return s
  }
  function accept(owner, event, request) {
    const a = event?.anchor
    const snapshot = a && snapshots.get(key(a.articleId, a.articleVersion))
    if (request) validateApplyMemory(request, snapshot)
    else validateEvent(event, snapshot)
    check(event.ownerId === owner, "owner mismatch")
    check(!!request === (event.evidence.kind === "memory"), "wrong channel")
    const session = key(owner, event.attemptId)
    check(!channels.has(session) || channels.get(session) === event.evidence.kind, "attempt channel conflict")
    const id = key(owner, event.eventId)
    const attempt = key(owner, event.attemptId, event.target.usageId, event.evidence.kind)
    const prior = ids.get(id)
    if (prior) {
      check(isDeepStrictEqual(prior, event), "event conflict")
      return "duplicate"
    }
    check(!attempts.has(attempt), "attempt conflict")
    if (request) {
      const target = key(owner, event.target.usageId)
      const revision = revisions.get(target) ?? 0
      check(request.expectedRevision === revision, "revision conflict")
      revisions.set(target, revision + 1)
    }
    ids.set(id, structuredClone(event))
    channels.set(session, event.evidence.kind)
    attempts.set(attempt, id)
    return "accepted"
  }
  return {
    register,
    application: (owner, event) => accept(owner, event),
    memory: (owner, request) => accept(owner, request?.event, request),
    revision: (owner, usageId) => revisions.get(key(owner, usageId)) ?? 0
  }
}
