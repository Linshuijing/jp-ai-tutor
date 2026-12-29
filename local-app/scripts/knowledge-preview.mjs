import { readFileSync, statSync } from 'node:fs'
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
export function preview(manifest, results) {
  assert.equal(hash(manifest.rows), manifest.version)
  assert.equal(results.length, manifest.rows.length)
  const rows = []
  for (const [i, row] of results.entries()) {
    const { ids, fields } = manifest.rows[i]
    assert.deepEqual(row.ids, ids)
    assert.deepEqual(row.fields, fields)
    if (!row.qwen && !row.ds && !row.sol) continue
    const [title, reads, pos] = fields
    rows.push({ ids, title, reads, pos, votes: [row.qwen, row.ds, row.sol].map((v) => vote(v, title)) })
  }
  return { version: manifest.version, rows, total: results.length }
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
      const ts = statSync(path).mtimeMs
      if (!cached || ts !== updated) {
        const data = preview(
          JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')),
          JSON.parse(readFileSync(path, 'utf8')),
        )
        cached = gzipSync(JSON.stringify({ ...data, updatedAt: ts }))
        updated = ts
      }
      res.writeHead(200, { 'Content-Type': 'application/json;charset=utf-8', 'Content-Encoding': 'gzip' })
      res.end(cached)
    } catch {
      res.writeHead(503)
      res.end()
    }
  }
}
