import { reviewedN3Head } from './n3-heads.mjs'
import { fixed, readerPairs, wholeForms, verbInfo } from './compounds.mjs'
import { contextFor, paperHead, repairedHead, voiceAt, voices } from './teaching-context.mjs'
import { readingGloss, possibleBase } from './teaching-lexemes.mjs'
import { auxiliaries, findPatterns } from './teaching-patterns.mjs'
import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'

const suffixes = new Map([
  ['れる', '被动、自发、可能或尊敬，需结合语境'], ['られる', '可能、被动、自发或尊敬，需结合语境'],
  ['せる', '使役'], ['させる', '使役'],
])
const endings = new Map([
  ['ない', '否定'], ['ぬ', '否定'], ['ず', '否定'], ['たい', '愿望'],
  ['た', '过去或完成'], ['ます', '礼貌'], ['う', '意志或推量'], ['よう', '意志或推量'],
  ['まい', '否定意志或推量'], ['です', '礼貌'], ['ん', '礼貌否定'],
])
const names = {
  動詞: '动词', 形容詞: '形容词', 連体詞: '连体词', 助詞: '助词', 助動詞: '助动词',
  副詞: '副词', 名詞: '名词', 接続詞: '接续词', 接頭詞: '接头词', 感動詞: '感叹词',
}
const forms = new Map([
  ['連用', '连用形'], ['未然', '未然形'], ['仮定', '假定形'], ['命令', '命令形'], ['体言', '连体形'],
])
const isVerb = (t) => t?.pos === '動詞'
const isBoundary = (t) => t.pos === '記号' || /[\s。、！？「」『』（）()!?]/u.test(t.quote)
const connective = (t) => t.detail === '接続助詞' && /^[てで]$/u.test(t.quote)
const piece = ({ start, end, quote }, p) => ({ p, start, end, quote })
const includes = (a, b) => a.start <= b.start && a.end >= b.end
const intersects = (a, b) => a.start < b.end && a.end > b.start
export const teachingVersion = 3

// Restrict potential-form recovery to explicit pairs. A blanket れる → る
// rule loses genuine dictionary forms such as 慣れる and their meanings.
const potentials = new Map([
  ['受け取れる', '受け取る'], ['申し込める', '申し込む'], ['思い出せる', '思い出す'],
  ['取り組める', '取り組む'], ['引き出せる', '引き出す'], ['生み出せる', '生み出す'],
  ['見つけ出せる', '見つけ出す'], ['感じ取れる', '感じ取る'], ['取り除ける', '取り除く'],
  ['生き残れる', '生き残る'], ['楽しめる', '楽しむ'], ['つかめる', 'つかむ'],
])

function headOf(text, tokens, i, tags) {
  const t = tokens[i], next = tokens[i + 1]
  if (isBoundary(t)) return { lemma: t.quote, pos: '記号', count: 1 }
  const repair = paperHead(text, tokens, i, tags) ?? repairedHead(text, tokens, i)
  if (repair) return repair
  if (t.quote === '行っ' && ['行く', '行う'].includes(t.base)) {
    const code = tags?.get(t.start)
    if (code === 'G' || code === 'A') return {
      lemma: code === 'G' ? '行く' : '行う', pos: '動詞', count: 1, movement: code,
      kana: code === 'G' ? 'いっ' : 'おこなっ',
      meaning: code === 'G' ? '前往、走；也可表示进展' : '进行、实施',
    }
  }
  if (isVerb(t) && t.base === '行き詰る') return { lemma: '行き詰まる', pos: '動詞', count: 1 }
  const base = potentials.get(t.base) || possibleBase.get(t.base)
  if (isVerb(t) && base)
    return { lemma: base, pos: '動詞', count: 1, potential: t.base }
  if (t.quote === 'お' && t.pos === '接頭詞' && next?.quote === '得')
    return { lemma: 'お得', pos: '名詞', count: 2, adjective: true }
  if (isVerb(next)) {
    if (t.detail === 'サ変接続' && next.base === 'する' && next.detail === '自立')
      return { lemma: t.quote + 'する', pos: '動詞', count: 2, suru: true }
    const known = readerPairs.get(t.quote + next.base)
    if (isVerb(t) && t.form === '連用形' && known?.[0] === t.base)
      return { lemma: t.quote + next.base, pos: '動詞', count: 2 }
  }
  return { lemma: t.base, pos: t.pos, count: 1, adjective: t.detail === '形容動詞語幹' }
}

// Consume only licensed adjacent suffixes. In particular で (case particle)
// and an ordinary second verb cannot turn an arbitrary clause into a word.
function tail(tokens, i, head) {
  const t = tokens[i], last = tokens[i - 1]
  if (!t || isBoundary(t)) return null
  if (head.adjective && i === head.after && t.pos === '助動詞' && t.base === 'だ')
    return { type: t.quote === 'な' ? '连体修饰' : '判断', value: t.quote === 'だっ' ? '' : t.quote }
  if (isVerb(t) && t.detail === '接尾' && suffixes.has(t.base))
    return { type: suffixes.get(t.base), value: t.base }
  if (t.pos === '助動詞') {
    if (t.base === 'ん' && last.base !== 'ます') return null
    if (t.quote === 'だ' && last.form === '連用タ接続') return { type: '过去或完成', value: t.quote }
    if (t.quote === 'たら' || t.quote === 'だら') return { type: '条件', value: t.quote }
    if (endings.has(t.base)) {
      const skip = ['ませ', 'でし'].includes(t.quote)
      return { type: endings.get(t.base), value: skip ? '' : t.base }
    }
  }
  if (connective(t) && (/連用/.test(last.form) || (head.potential && i === head.after)))
    return { type: 'て形连接', value: t.quote }
  if (connective(last) && isVerb(t) && auxiliaries.has(t.base) &&
      (t.detail === '非自立' || /^(いただく|いただける|くださる)$/u.test(t.base)))
    return { type: auxiliaries.get(t.base), value: t.base }
  if (t.quote === 'ば' && last.form === '仮定形' && t.detail === '接続助詞')
    return { type: '条件', value: t.quote }
  return null
}

function readUnit(text, tokens, i, tags) {
  const first = tokens[i], code = tags?.get(first.start)
  const original = headOf(text, tokens, i, tags)
  const n3 = code === 'L3' || code === 'C3'
  const head = n3 ? reviewedN3Head(text, tokens, i, original, code === 'C3') : original
  const { start } = first, { lemma, pos, count, adjective, suru } = head
  const compound = pos === '動詞' ? head.compound ?? readerPairs.get(lemma) : null
  let j = i + count
  const steps = [lemma], roles = []
  function step(value) {
    if (steps.at(-1) !== value) steps.push(value)
  }
  if (head.potential) {
    step(head.potential)
    roles.push('可能形')
  }
  if (head.shortCause) step(text.slice(start, tokens[j - 1].end) + 'れる')
  if (!head.complete && (adjective || pos === '動詞' || pos === '形容詞')) {
    head.after = j
    for (;;) {
      const part = tail(tokens, j, head)
      if (!part) break
      if (part.value) step(text.slice(start, tokens[j].start) + part.value)
      if (!voiceAt(tags, tokens[j])) roles.push(part.type)
      j++
    }
  }
  const end = tokens[j - 1].end, quote = text.slice(start, end)
  const parts = tokens.slice(i, j)
  const voice = parts.map((t) => voiceAt(tags, t)).find(Boolean)
  if (voice && (n3 || !head.paper)) {
    if (voice === 'K' && roles[0] === '可能形') roles.shift()
    if (voice === 'S' || voice === 'T') {
      const cause = roles.indexOf('使役')
      if (cause >= 0) roles.splice(cause, 1)
    }
    roles.unshift('本句倾向 · ' + voices[voice])
  }
  step(quote)
  if (!roles.length && quote !== lemma) {
    const form = forms.get(tokens[j - 1].form.slice(0, 2))
    if (form) roles.push(form)
  }
  const label = head.isolated ? '原文片段' : adjective ? '形容动词' : first.detail === '代名詞' ? '代词' : names[pos] || ''
  const readings = head.kana != null ? [head.kana, ...parts.slice(count).map(t => t.kana)] : parts.map(t => t.kana)
  const kana = readings.every(Boolean) ? readings.join('') : ''
  const lexical = !isBoundary(first) && /^(動詞|形容詞|名詞|副詞|連体詞|接続詞)$/u.test(pos) &&
    !/^(数|接尾|非自立|特殊)$/u.test(first.detail)
  const ambiguous = !head.movement && quote.startsWith('行っ') && ['行く', '行う'].includes(lemma)
  const isolated = !!head.isolated || !!head.glossOnly || voice === 'E' || voice === 'N'
  const compoundReviewed = code === 'C' || code === 'C3'
  const meaning = head.meaning ?? (isolated ? voices[voice] : wholeForms.get(lemma) || readingGloss(lemma, label))
  return {
    start, end, quote, lemma, pos, label, kana, tokens: parts, steps, roles, lexical, ambiguous,
    movement: head.movement, voice, meaning, isolated, paper: head.paper, n3Repair: n3, repaired: n3 || !!head.surface || !!head.complete,
    compound, verbInfo: compound && verbInfo.get(lemma),
    pendingCompound: !!compound && !fixed.has(lemma) && !compoundReviewed, compoundReviewed,
    suru, boundary: isBoundary(first),
    category: '单词', title: isolated ? quote : lemma,
    teaching: !!compound || !!voice || !!head.complete || count > 1 || j > i + 1 ||
      ((pos === '動詞' || pos === '形容詞') && quote !== lemma),
  }
}

// The input is the same immutable, version-checked token stream as sentence
// analysis. Every character belongs to exactly one unit; phrases may overlap.
export function segmentLine(text, tokens, articleVersion, p) {
  const tags = contextFor(articleVersion, p)
  const units = []
  for (let i = 0; i < tokens.length;) {
    const unit = readUnit(text, tokens, i, tags)
    units.push(unit)
    i += unit.tokens.length
  }
  const patterns = findPatterns(text, tokens, units)
  for (const hit of patterns) {
    if (hit.markers && hit.title !== '～ば～ほど' && tags?.get(hit.start) === 'P')
      hit.rangeReviewed = true
  }
  return { units, patterns }
}

export function teachingAt(line, raw, requested) {
  const unit = line.units.find((u) => includes(u, raw) && !u.boundary)
  const direct = line.patterns.filter((p) =>
    includes(p, raw) && (!p.markers || p.markers.some((m) => intersects(m, raw)) ||
      (p.start === raw.start && p.end === raw.end)))
  const inner = unit?.teaching ? line.patterns.filter((p) =>
    !direct.includes(p) && !p.markers && includes(unit, p)) : []
  const patterns = [...direct, ...inner]
  const hasWord = unit && (unit.teaching || unit.lexical || requested === 'word')
  const chosen = requested === 'word' ? unit : patterns.find((p) => p.title === requested)
  // Whole words beat grammatical substrings, but selecting a marker or an
  // entire phrase explicitly should show the construction first.
  const pair = direct.find((p) => p.markers)
  const exact = direct.find((p) => includes(raw, p))
  const independent = unit && /^(名詞|動詞|形容詞|連体詞|副詞)$/u.test(unit.pos)
  const main = chosen || pair || exact || ((hasWord || (patterns.length && independent)) && unit) || patterns[0] || null
  return { unit, patterns, main }
}

export function teachingSource(snapshot, p, hit, raw) {
  const { articleId, articleVersion } = snapshot
  // Scope is contiguous; the marks of a paired construction are not.
  const expanded = (hit.markers ?? [hit]).map((s) => piece(s, p))
  const original = raw?.p === p && expanded.some((s) => intersects(s, raw))
    ? piece(raw, p) : piece(hit, p)
  return validateAnchor({ articleId, articleVersion, raw: [original], expanded }, snapshot)
}

export function teachingNote(snapshot, p, hit, raw) {
  const source = teachingSource(snapshot, p, hit, raw)
  // Only explicit pattern keys can accumulate multiple occurrences. A lemma
  // from morphology alone is not evidence that two occurrences mean the same.
  const word = hit.category === '单词'
  const key = word ? JSON.stringify([source.articleId, source.articleVersion, p, hit.start, hit.end])
    : hit.category + ':' + hit.title
  const details = word ? [
    hit.verbInfo?.group,
    hit.compound && (hit.pendingCompound ? '构词候选　' : '构词　') + hit.compound.slice(0, 2).join(' ＋ '),
    hit.ambiguous ? '行く／行う，需看上下文' : !hit.isolated && hit.steps.length > 1 && hit.steps.join(' → '),
    hit.roles.join(' · '),
  ].filter(Boolean).join('\n') : ''
  return {
    id: (word ? 'span:' : 'card:') + 'teaching:' + key,
    title: hit.ambiguous ? hit.quote : hit.title,
    // Preserve a source fragment as a quotation. It is not a dictionary head.
    category: hit.isolated ? '句子' : hit.category, pos: hit.isolated ? '' : hit.label || '', text: details,
    reading: hit.verbInfo?.reading ?? (word && hit.lemma === hit.quote ? hit.kana : ''),
    meaning: hit.meaning || '', link: '', sources: [source],
  }
}
