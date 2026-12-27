import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual as same } from 'node:util'
import { scoreMatching, scoreEvents } from '../../../eval/score.mjs'
import { replay } from '../review/review.mjs'
import { ownerId, schedule, start } from '../review/fixtures.mjs'
import { usages, snapshots as testOnly } from '../knowledge/seven.mjs'
import { route, predict, evaluate } from './eval-link.mjs'
import { response } from './event-link.mjs'

const corpus = readFileSync(new URL('../../../eval/dev-seven.jsonl',import.meta.url),'utf8').trim().split('\n').map(JSON.parse)
const snapshots = corpus.map(c => c.snapshot)
const targets = usages.map(u => u.target)
function link(id) {
  const {snapshot,raw} = corpus.find(c => c.caseId === id)
  return route(snapshot,raw)
}
const source = link('D07')
const review = rows => replay({ ownerId, snapshots, rows, usages:targets, schedule })

test('05 dev scoring measures raw outputs, including unresolved ID and scope mismatches', t => {
  const predictions = corpus.map(({caseId,snapshot,raw}) => predict({caseId,snapshot,raw}))
  const metrics = scoreMatching(corpus,predictions)
  const matched = predictions.filter(p => p.status === 'matched')
  const mismatch = matched.filter(p => !same(p.anchor.expanded,corpus.find(c=>c.caseId===p.caseId).gold.expanded))
  t.diagnostic(JSON.stringify({metrics,shapeMismatch:mismatch.map(p => p.caseId)}))
  assert.deepEqual([metrics.answerable,metrics.answered,metrics.correct,metrics.refused,metrics.clarified,metrics.errors],[14,5,0,1,1,0])
  assert.deepEqual(mismatch.map(p => p.caseId),['D13'])
  for (const p of matched) assert.ok(targets.some(u => same(p.target,u)))
})

test('offline-test rights and missing basis cannot silently allow offline-eval', () => {
  assert.throws(() => route(testOnly[0],[]),/denied/)
  assert.throws(() => route({...source.snapshot,rights:{uses:[],basis:null}},[]),/denied/)
})

test('04 and 05 distinguish repeated recall, retransmission and family reuse', t => {
  const a = response(source,'a',{ revision:0,exposure:{repeat:'yes'} })
  const b = response(source,'b',{at:start+1})
  const c = response(source,'c',{at:start+2})
  const d = response(link('D08'),'d',{at:start+3,verdict:'incorrect'})
  const rows = [c,d,b,a,structuredClone(b)]
  const r = review(rows)
  const {scored,totals} = evaluate(rows,snapshots,true)
  t.diagnostic(JSON.stringify(totals))
  assert.deepEqual(scored.map(x => x.priorFamilyExposure),[undefined,'no','no','yes','no'])
  assert.deepEqual(totals,{unique:4,duplicate:1,memory:1,eligible:2,correct:1,partial:0,accuracy:0.5})
  assert.deepEqual(r.audit.map(x => x.result),['memory','application','repeat','application'])
  assert.equal(r.targets.get('D2').revision,1)
})

test('only prior applications for this owner, usage and family count, even if assisted', () => {
  const a = response(source,'a',{exposure:{hint:'yes'}})
  const b = response(source,'b',{at:start+1})
  const other = structuredClone(b)
  other.event.ownerId = 'other'
  const different = response(link('D08'),'d',{at:start+2})
  const separate = response(link('D14'),'e',{at:start+3})
  const sameUsage = response(link('D13'),'f',{at:start+4})
  const rows = [a,b,other,different,separate,sameUsage]
  // Isolate the usage dimension without changing rights or any article text.
  const history = snapshots.map(s => s.articleId === different.event.anchor.articleId ?
    {...s,materialFamilyId:source.snapshot.materialFamilyId} : s)
  const {scored} = evaluate(rows,history,true)
  assert.deepEqual(scored.map(x => x.priorFamilyExposure),['no','yes','no','no','no','no'])
  const incomplete = evaluate([b,a],snapshots)
  assert.deepEqual(incomplete.scored.map(x => x.priorFamilyExposure),['unknown','yes'])
  assert.equal(incomplete.totals.eligible,0)
})

test('04/05 divergence: unknown history, guessed sidecar, partial and assisted memory', () => {
  const a = response(source,'a')
  assert.equal(review([a]).audit[0].result,'application')
  assert.equal(evaluate([a],snapshots).totals.eligible,0)
  const guess = {...a,guessed:'yes'}
  const filtered = evaluate([guess,response(source,'b',{at:start+1})],snapshots,true)
  assert.equal(review([guess]).audit[0].result,'guess')
  assert.equal(filtered.totals.eligible,0)
  assert.equal(scoreEvents(filtered.withheld).eligible,1)
  const partial = response(source,'p',{mode:'translation',verdict:'partial'})
  assert.equal(review([partial]).targets.get('D2').application.length,1)
  assert.equal(evaluate([partial],snapshots,true).totals.partial,1)
  const assisted = response(source,'m',{revision:0,exposure:{answer:'yes'}})
  assert.equal(review([assisted]).targets.get('D2').revision,0)
  assert.equal(evaluate([assisted],snapshots,true).totals.memory,1)
})
