import { readFileSync, statSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { hash, tags } from './lexical-batches.mjs'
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
export function preview(manifest, results, alternate = new Map()) {
  assert.equal(hash(manifest.rows), manifest.version)
  assert.equal(results.length, manifest.rows.length)
  const rows = []
  const coverage = { qwen: 0, ds: 0, sol: 0, available: 0, missing: 0, paired: 0 }
  for (const [i, row] of results.entries()) {
    const { ids, fields } = manifest.rows[i]
    assert.deepEqual(row.ids, ids)
    assert.deepEqual(row.fields, fields)
    for (const name of ['qwen', 'ds', 'sol']) if (row[name]) coverage[name]++
    if (!row.qwen && !row.ds && !row.sol) {
      coverage.missing++
      continue
    }
    coverage.available++
    const [title, reads, pos] = fields
    const votes = [row.qwen, row.ds, row.sol].map((v) => vote(v, title))
    if (votes[1] && (votes[0] || votes[2])) coverage.paired++
    const altBatch = alternate.get(String(Math.floor(i / 50)).padStart(4, '0'))
    let alternateVote = null
    if (altBatch) {
      const n = altBatch.selection.indexOf(i % 50)
      if (n >= 0) alternateVote = vote(altBatch.items[n], title)
    }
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
      const path = join(dir, 'results.json')
      const resultMtime = statSync(path).mtimeMs
      const altDir = join(dir, 'alt')
      const altFiles = existsSync(altDir)
        ? readdirSync(altDir)
            .filter((name) => /^\d{4}\.json$/.test(name))
            .map((name) => ({ name, mtime: statSync(join(altDir, name)).mtimeMs }))
        : []
      const cacheKey = [resultMtime, ...altFiles.map(({ name, mtime }) => `${name}:${mtime}`)].join('|')
      if (!cached || cacheKey !== updated) {
        const alternate = new Map()
        if (altFiles.length) {
          for (const { name: id } of altFiles) {
            try {
              alternate.set(id.slice(0, 4), JSON.parse(readFileSync(join(altDir, id), 'utf8')))
            } catch {}
          }
        }
        const data = preview(
          JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')),
          JSON.parse(readFileSync(path, 'utf8')),
          alternate,
        )
        const updatedAt = Math.max(resultMtime, ...altFiles.map(({ mtime }) => mtime))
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
