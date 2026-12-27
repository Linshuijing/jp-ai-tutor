import { isDeepStrictEqual as same } from "node:util";
import { check, integer, key, text, validateAnchor, validateCorpus, validateEvent, validateUsage } from "./contract.mjs";

export const ratio = (n, d) => d === 0 ? null : n / d;

export function scoreMatching(rows, predictions) {
  validateCorpus(rows);
  check(new Set(rows.map(row => row.split)).size <= 1, "mixed evaluation splits");
  const results = new Map(predictions.map(x => [x.caseId, x]));
  check(results.size === predictions.length, "duplicate prediction");
  let answerable = 0, answered = 0, correct = 0, strict = 0, errors = 0;
  let absent = 0, refused = 0, falsePositive = 0, ambiguous = 0, clarified = 0;
  for (const row of rows) {
    const result = results.get(row.caseId) ?? { status: "error" };
    results.delete(row.caseId);
    const { status } = result;
    check(["matched", "refused", "ambiguous", "error"].includes(status), "prediction status");
    if (status === "matched") {
      validateUsage(result.target);
      validateAnchor(result.anchor, row.snapshot);
      check(same(result.anchor.raw, row.raw), "raw changed");
    } else {
      check(!Object.hasOwn(result, "target") && !Object.hasOwn(result, "anchor"), "hidden match");
    }
    if (status === "error") errors++;
    const gold = row.gold;
    if (gold.status === "answerable") {
      answerable++;
      if (status === "matched") {
        answered++;
        if (same(result.target, gold.target)) {
          correct++;
          if (same(result.anchor.expanded, gold.expanded)) strict++;
        }
      }
    } else if (gold.status === "no_match") {
      absent++;
      if (status === "refused") refused++;
      if (status === "matched") falsePositive++;
    } else {
      ambiguous++;
      if (status === "ambiguous") clarified++;
    }
  }
  check(!results.size, "unexpected prediction");
  return {
    answerable, answered, correct, strict, absent, refused, falsePositive, ambiguous, clarified, errors,
    coverage: ratio(answered, answerable), answeredAccuracy: ratio(correct, answered),
    top1: ratio(correct, answerable), strictTop1: ratio(strict, answerable),
    refusalSuccess: ratio(refused, absent), falsePositiveRate: ratio(falsePositive, absent),
    ambiguityHandled: ratio(clarified, ambiguous), strictPass: ratio(strict + refused + clarified, rows.length)
  };
}

// Each manifest row is an initial request, even if no attempt completed.
// Attempts contain only finalized candidate decisions. Unresolved human labels block publication.
export function scoreGeneration(requests) {
  const ids = new Set(), candidates = new Set();
  let planned = 0, delivered = 0, valid = 0, complete = 0, retries = 0, cost = 0;
  let rejectedGood = 0, rejectedBad = 0;
  for (const { requestId, slots, attempts } of requests) {
    text(requestId);
    check(!ids.has(requestId), "duplicate request");
    ids.add(requestId);
    integer(slots, 1);
    planned += slots;
    const occupied = new Set();
    let successes = 0;
    check(Array.isArray(attempts), "attempts");
    retries += Math.max(0, attempts.length - 1);
    for (const [index, a] of attempts.entries()) {
      check(a.attemptIndex === index, "attempt sequence");
      integer(a.costUnits);
      cost += a.costUnits;
      integer(cost);
      for (const item of a.candidates) {
        text(item.candidateId);
        check(!candidates.has(item.candidateId), "duplicate candidate");
        candidates.add(item.candidateId);
        integer(item.slot);
        check(item.slot < slots, "slot");
        check(typeof item.humanValid === "boolean", "independent label pending");
        if (item.decision === "deliver") {
          check(!occupied.has(item.slot), "duplicate delivery");
          occupied.add(item.slot);
          delivered++;
          if (item.humanValid) successes++;
        } else if (item.decision === "blind_reject") {
          if (item.humanValid) rejectedGood++;
          else rejectedBad++;
        } else check(item.decision === "rule_reject", "decision");
      }
    }
    valid += successes;
    if (successes === slots) complete++;
  }
  return {
    requests: ids.size, planned, delivered, valid, complete, retries, cost, rejectedGood, rejectedBad,
    quality: ratio(valid, delivered), validPerRequest: ratio(valid, ids.size),
    slotYield: ratio(valid, planned), completeRate: ratio(complete, ids.size),
    costPerValid: ratio(cost, valid)
  };
}

// One stream per evaluation cohort. Family exposure is a separate evaluation annotation.
export function scoreEvents(rows) {
  const events = new Map(), attempts = new Set(), channels = new Map();
  let memory = 0, eligible = 0, correct = 0, partial = 0, duplicate = 0;
  for (const row of rows) {
    const e = validateEvent(row.event, row.snapshot);
    const ev = e.evidence;
    const id = key(e.ownerId, e.eventId);
    if (events.has(id)) {
      check(same(events.get(id), row), "event conflict");
      duplicate++;
      continue;
    }
    events.set(id, row);
    const channel = key(e.ownerId, e.attemptId);
    check(!channels.has(channel) || channels.get(channel) === ev.kind, "attempt channel");
    channels.set(channel, ev.kind);
    const attempt = key(e.ownerId, e.attemptId, e.target.usageId, ev.kind);
    check(!attempts.has(attempt), "attempt conflict");
    attempts.add(attempt);
    if (ev.kind === "memory") {
      memory++;
      continue;
    }
    check(["yes", "no", "unknown"].includes(row.priorFamilyExposure), "family exposure");
    if (!e.anchor || row.priorFamilyExposure !== "no" || Object.values(ev.exposure).some(x => x !== "no")
      || ev.verdict === "unknown") continue;
    if (ev.verdict === "partial") {
      partial++;
      continue;
    }
    eligible++;
    if (ev.verdict === "correct") correct++;
  }
  return { unique: events.size, duplicate, memory, eligible, correct, partial, accuracy: ratio(correct, eligible) };
}

// First pass only. A second attempt depends on rejection, so do not pair retry candidates.
// Within one constraint setting, blind review may reject but never rewrite a candidate.
export function compareFirstPass(arms) {
  const names = ["G00", "G01", "G10", "G11"];
  const manifest = arm => arm.map(r => key(r.requestId, r.slots)).sort();
  const expected = manifest(arms.G00);
  const scores = {};
  for (const name of names) {
    const rows = arms[name];
    check(same(expected, manifest(rows)), "request manifest mismatch");
    check(rows.every(r => r.attempts.length <= 1), "retries outside first pass");
    scores[name] = scoreGeneration(rows);
  }
  for (const prefix of ["G0", "G1"]) {
    const reviewed = new Map(arms[prefix + "1"].map(r => [r.requestId, r]));
    for (const r of arms[prefix + "0"]) {
      const items = r.attempts[0]?.candidates ?? [];
      const others = reviewed.get(r.requestId).attempts[0]?.candidates ?? [];
      const byId = new Map(others.map(item => [item.candidateId, item]));
      check(items.length === others.length, "unpaired candidates");
      for (const item of items) {
        const other = byId.get(item.candidateId);
        check(other && other.slot === item.slot && other.humanValid === item.humanValid,
          "candidate identity or independent label changed");
        check(item.decision !== "blind_reject" && (other.decision === item.decision ||
          (item.decision === "deliver" && other.decision === "blind_reject")), "invalid blind decision");
      }
    }
  }
  return scores;
}
