import test from 'node:test'
import assert from 'node:assert/strict'
import { createPipeline } from './pipeline.mjs'
import { publicInputs } from './public-dev.mjs'
import { predictAll, control } from './predict.mjs'
import { score } from './score.mjs'

const inputs = publicInputs()
const linked = inputs.find(x => x.raw[0].quote === 'ば読むほど')
function locate(text,quote) {
  const start = text.indexOf(quote)
  assert.ok(start >= 0)
  return {p:0,start,end:start+quote.length,quote}
}
const text = linked.snapshot.paragraphs[0]
const markers = ['ば','ほど'].map(q => locate(text,q))
const scope = [locate(text,'読めば読むほど')]
const candidate = {lemma:'ば…ほど',expanded:markers,markers,scope,signals:['mock-pair']}
const target = {entryId:'test-entry',usageId:'test-usage',usageVersion:1}
const verified = {status:'verified',target,basis:['synthetic-only']}
function mock(candidates=[candidate], status='matched', bindUsage=()=>verified) {
  return createPipeline({ analyze:()=>({status,candidates,reasons:['analysis-detail']}), bindUsage })
}

test('continuous source selection preserves two discrete highlights and full scope', () => {
  const p = mock()(linked)
  assert.equal(p.status,'matched')
  assert.deepEqual(p.raw,linked.raw)
  assert.deepEqual(p.expanded,markers)
  assert.deepEqual(p.markers,markers)
  assert.deepEqual(p.scope,scope)
  assert.deepEqual(p.target,target)
  assert.deepEqual(p.reasons,['analysis:matched','analysis-detail','0:verified','synthetic-only'])
})

test('expanded and marker semantics stay separate even if a provider returns a full scope', () => {
  const p = mock([{...candidate,expanded:scope}])(linked)
  assert.deepEqual(p.expanded,scope)
  assert.deepEqual(p.markers,markers)
  assert.notDeepEqual(p.raw,p.scope)
})

test('shared て keeps competitors even when only one has verified evidence', () => {
  const {snapshot} = inputs.find(x => x.snapshot.paragraphs.length === 2)
  const paragraph = snapshot.paragraphs[1]
  const at = q => ({...locate(paragraph,q),p:1})
  const pair = [['風邪を引く','風邪を引いて'],['てしまう','てしまった']].map(([lemma,q]) =>
    ({lemma,scope:[at(q)],expanded:[at(q)],markers:[],signals:[]}))
  const p = mock(pair,'matched',({candidate:c}) => c.lemma === pair[0].lemma ? verified :
    {status:'pending',basis:['needs-context']})({snapshot,raw:[at('て')]})
  assert.equal(p.status,'ambiguous')
  assert.equal(p.candidates.length,2)
  assert.ok(p.reasons.includes('needs-context') && p.reasons.includes('competing-candidates'))
  assert.ok(!('target' in p))
})

test('one verified alternative cannot override upstream ambiguity or refusal', () => {
  for (const status of ['ambiguous','refused']) {
    const p = mock([candidate],status)(linked)
    assert.equal(p.status,status)
    assert.ok(!('target' in p))
  }
  assert.equal(mock([],'refused')(linked).status,'refused')
})

test('no title inference or unverified target leakage', () => {
  for (const status of ['pending','unknown']) {
    const p = mock([candidate],'matched',()=>({status,basis:['no-evidence']}))(linked)
    assert.equal(p.status,status === 'pending' ? 'ambiguous':'refused')
    assert.ok(!('target' in p))
    assert.throws(()=>mock([candidate],'matched',()=>({...verified,status}))(linked),/unverified/)
  }
  assert.throws(()=>mock([candidate],'matched',()=>({...verified,basis:[]}))(linked),/basis/)
})

test('upstream version drift or changing pinned text fails closed', () => {
  const predict = mock()
  predict(linked)
  const altered = structuredClone(linked)
  altered.snapshot.paragraphs[0] += '。'
  assert.throws(()=>predict(altered),/snapshot conflict/)
  assert.throws(()=>mock([{...candidate,articleVersion:'old'}])(linked),/stale/)
  assert.throws(()=>mock([candidate],'matched',()=>({...verified,articleId:'other'}))(linked),/stale/)
})

test('quotes, order, scope, coordinates and Unicode boundaries validated', () => {
  for (const patch of [
    {markers:[...markers].reverse()}, {markers:[markers[0],markers[0]]},
    {expanded:[]}, {scope:[markers[0]]}, {markers:[locate(text,'面白い')]},
    {expanded:[{...markers[1],quote:'ば'}]}, {scope:[{...scope[0],p:1}]}
  ]) assert.throws(()=>mock([{...candidate,...patch}])(linked))
  const {snapshot} = inputs.find(x=>x.snapshot.paragraphs[0].startsWith('📚'))
  const raw = [{p:0,start:0,end:1,quote:snapshot.paragraphs[0].slice(0,1)}]
  assert.throws(()=>mock()({snapshot,raw}),/surrogate/)
})

test('public prediction boundary strips labels and isolates adapters from mutation', () => {
  let calls = 0
  const results = predictAll({
    analyze(input) {
      assert.deepEqual(Object.keys(input).sort(),['raw','snapshot'])
      const result = structuredClone(control.analyze(input))
      input.raw.length = 0
      return result
    },
    bindUsage(input) {
      assert.deepEqual(Object.keys(input).sort(),['candidate','raw','snapshot'])
      calls++
      input.candidate.scope.length = 0
      return verified
    }
  })
  assert.equal(calls,16)
  assert.ok(results.every(r=>r.status === 'matched' && r.raw.length && r.scope.length))
  assert.throws(()=>mock()({...linked,caseId:'leak'}))
})

test('all public inputs remain in both scores including technical failures', () => {
  const predictions = predictAll({ ...control, analyze(){throw Error('adapter failure')} })
  const report = score({mode:'mock',predictions})
  for (const m of [report.primary,report.markerCompatibility]) {
    assert.equal(m.errors,16)
    assert.deepEqual([m.answerable,m.absent,m.ambiguous],[14,1,1])
  }
  assert.throws(()=>score({predictions:predictions.slice(1)}),/length/)
  assert.throws(()=>score({predictions:predictions.reverse()}),/order/)
})

test('negative control produces repeatable non-binding traces', () => {
  const predictions = predictAll(control)
  assert.deepEqual(predictions,predictAll(control))
  const r = score({mode:'control',predictions})
  assert.deepEqual(r.primary,r.markerCompatibility)
  assert.equal(r.primary.answered,0)
  assert.equal(r.primary.refused,1)
  assert.equal(r.primary.errors,0)
  assert.equal(r.trace.length,16)
  assert.ok(r.trace.every(x=>x.reasons.includes('no-registry-control')))
})

test('marker projection never replaces primary or drops incompatible rows', () => {
  const predictions = predictAll({
    analyze(input) {
      const a = control.analyze(input)
      const {p,start} = input.raw[0]
      const paragraph = input.snapshot.paragraphs[p]
      const marks = paragraph.endsWith('。') && start < paragraph.length-1
      if (marks) {
        a.candidates[0].markers = [{p,start:paragraph.length-1,end:paragraph.length,quote:'。'}]
        a.candidates[0].scope = [{p,start:0,end:paragraph.length,quote:paragraph}]
      }
      return a
    },
    bindUsage:()=>verified
  })
  const r = score({mode:'mock',predictions})
  assert.equal(r.primary.errors,0)
  assert.ok(r.markerCompatibility.errors > 0)
  assert.equal(r.trace.filter(t=>t.markerError).length,r.markerCompatibility.errors)
  assert.equal(r.primary.answerable,r.markerCompatibility.answerable)
})
