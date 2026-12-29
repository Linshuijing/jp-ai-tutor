import {overlay} from './approved-senses.mjs'
import { DatabaseSync } from 'node:sqlite'
import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync } from 'node:fs'

// The source database is deliberately outside the publish tree.
export function readCards(path) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return db
      .prepare('SELECT uid,title,kind,fields,sources FROM cards ORDER BY rowid')
      .all()
      .map((row) => {
        const { reads, pos, senses, examples, reason, acc } = JSON.parse(row.fields)
        const sources = JSON.parse(row.sources)
        const grammar = row.kind === '语法'
        const levels = [
          ...new Set(sources.map((s) => s[grammar ? 1 : 4]).filter((s) => /^N[1-5]$/.test(s))),
        ]
        return {
          id: 'db:' + row.uid,
          title: row.title,
          kind: row.kind,
          reads,
          pos,
          acc,
          levels,
          senses: grammar ? sources.map((s) => s[2]).filter(Boolean) : senses,
          patterns: grammar ? sources.map((s) => [s[1], s[2], s[3], s[4], s[5]]) : undefined,
          examples,
          reason,
        }
      })
  } finally {
    db.close()
  }
}
export function localLexicon(path, origin = 'http://127.0.0.1:4195', groupsPath) {
  const host = new URL(origin).host
  let payload
  return (req, res, next) => {
    if (req.url !== '/api/local-lexicon') return next()
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (
      req.method !== 'GET' ||
      req.headers.host !== host ||
      req.headers['x-chidoku'] !== 'library' ||
      (req.headers.origin && req.headers.origin !== origin)
    ) {
      res.writeHead(403)
      return res.end()
    }
    try {
      if (!path || !existsSync(path)) {
        res.writeHead(404)
        return res.end()
      }
      if (!payload) {
        const cards = readCards(path).map(overlay)
        const file = groupsPath || new URL('../.private/legacy-groups.json', import.meta.url)
        if (existsSync(file)) attachGroups(cards, JSON.parse(readFileSync(file, 'utf8')))
        payload = gzipSync(JSON.stringify(cards))
      }
      res.writeHead(200, { 'Content-Type': 'application/json;charset=utf-8', 'Content-Encoding': 'gzip' })
      res.end(payload)
    } catch {
      res.writeHead(503)
      res.end()
    }
  }
}

export function attachGroups(cards, rows) {
  const map = new Map()
  for (const row of rows) {
    const key = row.title + '|' + row.reading
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(row)
  }
  for (const c of cards) {
    if (c.kind !== '词汇') continue
    const matches = (c.reads ?? []).flatMap((r) => map.get(c.title + '|' + r) ?? [])
    if (matches.length) c.comparisons = matches
  }
}
