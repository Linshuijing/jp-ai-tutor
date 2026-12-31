import { extensions } from './inflections.mjs'
import { forms, literalForms, wordSurfaces, heading, passageTerms, exactTerm, normalize } from './catalog.mjs'
import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'

const dictionaries = new WeakMap()
// A morphology-derived head is a lookup key, never a verified usage. Keep
// different readings and senses available even for the very same surface.
export function alignWord(index, words, unit) {
  if (!unit?.teaching) return words
  if (unit.isolated) return words.filter(h => h.start < unit.start || h.end > unit.end)
  if (!dictionaries.has(index)) {
    const table = new Map()
    for (const { card, classes } of index) {
      if (card.kind !== '词汇') continue
      const key = heading(card)
      if (!table.has(key)) table.set(key, [])
      table.get(key).push({ card, classes })
    }
    dictionaries.set(index, table)
  }
  const { start, end, quote, lemma, label } = unit
  const table = dictionaries.get(index)
  const entries = [...(table.get(lemma) ?? [])]
  if (unit.suru) entries.push(...(table.get(lemma.slice(0, -2)) ?? []))
  const same = words.find((h) => h.start === start && h.end === end)
  const labels = new Map((same?.cards ?? []).map((card) => [card, same.labels.get(card)]))
  for (const { card, classes } of entries) {
    // 名詞 in the source dictionary can be the stem of a サ変 verb
    // or a ナ adjective. Require a reviewed gloss and the same base reading.
    // This is a lookup aid only. It cannot create an identity or a sense.
    if (unit.meaning && classes.includes('名词') &&
        (unit.suru || label === '形容动词') && heading(card) === unit.tokens[0].quote &&
        unit.tokens[0].kana && card.reads?.some(r => normalize(r) === unit.tokens[0].kana)) {
      if (!labels.has(card)) labels.set(card, unit.suru ? 'サ变名词词头' : '词干同形同读')
      continue
    }
    if (!classes.includes(label) && !(unit.suru && classes.includes('名词') &&
      card.pos?.some((tag) => /(^|,)vs(,|$)|动3|サ変|サ变/u.test(tag)))) continue
    if (!labels.has(card)) labels.set(card, '按原形查找')
  }
  const cards = [...labels.keys()]
  if (unit.movement || unit.paper || unit.n3Repair)
    cards.sort((a, b) => Number(heading(b) === lemma) - Number(heading(a) === lemma))
  const rest = words.filter((h) => {
    if (h === same) return false
    if (h.start < start || h.end > end) return true
    // Kana inside a suffix are not separate occurrences.
    return h.start === start && (!cards.length || h.cards.some((c) => cards.includes(c)))
  })
  return cards.length ? [{ start, end, quote, cards, labels }, ...rest] : rest
}

export function formGuide(card, quote) {
  const head = card.title
  for (const rule of extensions(card, forms(card))) {
    if (!quote.startsWith(rule.base)) continue
    const pair = rule.tails.find(([tail]) => rule.base + tail === quote)
    if (!pair) continue
    const step = rule.tails[0][0] === 'る' ? rule.base + 'る' : rule.tails[0][0] === 'いる' ? rule.base : ''
    const path = [...new Set([head, step, quote].filter(Boolean))]
    const note = rule.label.includes('可能／被动')
      ? '「られる」也可表自发或尊敬，需要结合主语和语境判断。'
      : pair[0] === 'なかった' && step
        ? '「ない」变为「なかった」，表示过去的否定。'
        : rule.label.includes('被动') && pair[0] === 'ている'
          ? '「れる」常表示被动。「ている」可表示动作持续或结果状态。'
          : ''
    return { path, note }
  }
  return null
}

// A word and a grammar pattern may share kana. Keep their boundaries independent.
const patterns = new WeakMap()
const proportional = (c) => c.kind === '语法' && /^ば[～〜~…]+ほど$/u.test(heading(c))
function patternTable(index) {
  if (patterns.has(index)) return patterns.get(index)
  const paired = [],
    byFirst = new Map()
  for (const { card } of index) {
    if (card.kind !== '语法') continue
    if (proportional(card)) paired.push(card)
    for (const [token, label] of literalForms(card)) {
      if (token.length < 3) continue
      if (!byFirst.has(token[0])) byFirst.set(token[0], new Map())
      const group = byFirst.get(token[0])
      if (!group.has(token)) group.set(token, new Map())
      group.get(token).set(card, label)
    }
  }
  const table = { byFirst, paired }
  patterns.set(index, table)
  return table
}

const piece = (text, start, end) => ({ start, end, quote: text.slice(start, end) })
function pairHits(text) {
  const pairs = []
  // Require the same stem in both halves, not two distant particles.
  for (const m of text.matchAll(/ば([ぁ-んァ-ヿ\p{Script=Han}]{1,12}?)ほど/gu)) {
    const verb = m[1],
      stem = verb.slice(0, -1)
    if (!stem) continue
    const v = 'うくぐすつぬぶむる'.indexOf(verb.at(-1))
    const first = verb.endsWith('い') ? stem + 'けれ' : v < 0 ? null : stem + 'えけげせてねべめれ'[v]
    if (!first || !text.slice(0, m.index).endsWith(first)) continue
    const end = m.index + m[0].length
    pairs.push({
      ...piece(text, m.index - first.length, end),
      markers: [piece(text, m.index, m.index + 1), piece(text, end - 2, end)],
    })
  }
  return pairs
}

export function grammarTerms(index, text, start, end) {
  const { byFirst, paired } = patternTable(index)
  const hits = []
  if (paired.length) {
    for (const pair of pairHits(text))
      if (pair.start < end && pair.end > start)
        hits.push({ ...pair, cards: paired, labels: new Map(paired.map((c) => [c, '前后呼应'])) })
  }
  for (let i = 0; i < end; i++) {
    const group = byFirst.get(text[i])
    if (!group) continue
    for (const [token, labels] of group) {
      if (i + token.length <= start || !text.startsWith(token, i)) continue
      hits.push({ ...piece(text, i, i + token.length), cards: [...labels.keys()], labels })
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end)
  let lastEnd = -1
  return hits.filter((hit) => {
    if (hit.end <= lastEnd) return false
    lastEnd = hit.end
    return true
  })
}

export function readingTerms(index, text, start, end, tokens = []) {
  const hits = passageTerms(index, text, start, end)
  const containing = hits.find(
    (h) => h.start <= start && h.end >= end && h.cards.some((c) => c.kind === '词汇'),
  )
  const expressions = grammarTerms(index, text, containing?.start ?? start, containing?.end ?? end)
  const words = []
  for (const hit of hits) {
    const cards = hit.cards.filter((c) => c.kind !== '语法')
    const same = expressions.find((e) => e.start <= hit.start && e.end >= hit.end)
    if (!same && hit.cards.some((c) => c.kind === '语法')) {
      expressions.push({ ...hit, cards: hit.cards.filter((c) => c.kind === '语法') })
    }
    if (cards.length) words.push({ ...hit, cards })
  }
  // Long grammar matches must not eat the noun/verb that they contain.
  // Keep an entire inflection or a compound as the primary lexical unit.
  const previousCount = words.length
  for (const token of tokens) {
    if (token.end <= start || token.start >= end || !/^(名詞|動詞|形容詞|副詞|連体詞)$/u.test(token.pos))
      continue
    if (words.some((h) => h.start <= token.start && h.end >= token.end)) continue
    if (!expressions.some((h) => h.start <= token.start && h.end >= token.end)) continue
    const hit = exactTerm(index, text, token.start, token.end)
    const cards = hit?.cards.filter((c) => c.kind === '词汇' && heading(c) === token.base)
    if (cards?.length) words.push({ ...hit, cards })
  }
  // passageTerms deliberately prioritizes an explicitly selected inflection.
  if (words.length > previousCount) words.sort((a, b) => a.start - b.start)
  // Hide short fragments inside a recognised verb, but retain auxiliary constructions.
  const visible = expressions.filter(
    (expr) =>
      !words.some(
        (word) =>
          word.start < expr.start &&
          word.end >= expr.end &&
          !/^(?:[てで](?:い|し|お|く|あ)|[ただ]ことが|なければ)/u.test(expr.quote),
      ),
  )
  return { words, expressions: visible.sort((a, b) => a.start - b.start || b.end - a.end) }
}

export function sourceOf(snapshot, p, hit, raw) {
  const span = { p, start: hit.start, end: hit.end, quote: hit.quote }
  const keepRaw = raw && raw.p === p && raw.start >= span.start && raw.end <= span.end
  const anchor = {
    articleId: snapshot.articleId,
    articleVersion: snapshot.articleVersion,
    raw: [keepRaw ? { p, start: raw.start, end: raw.end, quote: raw.quote } : span],
    expanded: [span],
  }
  return validateAnchor(anchor, snapshot)
}

const escape = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
// Only search literal/derived spellings. Imported glosses and examples are not synonyms.
export function concordance(card, archive) {
  const pairs = proportional(card)
  const forms = wordSurfaces(card)
  if (!forms.size && !pairs) return null
  const pattern = pairs
    ? null
    : new RegExp(
        [...forms.keys()]
          .sort((a, b) => b.length - a.length)
          .map(escape)
          .join('|'),
        'gu',
      )
  return scanArchive(archive, pattern, forms, pairs)
}

// Look up a spelling without creating a dictionary entry or assuming a sense.
export function searchableQuote(value) {
  return typeof value === 'string' && value.length <= 64 &&
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value) &&
    !/^[\p{Script=Hiragana}\p{Script=Katakana}]$|[\p{C}。！？!?]/u.test(value)
}

export function literalConcordance(value, archive) {
  if (!searchableQuote(value)) return null
  return scanArchive(archive, new RegExp(escape(value), 'gu'), new Map(), false)
}

function scanArchive(archive, pattern, forms, pairs) {
  const hits = []
  for (const page of archive.values()) {
    if (!page.jlpt && !page.personal) continue
    const { snapshot, exam, labels, layout, parentId, personal } = page
    for (const [p, text] of snapshot.paragraphs.entries()) {
      const matches = pairs
        ? pairHits(text)
        : Array.from(text.matchAll(pattern), (m) => piece(text, m.index, m.index + m[0].length))
      for (const hit of matches) {
        hits.push({
          exam: personal ? page.title : exam,
          level: personal ? '' : exam.slice(0, 2),
          year: personal ? '' : exam.slice(3, 7),
          unit: parentId ?? snapshot.articleId,
          section: labels ? (p % 5 === 0 ? '题干' : '选项') : layout?.[p]?.columns ? '表格' : '正文',
          location: labels?.[p] ?? layout?.[p]?.label ?? '第 ' + (p + 1) + ' 段',
          anchor: sourceOf(snapshot, p, hit),
          form: pairs ? '前后呼应' : forms.get(hit.quote),
          markers: hit.markers?.map((s) => ({ p, ...s })),
        })
      }
    }
  }
  return hits.sort((a, b) => a.year && b.year ? b.exam.slice(3).localeCompare(a.exam.slice(3)) : 0)
}

export function filterExamples(hits, { level, year, section, surface, clue } = {}) {
  const rows = hits.filter(
    (h) =>
      (!level || h.level === level) &&
      (!year || h.year === year) &&
      (!section || h.section === section) &&
      (!clue || (h.clue ?? 'unknown') === clue) &&
      (!surface || h.anchor.raw[0].quote === surface),
  )
  return { rows, units: new Set(rows.map((h) => h.unit)).size, papers: new Set(rows.map((h) => h.exam)).size }
}
