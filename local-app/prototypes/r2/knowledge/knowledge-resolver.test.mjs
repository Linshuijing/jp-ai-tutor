import test from 'node:test'
import assert from 'node:assert/strict'
import { entries, usages, snapshots, relations } from './seven.mjs'
import { createResolver, validateAnchor } from './knowledge-resolver.mjs'
import { pendingAliases, syntheticVerifiedAliases, events, syntheticDecisions, anchoredEvents } from './synthetic-legacy.mjs'

const usage = id => usages.find(u => u.target.usageId === id)
const anchor = id => usage(id).anchor
const snapshot = id => snapshots.find(s => s.articleId === anchor(id).articleId)
const targets = usages.map(u => u.target)
const build = (aliases = pendingAliases, decisions = []) => createResolver({ targets, aliases, snapshots, decisions })
const fake = build(syntheticVerifiedAliases)
const reviewed = build(pendingAliases, syntheticDecisions)
const old = key => events.find(e => e.legacyKey === key)
const span = (p,start,end,quote) => ({ p, start, end, quote })

test('seven groups use 15 candidate entries, 22 distinct usages and 21 original articles', () => {
  assert.equal(entries.length, 15)
  assert.equal(new Set(targets.map(t => t.usageId)).size, 22)
  assert.equal(usages.length, 22)
  assert.equal(snapshots.length, 21)
  assert.deepEqual([...new Set(targets.map(t => t.usageId[0]))], [...'ABCDEFG'])
  assert.equal(usages.flatMap(u => u.anchor.expanded).length, 23)
  for (const u of usages) {
    const e = entries.find(e => e.entryId === u.target.entryId)
    assert(e.usageIds.includes(u.target.usageId))
    assert.equal(e.reviewStatus, 'candidate')
    assert.equal(u.reviewStatus, 'candidate')
    assert(u.formation && u.meaningZh && u.reading)
    assert(u.allowedForms.includes(u.anchor.expanded.map(s => s.quote).join('…')))
    validateAnchor(u.anchor, snapshot(u.target.usageId))
  }
})

test('all 35 pending keys retain old schedules, including 22 singletons and one additional orphan event', () => {
  assert.equal(pendingAliases.length, 35)
  assert.equal(pendingAliases.filter(a => a.candidates.length === 1).length, 22)
  const before = structuredClone(events)
  const result = build()(events)
  assert.equal(result.length, 36)
  assert.equal(result.filter(r => r.resolution === 'pending').length, 35)
  assert.equal(result.find(r => r.legacy.legacyKey === 'orphan').resolution, 'unresolved')
  for (const r of result) {
    assert(!('target' in r))
    assert.deepEqual(r.legacy, old(r.legacy.legacyKey))
  }
  assert.deepEqual(events, before)
})

test('synthetic verified ledger only: repeated and reversed input is idempotent, no schedule fan-out', () => {
  const expected = fake(events)
  assert.deepEqual(fake([...events,...events,...events]), expected)
  assert.deepEqual(build([...syntheticVerifiedAliases].reverse())([...events].reverse()), expected)
  assert.equal(expected.length, 36)
  assert.equal(expected.filter(r => r.resolution === 'pending').length, 13)
  assert.equal(expected.filter(r => r.resolution === 'unresolved').length, 1)
  const credited = expected.filter(r => r.resolution === 'verified')
  assert.equal(credited.length, 22)
  assert.equal(new Set(credited.map(r => r.target.usageId)).size, 9)
  for (const r of expected) {
    assert.deepEqual(r.legacy.schedule, old(r.legacy.legacyKey).schedule)
    if (r.target) assert.deepEqual(pendingAliases.find(a => a.legacyKey === r.legacy.legacyKey).candidates, [r.target])
  }
})

test('ある and 中: homographs, copular negatives and readings stay separate', () => {
  const get = k => fake([old(k)])[0]
  assert.deepEqual(get('a-verb').candidates.map(t => t.usageId), ['A1','A3'])
  assert.equal(get('a-det').target.usageId, 'A2')
  assert.equal(get('a-general').resolution, 'pending')
  assert.equal(anchor('A3').raw[0].quote, 'ありません')
  assert.equal(anchor('A3').expanded[0].quote, 'ではありません')
  assert.deepEqual(get('b-general').candidates.map(t => usage(t.usageId).reading), ['なか','じゅう','ちゅう'])
  assert.equal(get('b-duration').target.usageId, 'B2')
  assert.equal(get('b-inside').target.usageId, 'B1')
  assert.equal(get('orphan').resolution, 'unresolved')
})

test('かける: an auxiliary alias cannot resolve a lexical event', () => {
  const [lexical] = fake([old('c-kana')])
  assert.deepEqual(lexical.candidates.map(t => t.usageId), ['C1','C2','C3','C4'])
  assert.equal(fake([old('c-start')])[0].target.usageId, 'C6')
  assert.deepEqual(fake([old('c-lack')])[0].candidates.map(t => t.usageId), ['C5','C7'])
})

test('そうだ: overlapping forms do not merge hearsay with appearance', () => {
  assert.deepEqual(anchor('D1').expanded.map(s => s.quote), anchor('D2').expanded.map(s => s.quote))
  for (const key of ['d-aux','d-heard','d-cn-heard','d-en-heard'])
    assert.equal(fake([old(key)])[0].target.usageId, 'D1')
  for (const key of ['d-seems','d-cn-seems','d-ja-seems','d-en-seems'])
    assert.equal(fake([old(key)])[0].target.usageId, 'D2')
})

test('wave-dash and full-width tilde titles never substitute for an explicit alias', () => {
  const a = old('e-change'), b = old('e-change-wave')
  assert.notEqual(a.title,b.title)
  assert.deepEqual(fake([a])[0].candidates, fake([b])[0].candidates)
  assert.equal(fake([old('e-effort-wave')])[0].target.usageId, 'E3')
  assert.equal(fake([{ ...a, legacyKey: a.title }])[0].resolution, 'unresolved')
})

test('namespace, mapping version, owner and event payload are isolated', () => {
  const src = old('a-det')
  for (const override of [{namespace:'synthetic/grammar'},{mappingVersion:2}])
    assert.equal(fake([{...src,...override}])[0].resolution, 'unresolved')
  assert.equal(fake([src,{...src,ownerId:'other'}]).length, 2)
  assert.throws(() => fake([src,{...src,legacyKey:'a-general'}]), /Conflicting event/)
  const forged = { ...src, state: 'verified', target: usage('A1').target }
  assert.equal(build()([forged])[0].resolution, 'pending')
})

test('invalid aliases, versions and decisions fail closed', () => {
  const v = syntheticVerifiedAliases.find(a => a.state === 'verified')
  const p = pendingAliases[0]
  assert.throws(() => build([v,v]), /Duplicate/)
  assert.throws(() => build([{...v, candidates: []}]))
  assert.throws(() => build([{...p, state:'approved'}]))
  assert.throws(() => build([{...v,target:{...v.target,usageVersion:2}}]), /Unknown usage/)
  assert.throws(() => build([{...p,candidates:[p.candidates[0],p.candidates[0]]}]), /Duplicate/)
  const d = syntheticDecisions[0]
  assert.throws(() => build(pendingAliases,[{...d,target:usage('D1').target}]), /outside candidate/)
  assert.throws(() => build(pendingAliases,[{...d,state:'pending'}]))
  assert.throws(() => build(pendingAliases,[{...d,anchor:{...d.anchor,articleVersion:'v0'}}]))
})

test('six reviewed occurrences resolve only their events; 18 anchor mutations retain pending schedules', () => {
  const result = reviewed(anchoredEvents)
  assert.equal(result.length, 6)
  assert.deepEqual(reviewed([...anchoredEvents,...anchoredEvents].reverse()), result)
  for (const event of anchoredEvents) {
    const [resolved] = reviewed([event])
    assert.equal(resolved.resolution, 'event-only')
    assert.equal(resolved.target.usageId, event.eventId.slice(7))
    assert.deepEqual(resolved.legacy, event)
    for (const change of [
      a => { a.articleVersion = 'old' },
      a => { a.expanded[0].end++ },
      a => { a.raw[0].quote += '。' },
    ]) {
      const altered = structuredClone(event)
      change(altered.anchor)
      const [result] = reviewed([altered])
      assert.equal(result.resolution, 'pending')
      assert.deepEqual(result.legacy.schedule, event.schedule)
    }
    for (const override of [{ownerId:'other'},{eventId:'unreviewed'},{anchor:undefined}])
      assert.equal(reviewed([{...event,...override}])[0].resolution, 'pending')
  }
  assert.deepEqual(reviewed(events), build()(events))
})

test('trusted registry, mapping results and source events cannot mutate one another', () => {
  const entries = structuredClone(syntheticVerifiedAliases)
  const project = build(entries)
  const [a] = project([old('a-det')])
  entries.find(a => a.legacyKey === 'a-det').target.usageId = 'A3'
  a.target.usageId = 'A1'
  a.legacy.schedule.revision++
  const [b] = project([old('a-det')])
  assert.equal(b.target.usageId, 'A2')
  assert.equal(b.legacy.schedule.revision, 5)
})

test('shared て belongs to two occurrences, with independent raw and expanded spans', () => {
  const a = anchor('F1'), b = anchor('F2')
  assert.equal(a.articleId, b.articleId)
  assert.deepEqual(a.raw, [span(0,3,5,'引い')])
  assert.deepEqual(a.expanded, [span(0,0,6,'風邪を引いて')])
  assert.deepEqual(b.expanded, [span(0,5,10,'てしまった')])
  assert.deepEqual(relations[0].shared, span(0,5,6,'て'))
  assert.equal(snapshot('F1').paragraphs[0].slice(b.expanded[0].start,a.expanded[0].end), 'て')
  assert.equal(fake([old('f-finish')])[0].resolution, 'pending')
})

test('ば…ほど: UTF-16 discontinuous anchors reject split surrogate pairs and invalid spans', () => {
  const a = anchor('G1'), s = snapshot('G1')
  assert.deepEqual(a.raw, [span(0,4,5,'ば')])
  assert.deepEqual(a.expanded, [span(0,4,5,'ば'),span(0,7,9,'ほど')])
  for (const override of [
    {articleId:'other'}, {articleVersion:'v2'}, {raw:[]}, {expanded:[]},
    {raw:[span(1,4,5,'ば')]}, {raw:[span(0,4,5,'は')]},
    {raw:[span(0,2,4,'読め')]}, {raw:[span(0,4,40,'ば')]},
    {expanded:[...a.expanded].reverse()}, {expanded:[a.raw[0],a.raw[0]]},
  ]) assert.throws(() => validateAnchor({...a,...override},s))
  for (const [start,end] of [[0,1],[1,2]]) {
    const raw = [span(0,start,end,s.paragraphs[0].slice(start,end))]
    assert.throws(() => validateAnchor({...a,raw,expanded:raw},s), /surrogate/)
  }
})

test('paragraph offsets restart at zero, order is global and overlap is local', () => {
  const s = {...snapshot('A1'),paragraphs:['ある。','中。']}
  const raw = [span(0,0,2,'ある'),span(1,0,1,'中')]
  const a = {...anchor('A1'),raw,expanded:[span(0,1,2,'る'),raw[1]]}
  validateAnchor(a,s)
  assert.throws(() => validateAnchor({...a,raw:[...raw].reverse()},s), /Unordered/)
})

test('a valid alternate quote, a new article or a different mapping cannot reuse a review', () => {
  const [a] = anchoredEvents
  const changed = { ...a.anchor, raw: [span(0,5,6,'る')] }
  validateAnchor(changed,snapshot('A1'))
  for (const other of [
    {anchor:changed}, {anchor:anchor('A3')}, {legacyKey:'a-general'},
  ]) assert.equal(reviewed([{...a,...other}])[0].resolution, 'pending')
  const revised = { ...a, mappingVersion: 2 }
  const aliases = [...pendingAliases, {...pendingAliases[0],mappingVersion:2}]
  assert.equal(build(aliases,syntheticDecisions)([revised])[0].resolution, 'pending')
  assert.throws(() => build(pendingAliases,[syntheticDecisions[0],syntheticDecisions[0]]), /Duplicate/)
})

test('unsubstantiated rights and malformed UTF-16 in a snapshot are rejected', () => {
  const s = snapshot('G1'), a = anchor('G1')
  assert.throws(() => validateAnchor(a,{...s,rights:{uses:['offline-test'],basis:null}}))
  assert.throws(() => validateAnchor(a,{...s,paragraphs:[s.paragraphs[0]+'\ud800']}))
  validateAnchor(a,{...s,rights:{uses:[],basis:null}})
})
