import test from 'node:test'
import assert from 'node:assert/strict'
import { registry, evaluationCrosswalk, evaluationMappingVersion, toEvaluationTarget } from './registry.mjs'
import { validateUsage } from '../../r2/contracts/validate.mjs'

const usage = id => registry.find(r => r.target.usageId === id).target

test('v1 covers all 23 stable source identities with a reason and only 10 equivalent targets', () => {
  assert.equal(evaluationMappingVersion,1)
  assert.equal(evaluationCrosswalk.length,registry.length)
  const publicIds = new Set()
  for (const {source,target,reason} of evaluationCrosswalk) {
    assert.deepEqual(source,usage(source.usageId))
    assert(reason.length > 0)
    assert.deepEqual(toEvaluationTarget(source),target)
    if (target) {
      validateUsage(target)
      assert(!publicIds.has(target.usageId))
      publicIds.add(target.usageId)
    }
  }
  assert.deepEqual([...publicIds].sort(), [
    'aru.exist','koto-aru.experience','naka.inside','chuu.during','kakeru.phone',
    'kakeru.wear','sou.hearsay','sou.appearance','kaze-hiku.catch','ba-hodo.degree',
  ].sort())
})

test('mismatched triples, non-equivalent senses and unsupported targets stay unmapped', () => {
  for (const id of ['A2','A3','B2','C1','C3','C5','C6','C7','E1','E2','E3','F2','F3'])
    assert.equal(toEvaluationTarget(usage(id)),null)
  const full = usage('D1')
  for (const bad of [null, {}, 'D1', {usageId:'D1'}, {...full,usageVersion:2},
    {...full,entryId:'sou'}, {...full,usageVersion:'1'}, {...full,usageId:'missing'},
    {...full,extra:'hearsay'}]) assert.equal(toEvaluationTarget(bad),null)
})

test('separate evaluation projection never changes the raw identity or its score', () => {
  const original = {target:{...usage('D1')},score:0}
  const before = structuredClone(original)
  const mapped = toEvaluationTarget(original.target)
  assert.deepEqual(mapped,{entryId:'sou',usageId:'sou.hearsay',usageVersion:1})
  assert.equal(toEvaluationTarget(usage('D2')).usageId,'sou.appearance')
  mapped.usageId = 'changed'
  assert.equal(toEvaluationTarget(original.target).usageId,'sou.hearsay')
  assert.deepEqual(original,before)
})
