import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { core, indexCards, heading } from '../src/edition/catalog.mjs'
import { classify } from '../src/edition/taxonomy.mjs'
import { senseOptions, fieldsOf, validateFields } from '../src/edition/notebook.mjs'
const response = await fetch('http://127.0.0.1:4195/api/local-lexicon', {
  headers: { 'X-Chidoku': 'library' },
  redirect: 'error',
})
if (!response.ok) throw Error('请先启动本地词典')
const index = core.concat(indexCards(await response.json()))
const records = classify(index),
  groups = new Set(),
  keys = new Map(),
  flags = {},
  counts = {},
  queue = [],
  verbs = new Map()
assert.equal(index.length, records.size)
for (const { card, classes } of index) {
  if (!classes.includes('动词')) continue
  const key = heading(card)
  if (!verbs.has(key)) verbs.set(key, [])
  verbs.get(key).push(records.get(card.id))
}
for (const { card: c } of index) {
  const r = records.get(c.id)
  const options = senseOptions(c)
  for (const n of options) {
    validateFields(fieldsOf(n))
    assert.ok(n.id.length <= 2000)
    if (keys.has(n.id)) {
      assert.ok(n.id.startsWith('card:standard:'))
      if (c.id.startsWith('db:') && keys.get(n.id).db)
        assert.deepEqual(keys.get(n.id).fields, [n.reading, n.pos, n.meaning, n.text])
    }
    keys.set(n.id, { db: c.id.startsWith('db:'), fields: [n.reading, n.pos, n.meaning, n.text] })
  }
  for (const tag of r.tags) counts[tag] = (counts[tag] ?? 0) + 1
  for (const group of r.groups) groups.add(group.id)
  assert.ok(!(r.tags.has('复合动词') && r.tags.has('复合候选')))
  for (const { a, b, stem, sure } of r.parts) {
    assert.equal(stem + b, heading(c))
    for (const [part, type] of [
      [a, sure ? '作前项' : '前项候选'],
      [b, sure ? '作后项' : '后项候选'],
    ]) {
      for (const base of verbs.get(part) ?? [])
        assert.ok(base.relations.some((x) => x.title === heading(c) && x.type === type))
    }
  }
  const reasons = ['活用待定', '自他待定', '复合候选', '多读音', '功能待定', '自他均有记录'].filter((t) =>
    r.tags.has(t),
  )
  if (!options.length) reasons.push('无独立释义')
  if (c.reason) reasons.push('来源待核')
  if (reasons.length) {
    for (const t of reasons) flags[t] = (flags[t] ?? 0) + 1
    queue.push({
      id: c.id,
      title: c.title,
      reasons,
      reads: c.reads,
      pos: c.pos,
      suggestions: r.suggestions,
      parts: r.parts,
    })
  }
}
const report = {
  records: records.size,
  senseKeys: keys.size,
  groups: groups.size,
  counts,
  pending: queue.length,
  flags,
}
mkdirSync('.private', { recursive: true })
writeFileSync('.private/knowledge-review.json', JSON.stringify({ version: 1, report, queue }, null, 2))
console.log(report)
