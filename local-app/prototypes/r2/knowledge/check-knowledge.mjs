// Read-only. No database, network, imports from the application or filesystem writes.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { entries, usages, snapshots } from './seven.mjs'
import { createResolver, validateAnchor } from './knowledge-resolver.mjs'
import { pendingAliases, syntheticVerifiedAliases, events, syntheticDecisions, anchoredEvents } from './synthetic-legacy.mjs'

const sampleBytes = readFileSync(new URL('../../../src/n2/sample.json', import.meta.url))
const { nodes, materials, edges } = JSON.parse(sampleBytes)
const focus = new Set(['ある','中','～ようになる','～ようにする','そうだ','～そうだ（传闻）','～そうだ（样态）'])
let references = 0
let focusNodes = 0
let focusRefs = 0
const focusMaterials = new Set()
for (const [id, node] of Object.entries(nodes)) {
  assert.equal(node.id, id)
  if (focus.has(node.title)) focusNodes++
  for (const r of node.refs) {
    // The old file uses material-wide coordinates, not paragraph-local Anchors.
    const s = materials[r.k]?.[r.i]
    assert(s && Number.isSafeInteger(r.start) && Number.isSafeInteger(r.end))
    assert(s.start <= r.start && r.start < r.end && r.end <= s.end)
    assert.equal(s.end - s.start, s.text.length)
    assert(s.text.slice(r.start - s.start, r.end - s.start).isWellFormed())
    references++
    if (focus.has(node.title)) {
      focusRefs++
      focusMaterials.add(r.k)
    }
  }
}
for (const [a,b] of edges) assert(Object.hasOwn(nodes,a) && Object.hasOwn(nodes,b))

const targets = usages.map(u => u.target)
for (const u of usages) {
  assert.equal(u.reviewStatus, 'candidate')
  const s = snapshots.find(s => s.articleId === u.sourceId)
  validateAnchor(u.anchor, s)
  assert(u.allowedForms.includes(u.anchor.expanded.map(x => x.quote).join('…')))
}
function count(aliases, rows, decisions = []) {
  const result = createResolver({ aliases, targets, snapshots, decisions })(rows)
  const counts = { verified: 0, pending: 0, unresolved: 0, 'event-only': 0 }
  for (const row of result) counts[row.resolution]++
  return { ...counts, distinctTargets: new Set(result.filter(r => r.target).map(r => r.target.usageId)).size }
}
console.log(JSON.stringify({
  realReadOnlySample: {
    sha256: createHash('sha256').update(sampleBytes).digest('hex'),
    nodes: Object.keys(nodes).length, edges: edges.length, references,
    focusNodes, focusRefs, focusMaterials: focusMaterials.size,
    externalDictionaryChecked: false,
  },
  originalCandidates: {
    entries: entries.length, usages: usages.length, articles: snapshots.length,
    expandedSegments: usages.flatMap(u => u.anchor.expanded).length,
  },
  syntheticOnly: {
    aliasKeys: pendingAliases.length, inputEventsIncludingOrphan: events.length,
    allPending: count(pendingAliases, events),
    fakeVerifiedLedger: count(syntheticVerifiedAliases, events),
    fakeEventReviews: count(pendingAliases, anchoredEvents, syntheticDecisions),
  },
}, null, 2))
