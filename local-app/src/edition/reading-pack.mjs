import { checkTokens } from './sentence-structure.mjs'
import { reviewedPositions } from './reviewed-positions.mjs'

// Only the authenticated full build defines this map of content hashes.
const resources = typeof __CHIDOKU_FULL_CORPUS__ === 'undefined' ? null : __CHIDOKU_FULL_CORPUS__
export const fullEdition = !!resources

export async function readPack(hash) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('阅读材料版本缺失')
  const response = await fetch('/api/reading-pack/' + hash, {
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
    cache: 'no-store',
  })
  if (response.status === 401) throw Error('登录已过期')
  if (!response.ok) throw Error('阅读材料加载失败')
  const bytes = await response.arrayBuffer()
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const actual = Array.from(digest, (v) => v.toString(16).padStart(2, '0')).join('')
  if (actual !== hash) throw Error('阅读材料版本不匹配')
  return JSON.parse(new TextDecoder().decode(bytes))
}

export async function loadFullArchive() {
  const payload = await readPack(resources.archive)
  if (!payload.positions?.length) throw Error('精读批注版本缺失')
  for (const [version, tags] of payload.positions) reviewedPositions.set(version, tags)
  return payload
}
export const loadTeachingIndex = fullEdition ? () => readPack(resources.teaching) : null

// Cache the promise as well as the result. Bound the lifetime of large parsed
// objects when switching papers, and don't let a failed request poison retries.
export function createLineReader(hashes, load = readPack) {
  const recent = new Map()
  return async function readLine(article, p) {
    const { snapshot, exam } = article
    const { articleId, articleVersion } = snapshot
    const hash = hashes[exam ?? 'originals']
    if (!hash) throw Error('本场缺少分词数据')
    const request = recent.get(hash) ?? load(hash)
    recent.delete(hash)
    recent.set(hash, request)
    if (recent.size > 3) recent.delete(recent.keys().next().value)
    try {
      const pages = await request
      const page = pages[articleId]
      const tokens = page?.rows?.[p]
      if (page?.articleVersion !== articleVersion ||
          !checkTokens({ articleId, articleVersion, p, tokens }, snapshot, p))
        throw Error('分词与当前原文不一致')
      return tokens
    } catch (error) {
      if (recent.get(hash) === request) recent.delete(hash)
      throw error
    }
  }
}

export const readFullLine = fullEdition ? createLineReader(resources.lines) : null
