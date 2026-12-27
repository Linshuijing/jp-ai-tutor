import test from 'node:test'
import assert from 'node:assert/strict'
import { inputs, read } from './reading-link.mjs'
import { development } from '../reading/seven.dev.mjs'
import { resolveSelection } from '../reading/resolver.mjs'
import { snapshots, usages } from '../knowledge/seven.mjs'
import { pendingAliases, syntheticVerifiedAliases, events, syntheticDecisions } from '../knowledge/synthetic-legacy.mjs'
import { validateSnapshot, validateAnchor, validateUsage, validateAlias } from '../contracts/validate.mjs'

test('01 validates 03 snapshots, targets, anchors and both alias registries', () => {
  assert.deepEqual([snapshots.length, usages.length, pendingAliases.length, syntheticVerifiedAliases.length], [21,22,35,35])
  for (const s of snapshots) validateSnapshot(s)
  for (const u of usages) {
    validateUsage(u.target)
    validateAnchor(u.anchor, snapshots.find(s => s.articleId === u.sourceId))
  }
  for (const a of [...pendingAliases, ...syntheticVerifiedAliases]) validateAlias(a)
})

test('02 development selections replay without feeding expected labels into resolver', () => {
  assert.equal(new Set(development.map(d => d.group)).size, 7)
  for (const d of development) {
    const r = resolveSelection(d.snapshot, d.data, d.request)
    assert.equal(r.primary?.label ?? r.status, d.expected, d.id)
    if (r.status === 'matched') validateAnchor(r.anchor, d.snapshot)
  }
})

for (const group of 'ABCDEFG') test('02 → 01 → 03 group ' + group, () => {
  const found = []
  for (const input of inputs.filter(x => x[0][0] === group)) {
    const { result, projection: p } = read(input)
    assert.equal(result.status, 'matched')
    assert.equal(p.resolution, 'pending')
    assert.ok(!('target' in p) && !('target' in result.primary))
    assert.deepEqual(p.legacy.schedule, events.find(e => e.eventId === p.legacy.eventId).schedule)
    const u = usages.find(x => x.sourceId === result.anchor.articleId &&
      x.anchor.expanded[0].start === result.anchor.expanded[0].start)
    assert.deepEqual(result.anchor.expanded, u.anchor.expanded)
    assert.ok(p.candidates.some(t => t.usageId === u.target.usageId))
    found.push(u.target.usageId)
    const checked = read(input, { verified: true })
    if (syntheticVerifiedAliases.find(a => a.legacyKey === input[3]).state === 'verified') {
      assert.equal(checked.projection.resolution, 'verified')
      assert.deepEqual(checked.projection.target, u.target)
      assert.deepEqual(checked.result.primary.target, checked.projection.target)
    } else {
      assert.equal(checked.projection.resolution, 'pending')
      assert.ok(!checked.projection.target)
    }
    assert.equal(read(input, { version: 'v0' }).result.status, 'stale')
  }
  assert.deepEqual(found.sort(), usages.map(u => u.target.usageId).filter(id => id[0] === group).sort())
})

test('six event-only decisions bind only complete reader anchors', () => {
  assert.equal(syntheticDecisions.length, 6)
  for (const d of syntheticDecisions) {
    const input = inputs.find(x => 'original-' + x[0] === d.anchor.articleId && x[3] === d.legacyKey)
    const { projection: p } = read(input, { reviewed: true })
    assert.equal(p.resolution, 'event-only')
    assert.deepEqual(p.target, d.target)
    assert.equal(read(input).projection.resolution, 'pending')
  }
  const altered = read(inputs[0], { reviewed: true, rawQuote: 'る' })
  assert.equal(altered.projection.resolution, 'pending')
  assert.ok(!altered.projection.target)
})

test('F shared character: partial phrase alone cannot force an upgrade', () => {
  const input = inputs.find(x => x[3] === 'f-cold')
  const partial = read(input, { rawQuote: '引い', verified: true })
  assert.equal(partial.result.status, 'unavailable')
  assert.equal(partial.projection, undefined)
  const linked = read(inputs.find(x => x[3] === 'f-finish'), { rawQuote: 'て' })
  assert.equal(linked.result.primary.kind, 'grammar')
  assert.equal(linked.result.candidates.length, 2)
})

test('G both marks expand identically; gap stays unbound', () => {
  const input = inputs.at(-1)
  for (const rawQuote of ['ば','ほど']) {
    const r = read(input, { verified: true, rawQuote })
    assert.deepEqual(r.result.anchor.expanded.map(s => s.quote), ['ば','ほど'])
    assert.equal(r.projection.target.usageId, 'G1')
  }
  assert.equal(read(input, { rawQuote: '読む' }).projection, undefined)
})
