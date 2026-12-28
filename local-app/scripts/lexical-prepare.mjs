import { core, indexCards } from '../src/edition/catalog.mjs'
import { groupRows, hash } from './lexical-batches.mjs'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const res = await fetch('http://127.0.0.1:4195/api/local-lexicon', {
  headers: { 'X-Chidoku': 'library' },
  redirect: 'error',
})
assert(res.ok)
const index = core.concat(indexCards(await res.json()))
const { queue, report } = JSON.parse(readFileSync('.private/knowledge-review.json'))
assert.equal(index.length, report.records)
assert.equal(new Set(index.map((x) => x.card.id)).size, index.length)
const rows = groupRows(index, new Map(queue.map((x) => [x.id, x.reasons])))
const version = hash(rows),
  dir = '.private/lexical/' + version.slice(0, 16)
mkdirSync(dir, { recursive: true })
writeFileSync(dir + '/manifest.json', JSON.stringify({ version, rows }))
console.log(dir, index.length, rows.length)
