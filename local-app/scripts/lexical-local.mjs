import { review as qwen } from './review-qwen.mjs'
import { review as sol } from './review-sol.mjs'
import { core, indexCards, heading } from '../src/edition/catalog.mjs'
import { classify } from '../src/edition/taxonomy.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const response = await fetch('http://127.0.0.1:4195/api/local-lexicon', {
  headers: { 'X-Chidoku': 'library' },
  redirect: 'error',
})
assert(response.ok)
const index = core.concat(indexCards(await response.json()))
const taxonomy = classify(index)
assert.equal(taxonomy.size, index.length)
const result = []
const summary = { records: index.length, identical: 0, different: 0, unknown: 0, partsMismatch: 0 }
for (const { card, classes } of index) {
  const row = {
    title: heading(card),
    kind: card.kind,
    reads: card.reads ?? [],
    pos: card.pos ?? [],
    classes,
    senseCount: card.senses?.length ?? 0,
  }
  const outputs = [qwen, sol].map((fn) => {
    const r = fn(structuredClone(row))
    for (const key of ['tags', 'issues', 'basis']) assert(r[key].every((x) => typeof x === 'string'))
    for (const [a, stem, b] of r.parts) assert(a && stem && b && stem + b === row.title)
    return r
  })
  const [a, b] = outputs
  const diff = [...new Set([...a.tags, ...b.tags])].filter((t) => a.tags.includes(t) !== b.tags.includes(t))
  if (!a.tags.length || !b.tags.length) summary.unknown++
  else if (diff.length) summary.different++
  else summary.identical++
  if (JSON.stringify(a.parts) !== JSON.stringify(b.parts)) summary.partsMismatch++
  result.push({
    id: card.id,
    title: row.title,
    diff,
    qwen: a,
    sol: b,
    existing: [...taxonomy.get(card.id).tags],
  })
}
mkdirSync('.private/lexical', { recursive: true })
writeFileSync('.private/lexical/local-check.json', JSON.stringify({ summary, result }))
console.log(summary)
