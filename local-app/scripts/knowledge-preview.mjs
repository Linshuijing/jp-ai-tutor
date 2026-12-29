import { readFileSync, statSync, readdirSync, existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { hash, models, parse, prompt, tags } from './lexical-batches.mjs'
import assert from 'node:assert/strict'

function vote(v, title) {
  if (!v) return null
  assert(
    Array.isArray(v.labels) &&
      v.labels.length &&
      v.labels.every((t) => typeof t === 'string' && t.length === 1 && tags.includes(t)),
  )
  const p = v.parts
  if (p)
    assert(
      v.labels.includes('复') &&
        Array.isArray(p) &&
        p.length === 3 &&
        p.every((x) => typeof x === 'string' && x.length && x.length <= 48) &&
        p[1] + p[2] === title,
    )
  return { labels: v.labels.join(''), parts: p || null }
}
// Both prompt formats exist in the local archive. Bind each batch to the exact
// manifest slice before combining it with the older read-only report.
const altModel = 'bailian-token-plan/qwen3.8-max'
const altSuffix = '\n格式补充：每行只能有三个字段，使用两个竖线分隔；备注中禁止出现竖线、换行或表头，不要输出代码块。'
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
function sources(dir, name) {
  const root = join(dir, name)
  if (!existsSync(root)) return []
  return readdirSync(root).filter((f) => /^\d{4}\.json$/.test(f)).sort().map((f) => join(root, f))
}
function readBatches(files, manifest, name) {
  const batches = new Map()
  for (const path of files) {
    const id = basename(path, '.json')
    const offset = Number(id) * 50
    const batch = manifest.rows.slice(offset, offset + 50)
    const { selection, items, model, digest, reviewer } = readJson(path)
    assert.equal(model, name === 'sol' ? models.sol : altModel)
    assert(batch.length && Array.isArray(selection) && Array.isArray(items))
    assert.equal(selection.length, items.length)
    assert.equal(new Set(selection).size, selection.length)
    assert(selection.every((i) => Number.isSafeInteger(i) && i >= 0 && i < batch.length))
    const target = selection.map((i) => batch[i])
    const input = prompt(target)
    const original = hash([model, input, selection])
    if (name === 'sol') {
      assert.equal(digest, original)
      assert.deepEqual(items, target.length ? parse(readFileSync(path + '.txt', 'utf8'), target) : [])
    } else {
      assert.equal(reviewer, 'alternate')
      assert(digest === original || digest === hash([model, input + altSuffix, selection]))
    }
    assert(items.every(Boolean))
    batches.set(id, { selection, items })
  }
  return batches
}
function batchVote(batches, index, title) {
  const batch = batches.get(String(Math.floor(index / 50)).padStart(4, '0'))
  const n = batch?.selection.indexOf(index % 50) ?? -1
  return n < 0 ? null : vote(batch.items[n], title)
}
export function preview(manifest, results, alternate = new Map(), sol = new Map()) {
  assert.equal(hash(manifest.rows), manifest.version)
  assert.equal(results.length, manifest.rows.length)
  const rows = []
  const coverage = { qwen: 0, ds: 0, sol: 0, alternate: 0, available: 0, missing: 0, paired: 0, crossChecked: 0 }
  for (const [i, row] of results.entries()) {
    const { ids, fields } = manifest.rows[i]
    assert.deepEqual(row.ids, ids)
    assert.deepEqual(row.fields, fields)
    const [title, reads, pos] = fields
    const votes = [row.qwen, row.ds, row.sol].map((v) => vote(v, title))
    const checked = batchVote(sol, i, title)
    if (checked && votes[2]) assert.deepEqual(checked, votes[2])
    votes[2] ??= checked
    const alternateVote = batchVote(alternate, i, title)
    if (votes[0]) coverage.qwen++
    if (votes[1]) coverage.ds++
    if (votes[2]) coverage.sol++
    if (alternateVote) coverage.alternate++
    if (!votes.some(Boolean) && !alternateVote) {
      coverage.missing++
      continue
    }
    coverage.available++
    if (votes[1] && (votes[0] || votes[2])) coverage.paired++
    if (votes[1] && (votes[0] || votes[2] || alternateVote)) coverage.crossChecked++
    rows.push({ ids, title, reads, pos, votes, alternate: alternateVote })
  }
  return { version: manifest.version, rows, total: results.length, coverage }
}
export function knowledgePreview(dir) {
  let cached, updated
  return (req, res, next) => {
    if (req.url !== '/api/knowledge-preview') return next()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (
      req.method !== 'GET' ||
      req.headers.host !== '127.0.0.1:4196' ||
      req.headers['x-chidoku'] !== 'library' ||
      (req.headers.origin && req.headers.origin !== 'http://127.0.0.1:4196')
    ) {
      res.writeHead(403)
      return res.end()
    }
    try {
      const manifestPath = join(dir, 'manifest.json')
      const resultsPath = join(dir, 'results.json')
      const sol = sources(dir, 'sol')
      const alt = sources(dir, 'alt')
      const paths = [manifestPath, resultsPath, ...sol, ...alt, ...sol.map((p) => p + '.txt').filter((p) => existsSync(p))]
      const stats = paths.map((p) => statSync(p))
      const cacheKey = hash(stats.map(({ mtimeMs, size }, i) => [paths[i], mtimeMs, size]))
      if (!cached || cacheKey !== updated) {
        const manifest = readJson(manifestPath)
        const data = preview(
          manifest,
          readJson(resultsPath),
          readBatches(alt, manifest, 'alt'),
          readBatches(sol, manifest, 'sol'),
        )
        const updatedAt = Math.max(...stats.map((s) => s.mtimeMs))
        cached = gzipSync(JSON.stringify({ ...data, updatedAt }))
        updated = cacheKey
      }
      res.writeHead(200, { 'Content-Type': 'application/json;charset=utf-8', 'Content-Encoding': 'gzip' })
      res.end(cached)
    } catch {
      res.writeHead(503)
      res.end()
    }
  }
}
