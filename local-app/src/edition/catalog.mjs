import { extensions, grammarForms, surfaceLabel } from './inflections.mjs'
import sample from '../n2/sample.json' with { type: 'json' }
import { library, book, hints } from './lookup.mjs'
import { annotations } from './annotations.mjs'
import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'

export function normalize(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[〜~\s]/gu, '')
    .replace(/[ァ-ヶ]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
}

function source(a, p, start, end, meaning, note = '') {
  const { articleId, articleVersion, paragraphs } = a.snapshot
  const raw = [{ p, start, end, quote: paragraphs[p].slice(start, end) }]
  const anchor = { articleId, articleVersion, raw, expanded: raw }
  validateAnchor(anchor, a.snapshot)
  return { anchor, meaning, note }
}
const distinct = (values) => [...new Set(values.filter(Boolean))]
const originals = new Map()
for (const a of library) {
  const { articleId, articleVersion, paragraphs } = a.snapshot
  const rows = annotations[articleId + '@' + articleVersion]
  if (!rows) continue
  rows.forEach((row, p) => {
    for (const item of row.split('|')) {
      const [surface, reading, meaning, lemma = '-', pos = '名词'] = item.split(' ')
      const title = lemma === '-' ? surface : lemma
      const kind = ['语法', '搭配'].includes(pos) ? pos : '词汇'
      const id = ['text', title, pos, meaning].join(':')
      const card = originals.get(id) ?? {
        id,
        title,
        kind,
        pos: [pos],
        reads: [],
        senses: [meaning],
        refs: [],
      }
      if (title === surface) card.reads = distinct([...card.reads, reading])
      const text = paragraphs[p]
      if (!text.includes(surface)) throw Error(articleId + ' ' + p + ' ' + surface)
      for (let i = text.indexOf(surface); i >= 0; i = text.indexOf(surface, i + surface.length)) {
        card.refs.push({ ...source(a, p, i, i + surface.length, meaning), reading })
      }
      originals.set(id, card)
    }
  })
}
// Only fill the remaining, explicitly enumerated function words in the versioned originals.
// Never match a particle inside the surface of another annotated word.
const particles = {
  の: '连接名词，表示所属或修饰',
  に: '标出时间、位置、对象或变化结果',
  で: '标出动作发生的地点',
  を: '标出动作的对象',
  は: '提示话题或对比',
  が: '提示主语',
  へ: '标出方向、目的地或收件人',
  と: '标出同伴、引用内容或前后相接的动作',
  も: '表示也、连……都',
  から: '表示起点',
  だけ: '限定范围或程度',
  ね: '征求认同，缓和语气',
  のよ: '带有说明或强调的语气',
  のも: '把前面的动作名词化，再用も提示',
  のが: '将前面的动作作为主语',
  には: '提示地点或范围',
  にも: '在所指范围上追加强调',
  では: '提示发生场所',
  だった: '判断助动词だ的过去式',
  だ: '表示判断',
  前に: '在……之前',
  ある: '表示存在',
}
for (const a of library) {
  const { articleId, articleVersion, paragraphs } = a.snapshot
  if (!annotations[articleId + '@' + articleVersion]) continue
  for (const [p, t] of paragraphs.entries()) {
    const mask = t.split('')
    const known = [...originals.values()]
      .flatMap((c) => c.refs)
      .filter((r) => r.anchor.articleId === articleId)
      .map((r) => r.anchor.raw[0])
    for (const s of [...known, ...hints(a).flatMap((h) => h.expanded)])
      if (s.p === p) mask.fill(' ', s.start, s.end)
    for (const m of mask.join('').matchAll(/[^ 、。「」！？]+/gu)) {
      const title = m[0],
        start = m.index
      if (!particles[title]) continue
      const meaning = title === 'が' && t[start + 1] === '、' ? '连接前后两句，表示转折' : particles[title]
      const id = 'part:' + title + ':' + meaning
      const pos =
        title === 'ある'
          ? '动词'
          : ['だ', 'だった'].includes(title)
            ? '助动词'
            : title === '前に'
              ? '语法'
              : '助词'
      const card = originals.get(id) ?? {
        id,
        title,
        kind: pos === '语法' ? '语法' : '词汇',
        pos: [pos],
        reads: [{ は: 'わ', へ: 'え', を: 'お', 前に: 'まえに' }[title] ?? title],
        senses: [meaning],
        refs: [],
      }
      card.refs.push(source(a, p, start, start + title.length, meaning))
      originals.set(id, card)
    }
  }
}
const supplements = {
  '～そうだ（样态）': '从眼前的迹象判断。动词ます形去ます接そうだ，例如「雨が降りそうだ」。',
  '～ておく': '用动词て形接おく，表示提前准备或让某种状态保持下去。例如「切符を買っておく」。',
  '～なくてはならない':
    '动词ない形去い接くてはならない，表示必须做某事。例如「早く帰らなくてはならない」。',
}
const imported = Object.values(sample.nodes ?? {}).map((n) => {
  const refs = n.refs.map((r) => {
    const a = book('n2-' + r.k),
      row = a.rows[r.i]
    const hit = source(a, r.i, r.start - row.start, r.end - row.start, r.meaning, r.note)
    const word = row.words.find((w) => w.start === r.start && w.end === r.end)?.entry
    return { ...hit, reading: word?.reading, note: r.note || word?.note }
  })
  return {
    id: 'sample:' + n.id,
    title: n.title,
    kind: n.kind,
    reads: [n.reading].filter(Boolean),
    pos: n.id === '8f65333a5fcdc8f3' && n.title === '湧き出る' ? ['自动2'] : [n.pos].filter(Boolean),
    senses: distinct([n.desc, supplements[n.title], ...refs.map((r) => r.meaning)]),
    refs,
  }
})
export const textCards = [...originals.values(), ...imported]
const sampleById = new Map(imported.map((c) => [c.id, c]))
for (const [a, b, type, note] of sample.edges ?? []) {
  const left = sampleById.get('sample:' + a),
    right = sampleById.get('sample:' + b)
  if (!left || !right) continue
  for (const [from, to] of [
    [left, right],
    [right, left],
  ]) {
    from.links ??= []
    from.links.push({ id: to.id, title: to.title, type, note })
  }
}
const byRow = new Map()
for (const card of textCards)
  for (const ref of card.refs) {
    const {
        articleId,
        raw: [span],
      } = ref.anchor,
      key = articleId + ':' + span.p
    if (!byRow.has(key)) byRow.set(key, [])
    byRow.get(key).push({ card, ref, span })
  }
export function nearby(article, p, start, end) {
  const { articleId, articleVersion } = article.snapshot
  const rank = ({ span: s, card }) =>
    (s.start === start && s.end === end ? 0 : s.start <= start && s.end >= end ? 1 : 2) * 10000 +
    (s.end - s.start) * 10 +
    ['词汇', '搭配', '语法', '活用'].indexOf(card.kind)
  return (byRow.get(articleId + ':' + p) ?? [])
    .filter(
      (x) => x.ref.anchor.articleVersion === articleVersion && x.span.start < end && x.span.end > start,
    )
    .sort((a, b) => rank(a) - rank(b))
}
export function contextNote(hit, raw = [hit.span]) {
  const { card, span, ref } = hit
  return {
    ...ref.anchor,
    raw,
    status: 'reading',
    candidates: [],
    cardId: card.id,
    headReading: card.reads[0],
    gloss: {
      text: span.quote,
      lemma: card.title,
      reading: ref.reading,
      pos: card.pos.join('、') || card.kind,
      meaning: ref.meaning,
      note: ref.note,
    },
  }
}

export function forms(card) {
  const t = card.title,
    tags = (card.pos ?? []).join(','),
    stem = t.slice(0, -1)
  if (card.kind !== '词汇') return {}
  if (/助动词|助動詞/.test(tags) && !tags.includes(',')) return {}
  if (/形容动词|形容動詞|形二|ナ形|adj-na/.test(tags) && t !== '同じ')
    return { 连体: t + 'な', 连用: t + 'に', 否定: t + 'ではない', 过去: t + 'だった', 条件: t + 'なら' }
  if (/形容词|形容詞|イ形|adj-i\b/.test(tags) && t.endsWith('い')) {
    const b = t === 'いい' ? 'よ' : stem
    return { 连用: b + 'く', 过去: b + 'かった', 否定: b + 'くない', 连接: b + 'くて', 条件: b + 'ければ' }
  }
  const verb = (m, te, n, h) => ({
    ます形: m + 'ます',
    て形: te,
    た形: te.slice(0, -1) + (te.endsWith('で') ? 'だ' : 'た'),
    ない形: n,
    ば形: h,
    礼貌过去: m + 'ました',
    礼貌否定: m + 'ません',
    过去否定: n.slice(0, -1) + 'かった',
    ている形: te + 'いる',
  })
  if (!/动词|動詞|动[123]|\bv[15sk]/.test(tags)) return {}
  if (t === 'ある') return verb('あり', 'あって', 'ない', 'あれば')
  if (t === '来る') return verb('来', '来て', '来ない', '来れば')
  if (t === '出てくる') return verb('出てき', '出てきて', '出てこない', '出てくれば')
  if (t === 'くる') return verb('き', 'きて', 'こない', 'くれば')
  if (t.endsWith('する')) {
    const b = t.slice(0, -2)
    return verb(b + 'し', b + 'して', b + 'しない', b + 'すれば')
  }
  const one = /\bv1\b|动2|一段/.test(tags),
    five = /\bv5|动1|五段/.test(tags)
  if (one && five) return {}
  if (
    t.endsWith('る') &&
    (one ||
      (!five &&
        '見上げる 掛ける 借りる 見る 訪れる 出る 調べる 欠ける 集める 考える 開ける 読み終える かける まねる 書き始める'
          .split(' ')
          .includes(t)))
  )
    return verb(stem, stem + 'て', stem + 'ない', stem + 'れば')
  const i = 'うくぐすつぬぶむる'.indexOf(t.at(-1))
  if (
    i < 0 ||
    (!five && !card.id.startsWith('text:')) ||
    /くださる|いらっしゃる|おっしゃる|なさる|ござる|問う|請う/.test(t)
  )
    return {}
  const te =
    stem +
    (['行く', 'いく'].includes(t)
      ? 'って'
      : ['って', 'いて', 'いで', 'して', 'って', 'んで', 'んで', 'んで', 'って'][i])
  return verb(
    stem + 'いきぎしちにびみり'[i],
    te,
    t === 'ある' ? 'ない' : stem + 'わかがさたなばまら'[i] + 'ない',
    stem + 'えけげせてねべめれ'[i] + 'ば',
  )
}

const classes = [
  ['接头词',/接頭|接头|^pref$/],
  ['接尾词',/接尾|^suf$|^n-suf$/],
  ['助动词', /助動詞|助动词|aux-v/],
  ['助词', /助詞|助词|prt/],
  ['副词', /副詞|副词|^副$|^adv/],
  ['形容动词', /形容动词|形二|ナ形|形容動詞|adj-na/],
  ['形容词', /形容词|形容詞|イ形|adj-i/],
  ['动词', /^(動詞|动词)|动[123]|^v[15ks]|^vs$|一段|五段/],
  ['接续词', /接続詞|接续词|连词|conj/],
  ['连体词', /連体詞|连体词|adj-pn/],
  ['代词', /代名詞|代词|代名词|^pn$/],
  ['数量词', /数量词|数詞|助数詞|ctr/],
  ['名词', /名詞|名词|^名|^n(,|$)|^n-/],
  ['感叹词', /感動詞|感叹词|感动词|^int$/],
]
export function wordClasses(card) {
  if (card.kind !== '词汇') return []
  const result = distinct(
    (card.pos ?? []).flatMap((tag) =>
      String(tag)
        .split(/[,·]/)
        .map((t) => classes.find(([, regex]) => regex.test(t))?.[0]),
    ),
  )
  return result.length ? result : ['其他或待定']
}
export const filters = [...classes.map((x) => x[0]), '其他或待定']
export function indexCards(cards) {
  return cards.map((card) => {
    const names = distinct([
      card.title,
      ...(card.reads ?? []),
      ...(card.refs?.flatMap((r) => [r.reading, r.anchor.expanded.map((s) => s.quote).join('')]) ?? []),
    ]).map(normalize)
    const variants = Object.values(forms(card)).map(normalize)
    const info = [
      ...(card.senses ?? []),
      ...(card.pos ?? []),
      card.formation,

      ...(card.patterns?.map((x) => x[2]) ?? []),
    ].map(normalize)
    return { card, names, variants, info, classes: wordClasses(card) }
  })
}
export const core = indexCards(textCards)
export function findCards(index, query = '', kind = '', level = '', pos = '') {
  const key = normalize(query),
    buckets = [[], [], [], [], []]
  const bySurface = key.length > 1 && /[ぁ-ヿ\p{Script=Han}]/u.test(key)
    ? matchAt(surfaceTable(index), query.trim(), 0, query.trim().length)?.cards : null
  for (const { card, names, variants, info, classes } of index) {
    if (
      (kind && card.kind !== kind) ||
      (level && !card.levels?.includes(level)) ||
      (pos && !classes.includes(pos))
    )
      continue
    const rank = !key
      ? 0
      : names.includes(key)
        ? card.kind === '活用' && names[0] !== key
          ? 1
          : 0
        : variants.includes(key) || bySurface?.includes(card)
          ? 1
          : names.some((n) => n.startsWith(key))
            ? 2
            : names.some((n) => n.includes(key))
              ? 3
              : info.some((n) => n.includes(key))
                ? 4
                : -1
    if (rank >= 0) buckets[rank].push(card)
  }
  return buckets.flat()
}

// Group spelling for display only. Keep script, reading, senses and saved card IDs distinct.
export const heading = c => c.title.normalize('NFKC').trim().replace(/^[〜~](?=.)/u,'')
export function groupHeads(cards) {
 const groups=new Map()
 for(const c of cards){
   const key=heading(c)
   if(!groups.has(key))groups.set(key,[])
   const group=groups.get(key)
   if(c.id.startsWith('db:')&&!group[0]?.id.startsWith('db:'))group.unshift(c)
   else group.push(c)
 }
 return [...groups.values()]
}

// A surface describes a possible reading in context, never an identity for study.
export function literalForms(card) {
  const head = heading(card)
  const tokens = new Map()
  const put = (token, label) => {
    if (!token || tokens.has(token) || (Array.from(token).length < 2 && !/\p{Script=Han}/u.test(token))) return
    if (!/[\p{Script=Han}ぁ-ヿ]/u.test(token) || /[\s…~〜～/／（）()]/u.test(token)) return
    tokens.set(token, label)
  }
  put(head, '')
  if (card.kind === '语法') {
    for (const part of head.split(/\s+[/／]\s+/u)) {
      const base = part.replace(/^[〜~～]/u, '').replace(/[（(][^）)]+[）)]$/u, '')
      put(base, '句型')
      for (const value of grammarForms(base)) put(value, '句型变化')
    }
  }
  for (const [label, value] of Object.entries(forms(card))) {
    if (head !== 'ある' || !value.startsWith('な')) put(value, label)
  }
  return tokens
}

export function wordSurfaces(card) {
  const all = literalForms(card)
  for (const rule of extensions(card, forms(card))) {
    for (const [tail, name] of rule.tails) {
      const token = rule.base + tail
      if (!all.has(token)) all.set(token, surfaceLabel(rule, name))
    }
  }
  return all
}

const tables = new WeakMap()
function surfaceTable(index) {
  if (tables.has(index)) return tables.get(index)
  const lookup = new Map()
  let max = 0
  const add = (token, item) => {
    if (!lookup.has(token)) lookup.set(token, [])
    lookup.get(token).push(item)
    max = Math.max(max, token.length)
  }
  for (const { card } of index) {
    if (card.kind === '活用') continue
    for (const [token, label] of literalForms(card)) add(token, { card, label })
    for (const rule of extensions(card, forms(card))) add(rule.base, { card, rule })
    // Only literal word annotations can be used as additional spellings.
    // Never let a sentence annotated for grammar become a single dictionary word.
    if (card.kind === '词汇') {
      for (const token of new Set((card.refs ?? []).map((r) => r.anchor.raw[0].quote))) {
        if (token.length >= 2 && token.length <= 24 && !/[\s。、！？]/u.test(token))
          add(token, { card, label: '篇内词形' })
      }
    }
  }
  const table = { lookup, max }
  tables.set(index, table)
  return table
}

function matchAt(table, text, start, exactEnd) {
  const { lookup, max } = table
  let end = start
  const labels = new Map()
  const accept = (card, next, label) => {
    if (next < end || (exactEnd !== undefined && next !== exactEnd)) return
    if (next > end) labels.clear()
    end = next
    if (!labels.has(card)) labels.set(card, label)
  }
  for (let j = Math.min(start + max, exactEnd ?? text.length); j > start; j--) {
    const group = lookup.get(text.slice(start, j))
    if (!group) continue
    for (const { card, rule, label } of group) {
      if (!rule) accept(card, j, label)
      else for (const [tail, name] of rule.tails) {
        if (j + tail.length >= end && text.startsWith(tail, j)) accept(card, j + tail.length, surfaceLabel(rule, name))
      }
    }
  }
  if (!labels.size) return null
  const cards = [...labels.keys()].sort((a, b) => +b.id.startsWith('db:') - +a.id.startsWith('db:'))
  return { start, end, quote: text.slice(start, end), cards, labels }
}

export function exactTerm(index,text,start,end) { return matchAt(surfaceTable(index),text,start,end) }

export function passageTerms(index, text, start, end) {
  const table = surfaceTable(index)
  const hits = []
  for (let i = 0; i < end;) {
    const hit = matchAt(table, text, i)
    if (!hit) {
      i += text.codePointAt(i) > 0xffff ? 2 : 1
      continue
    }
    if (hit.end > start) hits.push(hit)
    i = hit.end
  }
  // Keep an intentionally selected word (e.g. 読んで in 読んでいた)
  // alongside its wider construction. A single tap still expands first.
  if (end - start > 1 && !hits.some((h) => h.start === start && h.end === end)) {
    const exact = matchAt(table, text, start, end)
    if (exact) {
      const containing = hits.find((h) => h.start <= start && h.end >= end)
      if (containing && containing.cards.some((c) => exact.cards.includes(c))) hits.unshift(exact)
      else {
        // Kana within an inflection (e.g. われ in 使われている) can itself be a dictionary
        // headword. Don't present it as a second occurrence in this sentence.
        const fragment = containing && start > containing.start && /^[ぁ-ん]+$/u.test(exact.quote)
          && containing.cards.some((card) => card.kind === '词汇' && containing.labels.get(card))
        if (!fragment || exact.cards.some((c) => c.kind === '语法')) hits.push(exact)
      }
    }
  }
  return hits
}
