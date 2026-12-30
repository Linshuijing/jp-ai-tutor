import { fileURLToPath } from 'node:url'

// Only the local Vite server loads the morphology dictionary. Requests identify
// an existing, versioned line. They never contain free text, notes or answers.
let tokenizer
export function loadTokenizer() {
  return (tokenizer ??= import('kuromoji')
    .then(
      ({ default: kuromoji }) =>
        new Promise((resolve, reject) => {
          const dicPath = fileURLToPath(new URL('../node_modules/kuromoji/dict', import.meta.url))
          kuromoji.builder({ dicPath }).build((error, t) => (error ? reject(error) : resolve(t)))
        }),
    )
    .catch((e) => {
      tokenizer = null
      throw e
    }))
}

export function tokenizeLine(t, text) {
  let i = 0
  const tokens = []
  // Kuromoji word_position counts Unicode characters. Build UTF-16 offsets from
  // the actual surfaces instead, including whitespace and unknown characters.
  for (const cell of text.split(/(\t)/u)) {
    if (!cell) continue
    const items =
      cell === '\t' ? [{ surface_form: cell, pos: '記号', pos_detail_1: '空白' }] : t.tokenize(cell)
    for (const item of items) {
      const quote = item.surface_form
      if (!quote || !text.startsWith(quote, i)) throw Error('分词结果与原句不同')
      tokens.push({
        start: i,
        end: i + quote.length,
        quote,
        pos: item.pos,
        detail: item.pos_detail_1,
        base: item.basic_form && item.basic_form !== '*' ? item.basic_form : quote,
        form: item.conjugated_form === '*' ? '' : item.conjugated_form || '',
        kana: (item.reading || '').replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96)),
      })
      i += quote.length
    }
  }
  if (i !== text.length) throw Error('分词未覆盖原句')
  return tokens
}

export function lineFor(unit, articleId, articleVersion, p) {
  if (!unit || !Number.isSafeInteger(p) || p < 0) return
  if (articleId === unit.id && articleVersion === unit.version)
    return unit.paragraphs.flatMap((t) => t.split('\n'))[p]
  if (articleId === unit.id + '-questions' && articleVersion === unit.version + '-q1')
    return unit.questions.flatMap((q) => [q.stem, ...q.options])[p]
}

export function localMorphology(origin, getUnit) {
  const host = new URL(origin).host
  const cache = new Map()
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/edition-tokens?')) return next()
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const fail = (status) => {
      res.writeHead(status)
      res.end()
    }
    if (
      req.method !== 'GET' ||
      req.headers.host !== host ||
      req.headers['x-chidoku'] !== 'library' ||
      (req.headers.origin && req.headers.origin !== origin)
    )
      return fail(403)
    try {
      const params = new URL(req.url, origin).searchParams
      const articleId = params.get('articleId') ?? '',
        articleVersion = params.get('articleVersion')
      if (!/^(?:0|[1-9]\d*)$/.test(params.get('p'))) return fail(400)
      const p = Number(params.get('p'))
      const unit = getUnit(articleId.replace(/-questions$/u, ''))
      const line = lineFor(unit, articleId, articleVersion, p)
      if (line === undefined) return fail(404)
      const key = JSON.stringify([articleId, articleVersion, p])
      if (!cache.has(key)) {
        const tokens = tokenizeLine(await loadTokenizer(), line)
        cache.set(key, JSON.stringify({ articleId, articleVersion, p, tokens }))
        if (cache.size > 96) cache.delete(cache.keys().next().value)
      }
      res.writeHead(200, { 'Content-Type': 'application/json;charset=utf-8' })
      res.end(cache.get(key))
    } catch {
      fail(503)
    }
  }
}
