// Standalone evaluation adapter. No storage, scheduling or imports from sibling worktrees.
import { isDeepStrictEqual as same } from "node:util";

export function check(ok, message) {
  if (!ok) throw new TypeError(message);
}
export const key = (...values) => JSON.stringify(values);
export const text = s => check(typeof s === "string" && s.trim() && s.isWellFormed(), "invalid text");
export const integer = (n, min = 0) => check(Number.isSafeInteger(n) && n >= min, "invalid integer");
function shape(obj, keys) {
  check(obj && typeof obj === "object" && !Array.isArray(obj)
    && same(Object.keys(obj).sort(), keys.split(" ").sort()), "fields: " + keys);
}

export function validateUsage(u) {
  shape(u, "entryId usageId usageVersion");
  text(u.entryId);
  text(u.usageId);
  integer(u.usageVersion, 1);
  return u;
}

export function resolveAlias(ref, aliases) {
  shape(ref, "namespace legacyKey mappingVersion");
  text(ref.namespace);
  text(ref.legacyKey);
  integer(ref.mappingVersion, 1);
  const found = aliases.filter(a => Object.keys(ref).every(k => ref[k] === a[k]));
  check(found.length <= 1, "conflicting mapping");
  const a = found[0];
  if (!a) return { legacy: ref, target: null };
  if (a.state === "verified") {
    shape(a, "namespace legacyKey mappingVersion state target");
    return { legacy: ref, target: validateUsage(a.target) };
  }
  shape(a, "namespace legacyKey mappingVersion state candidates");
  check(a.state === "pending" && Array.isArray(a.candidates), "alias state");
  const ids = a.candidates.map(u => validateUsage(u).usageId);
  check(new Set(ids).size === ids.length, "duplicate candidate");
  return { legacy: ref, target: null };
}

export function validateSnapshot(s) {
  shape(s, "articleId articleVersion paragraphs materialFamilyId rights");
  [s.articleId, s.articleVersion, s.materialFamilyId].forEach(text);
  check(Array.isArray(s.paragraphs) && s.paragraphs.length, "paragraphs");
  for (const p of s.paragraphs) {
    text(p);
    check(!/[\r\n]/u.test(p), "line break");
  }
  shape(s.rights, "uses basis");
  check(Array.isArray(s.rights.uses), "uses");
  s.rights.uses.forEach(text);
  if (s.rights.basis !== null) text(s.rights.basis);
  else check(!s.rights.uses.length, "missing rights basis");
  return s;
}

function spans(list, s) {
  check(Array.isArray(list) && list.length, "empty spans");
  let prev;
  for (const part of list) {
    shape(part, "p start end quote");
    const { p, start, end, quote } = part;
    for (const n of [p, start, end]) integer(n);
    const paragraph = s.paragraphs[p];
    check(paragraph !== undefined && start < end && end <= paragraph.length, "range");
    const slice = paragraph.slice(start, end);
    check(slice.isWellFormed(), "split surrogate");
    check(slice === quote, "quote mismatch");
    check(!prev || p > prev.p || (p === prev.p && start >= prev.end), "overlap/order");
    prev = part;
  }
}

export function validateAnchor(a, s) {
  validateSnapshot(s);
  shape(a, "articleId articleVersion raw expanded");
  check(s.articleId === a.articleId && s.articleVersion === a.articleVersion, "stale article");
  spans(a.raw, s);
  spans(a.expanded, s);
  for (const r of a.raw) {
    check(a.expanded.some(x => x.p === r.p && x.start < r.end && r.start < x.end), "unrelated");
  }
  return a;
}

export function anchorOf(row, expanded = row.gold.expanded) {
  const { articleId, articleVersion } = row.snapshot;
  return validateAnchor({ articleId, articleVersion, raw: row.raw, expanded }, row.snapshot);
}

// Register derived materials under the source family. A split manifest cannot detect
// unregistered paraphrases. Exact repeated text is checked even under a different ID.
export function validateCorpus(rows) {
  const ids = new Set(), owners = new Map(), articles = new Map(), revisions = new Map();
  for (const row of rows) {
    const { split, caseId, gold } = row;
    text(caseId);
    check(!ids.has(caseId), "duplicate case");
    ids.add(caseId);
    check(["dev", "regression", "blind", "transfer_holdout"].includes(split), "split");
    const s = validateSnapshot(row.snapshot);
    check(s.rights.uses.includes("offline-eval"), "no offline-eval permission");
    for (const id of [key("family", s.materialFamilyId), key("text", s.paragraphs)]) {
      check(!owners.has(id) || owners.get(id) === split, "split leakage");
      owners.set(id, split);
    }
    check(!articles.has(s.articleId) || articles.get(s.articleId) === s.materialFamilyId, "family conflict");
    articles.set(s.articleId, s.materialFamilyId);
    const version = key(s.articleId, s.articleVersion);
    check(!revisions.has(version) || same(revisions.get(version), s.paragraphs), "snapshot conflict");
    revisions.set(version, s.paragraphs);
    spans(row.raw, s);
    if (gold.status === "answerable") {
      shape(gold, "status target expanded");
      validateUsage(gold.target);
      anchorOf(row);
    } else {
      shape(gold, "status");
      check(["no_match", "ambiguous"].includes(gold.status), "gold status");
    }
  }
  return rows;
}

// Necessary conditions only. Matching markers never proves grammatical correctness.
export function targetGate(expected, reported, quote = "") {
  validateUsage(expected);
  validateUsage(reported);
  if (!same(expected, reported)) return "wrong_usage";
  // Only this fixture defines a structural rule. No free-text semantic grading.
  const markers = expected.usageId === "ba-hodo.degree" ? ["ば", "ほど"] : [];
  let cursor = 0;
  for (const marker of markers) {
    text(marker);
    const pos = quote.indexOf(marker, cursor);
    if (pos < 0) return "missing_or_unordered_marker";
    cursor = pos + marker.length;
  }
  return "needs_review";
}

export function validateEvent(e, snapshot) {
  const anchored = Object.hasOwn(e, "anchor");
  shape(e, "schemaVersion ownerId eventId attemptId target occurredAtMs policyVersion evidence" + (anchored ? " anchor" : ""));
  check(e.schemaVersion === 1, "schema version");
  [e.ownerId, e.eventId, e.attemptId].forEach(text);
  integer(e.occurredAtMs);
  integer(e.policyVersion, 1);
  validateUsage(e.target);
  if (anchored) validateAnchor(e.anchor, snapshot);
  const ev = e.evidence;
  if (ev.kind === "application") {
    shape(ev, "kind mode exposure verdict");
    check(["ai-reading", "translation"].includes(ev.mode)
      && ["correct", "incorrect", "partial", "unknown"].includes(ev.verdict), "application");
  } else {
    shape(ev, "kind mode exposure grade");
    check(ev.kind === "memory" && ["flash", "recall"].includes(ev.mode)
      && [1, 2, 3, 4].includes(ev.grade), "memory");
  }
  shape(ev.exposure, "demo hint translation answer repeat");
  for (const flag of Object.values(ev.exposure)) check(["yes", "no", "unknown"].includes(flag), "exposure");
  return e;
}

export function validateApplyMemory(request, snapshot) {
  shape(request, "event expectedRevision");
  integer(request.expectedRevision);
  const ev = validateEvent(request.event, snapshot).evidence;
  check(ev.kind === "memory", "wrong channel");
  for (const k of ["demo", "hint", "translation", "answer"]) check(ev.exposure[k] === "no", "assisted");
  return request;
}
