// Read-only report for the Qwen3.8 Max replacement review.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { differences, hash, models } from './lexical-batches.mjs'

const [key, write = ''] = process.argv.slice(2)
assert(/^[a-f0-9]{16}$/.test(key), 'batch key is required')
const dir = resolve(process.env.CHIDOKU_BATCH_DIR || '.private/lexical/' + key)
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const manifest = read(join(dir, 'manifest.json'))
const rows = manifest.rows
const summary = {
  model: 'bailian-token-plan/qwen3.8-max',
  totalGroups: rows.length,
  altBatches: 0,
  altItems: 0,
  missingAltBatches: 0,
  effectiveItems: 0,
  effectiveMissingBatches: 0,
  effectiveDifferences: 0,
  effectiveSame: 0,
  invalid: [],
  qwenAltSame: 0,
  qwenAltDifferent: 0,
  dsAltSame: 0,
  dsAltDifferent: 0,
}

for (let start = 0; start < rows.length; start += 50) {
  const id = String(start / 50).padStart(4, '0')
  const batch = rows.slice(start, start + 50)
  const altPath = join(dir, 'alt', id + '.json')
  const solPath = join(dir, 'sol', id + '.json')
  let alt = null
  if (existsSync(altPath)) {
    try {
      alt = read(altPath)
      assert.equal(alt.model, summary.model)
      assert.equal(alt.reviewer, 'alternate')
      assert.equal(alt.selection.length, alt.items.length)
      summary.altBatches++
      summary.altItems += alt.items.length
    } catch (error) {
      summary.invalid.push([id, String(error)])
      alt = null
    }
  }
  if (!existsSync(solPath) && !alt) summary.missingAltBatches++
  const effective = existsSync(solPath) ? read(solPath) : alt
  if (!effective) {
    summary.effectiveMissingBatches++
    continue
  }
  summary.effectiveItems += effective.items.length
  const ds = existsSync(join(dir, 'ds', id + '.json')) ? read(join(dir, 'ds', id + '.json')) : null
  const qwen = existsSync(join(dir, 'qwen', id + '.json')) ? read(join(dir, 'qwen', id + '.json')) : null
  if (alt) {
    for (const [n, item] of alt.items.entries()) {
      const i = alt.selection[n]
      for (const [other, sameKey, diffKey] of [
        [qwen, 'qwenAltSame', 'qwenAltDifferent'],
        [ds, 'dsAltSame', 'dsAltDifferent'],
      ]) {
        if (!other?.items?.[i]) continue
        if (hash(other.items[i]) === hash(item)) summary[sameKey]++
        else summary[diffKey]++
      }
    }
  }
  if (existsSync(solPath) || !alt || !ds) continue
  const dsItems = ds.items
  for (const [n, item] of alt.items.entries()) {
    const i = alt.selection[n]
    const diff = differences(item, dsItems[i])
    if (diff.length) summary.effectiveDifferences++
    else summary.effectiveSame++
  }
}

summary.complete = summary.effectiveMissingBatches === 0 && summary.invalid.length === 0
summary.generatedAt = new Date().toISOString()
if (write === '--write') writeFileSync(join(dir, 'alt-summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify(summary, null, 2))
