// SIMULATED counts, not outputs of a learner, model or production system.
import { compareFirstPass } from "./score.mjs";

export function synthetic(counts, generation) {
  const [failed, acceptedGood, rejectedGood, rejectedBad, cost] = counts;
  return Array.from({ length: 100 }, (_, i) => {
    const n = i - failed;
    const good = n < acceptedGood + rejectedGood;
    const reject = n >= acceptedGood && n < acceptedGood + rejectedGood + rejectedBad;
    const candidates = n < 0 ? [] : [{
      slot: 0, candidateId: generation + "-sim-c-" + i, humanValid: good,
      decision: reject ? "blind_reject" : "deliver"
    }];
    return { requestId: "sim-r-" + i, slots: 1, attempts: [
      { attemptIndex: 0, costUnits: i < cost - 100 ? 2 : 1, candidates }
    ] };
  });
}

export function simulate() {
  const arms = {
    G00: [6, 68, 0, 0, 100], G01: [6, 59, 9, 18, 147],
    G10: [10, 79, 0, 0, 110], G11: [10, 75, 4, 9, 155]
  };
  const paired = Object.entries(arms).map(([arm, counts]) => [arm, synthetic(counts, arm.slice(0, 2))]);
  return compareFirstPass(Object.fromEntries(paired));
}
