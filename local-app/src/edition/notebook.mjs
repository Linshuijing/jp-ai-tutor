import { anchorKey, book, confirm, ref, usage } from './lookup.mjs'
import { nearby, wordClasses, normalize } from './catalog.mjs'
import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'
import { isDeepStrictEqual as same } from './equal.mjs'

export const categories = ['单词', '语法', '词组', '句子', '待整理']
export const blank = { title: '', reading: '', meaning: '', category: '单词', pos: '', link: '', text: '' }
export const fieldsOf = ({ id, sources, ...fields }) => fields
const check = (ok, msg = '笔记内容不完整') => {
  if (!ok) throw Error(msg)
}
const label = (kind) => ({ 语法: '语法', 活用: '语法', 搭配: '词组', 词汇: '单词' })[kind] ?? '待整理'
const posName = (pos) =>
  pos === 'サ变动词'
    ? '动词'
    : /接尾|接头|接頭/.test(pos)
      ? pos
      : wordClasses({ kind: '词汇', pos: [pos] })[0]
const quote = (a) => a.expanded.map((x) => x.quote).join('…')
// A lookup suggestion never replaces a saved usage or its FSRS identity.
export function grammarMatches(index, note) {
  const hint = { 'usage:D1': 'そうだ（传闻）', 'usage:D2': 'そうだ（样态）' }[note.id]
  const key = (s) => normalize(s).replace(/[.…]/gu, '')
  const target = key(hint || note.title)
  if (!target) return []
  return index
    .filter(({ card }) => card.kind === '语法' && card.id.startsWith('db:') && key(card.title) === target)
    .map((x) => x.card)
}
export function fromCard(c) {
  const category = label(c.kind),
    pos = wordClasses(c)
  return {
    ...blank,
    id: 'card:' + c.id,
    link: c.id,
    title: c.title,
    category,
    pos: pos.length === 1 ? pos[0] : '',
    reading: c.reads?.join('、') || '',
    meaning: (c.senses ?? []).join('；').slice(0, 2000),
    sources: [],
  }
}
// Explicit per-source decisions. A spelling, reading or loose translation alone never binds a note.
const approvedGloss = new Map([
  ['sample:492d1dccd0973f94', { '存在，有': 'aru.exist', '有，存在': 'aru.exist', 有: 'aru.exist' }],
  ['sample:c8a7e7c0b13ecfb2', { '某个，某': 'aru.some', 某个: 'aru.some' }],
  ['sample:b3f8b5e5bbf81ab3', { '划算的，优惠的': 'otoku.value' }],
  ['sample:103990d036d9bf70', { 里面: 'naka.inside', 之中: 'naka.inside' }],
  ['sample:6e37cc7e6ad787bb', { 听说: 'sou.hearsay' }],
  ['sample:9e25e4c2e6e2390e', { '听说……': 'sou.hearsay' }],
  ['text:かける:动词:拨打了', { 拨打了: 'kakeru.call' }],
  ['text:かける:动词:戴上', { 戴上: 'kakeru.wear' }],
  ['text:かける:动词:花费了', { 花费了: 'kakeru.spend' }],
  ['text:掛ける:动词:挂上', { 挂上: 'kakeru.hang' }],
])
export function senseKey(c, meaning) {
  const table = approvedGloss.get(c.id)
  return table && Object.hasOwn(table, meaning) ? 'card:standard:' + table[meaning] : null
}
// A source-level sense is not a verified scheduling target. Stable under list reordering.
export function senseOptions(c) {
  if (c.meanings?.length)
    return c.meanings.map(({ key, reading, pos, meaning, text }) => ({
      ...fromCard(c),
      id: 'card:standard:' + key,
      reading,
      meaning,
      text,
      ...(pos === '语法' ? { pos: '', category: '语法' } : { pos }),
    }))
  const values = c.patterns?.length
    ? c.patterns.map((x) => [x[1], x[2]])
    : (c.senses ?? []).map((s) => [s, ''])
  const options = new Map()
  for (const [value, formation] of values) {
    const meaning = value?.trim()
    if (!meaning) continue
    const base = fromCard(c)
    const id = senseKey(c, meaning) ?? 'card:sense:' + JSON.stringify([c.id, meaning, formation || ''])
    if (id.length > 2000 || meaning.length > 2000) continue
    options.set(id, {
      ...base,
      id,
      meaning,
      text: (formation || '').slice(0, 2000),
      reading: c.reads?.length === 1 ? base.reading : '',
    })
  }
  if (
    !approvedGloss.has(c.id) &&
    options.size === 1 &&
    (c.senses?.length ?? 0) === 1 &&
    !c.patterns?.length
  )
    return [fromCard(c)]
  return [...options.values()]
}
export function groupNotes(notes) {
  const groups = new Map()
  for (const n of notes) {
    const key =
      n.category === '句子' || n.category === '待整理'
        ? n.id
        : JSON.stringify([n.category, n.title.normalize('NFKC').trim()])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(n)
  }
  return [...groups.values()]
}
export function fromSelection(r) {
  const a = ref({ ...r, expanded: r.expanded ?? r.raw })
  const article = book(a.articleId),
    { p, start, end } = a.raw[0]
  validateAnchor(a, article.snapshot)
  if (r.target) {
    const id = r.target.usageId,
      u = usage(id),
      pos = r.candidates[0].pos
    const category =
      ['A3', 'A4', 'C6'].includes(id) || pos === '语法'
        ? '语法'
        : pos === '搭配' || ['C2', 'C3', 'C4'].includes(id)
          ? '词组'
          : '单词'
    return {
      ...blank,
      id: 'usage:' + id,
      category,
      title:
        category === '词组' && id !== 'F1'
          ? { C2: '電話をかける', C3: '時間をかける', C4: '眼鏡をかける' }[id]
          : u.lemma,
      pos: category === '单词' ? posName(pos) : '',
      reading: { C2: 'でんわをかける', C3: 'じかんをかける', C4: 'めがねをかける' }[id] || u.reading || '',
      meaning: u.meaningZh,
      sources: [a],
    }
  }
  const item = nearby(article, p, start, end).find(
    (x) => same([x.span], a.expanded) && (r.cardId ? x.card.id === r.cardId : x.card.kind === '词汇'),
  )
  if (item && !r.paragraphGuide && (r.gloss || r.cardId)) {
    const n = fromCard(item.card)
    return {
      ...n,
      meaning: item.ref.meaning || n.meaning,
      reading: r.headReading || n.reading,
      sources: [a],
    }
  }
  return {
    ...blank,
    id: 'span:' + anchorKey(a),
    title: quote(a),
    category: r.paragraphGuide ? '句子' : '待整理',
    meaning:
      r.paragraphGuide && start === 0 && end === article.snapshot.paragraphs[p].length
        ? article.translations[p]
        : '',
    sources: [a],
  }
}
export function favoriteNote(f) {
  const base = fromSelection(confirm(f.sources[0]))
  return { ...base, ...f.meta, text: f.note, sources: f.sources }
}
export function clipNote(a) {
  const { p, start, end } = a.raw[0],
    article = book(a.articleId)
  const row = nearby(article, p, start, end).find((h) => same([h.span], a.expanded))
  const full = start === 0 && end === article.snapshot.paragraphs[p].length
  const base =
    row && !full
      ? fromCard(row.card)
      : fromSelection({ ...a, paragraphGuide: full || /[。？！]$/u.test(quote(a)) })
  return { ...base, id: 'clip:' + anchorKey(a), sources: [a] }
}
export function listNotes(data) {
  return [
    ...(data.notebook ?? []),
    ...data.favorites.filter((f) => f.active).map(favoriteNote),
    ...data.clips.map(clipNote),
  ]
}
export function validateFields(fields) {
  const limits = { title: 4000, reading: 500, meaning: 2000, category: 8, pos: 40, link: 1000, text: 2000 }
  check(fields && Object.keys(fields).length === Object.keys(limits).length)
  for (const [key, max] of Object.entries(limits))
    check(typeof fields[key] === 'string' && fields[key].length <= max)
  check(fields.title.trim() && categories.includes(fields.category))
  check(!fields.link || /^(db|sample|part|text):/.test(fields.link))
}
export function validateNotebook(data) {
  const list = data.notebook ?? []
  check(Array.isArray(list) && new Set(list.map((n) => n.id)).size === list.length)
  for (const { id, sources, ...fields } of list) {
    check(typeof id === 'string' && /^(manual|card|span|converted):./.test(id) && id.length <= 2000)
    validateFields(fields)
    check(Array.isArray(sources) && new Set(sources.map(anchorKey)).size === sources.length)
    for (const a of sources) {
      check(a.raw.length === 1)
      validateAnchor(a, book(a.articleId).snapshot)
    }
  }
  for (const f of data.favorites)
    if (Object.hasOwn(f, 'meta')) {
      check(f.meta && !Object.hasOwn(f.meta, 'text'))
      validateFields({ ...f.meta, text: f.note })
    }
}
export function changeNotebook(data, action) {
  const { id, previous } = action
  const actual = listNotes(data).find((n) => n.id === id)
  if (action.type === 'collect') {
    if (action.manual) check(!actual, '笔记已经存在')
    const n = structuredClone(action.item)
    check(n.id === id && !id.startsWith('usage:'))
    if (actual) {
      for (const a of n.sources)
        if (!actual.sources.some((b) => anchorKey(a) === anchorKey(b))) actual.sources.push(a)
    } else (data.notebook ??= []).unshift(n)
  } else {
    check(actual && same(actual, previous), '笔记已在其他窗口更改，请重新打开')
    const remove = action.type === 'discard'
    if (!remove) validateFields(action.fields)
    if (id.startsWith('usage:')) {
      const f = data.favorites.find((f) => 'usage:' + f.target.usageId === id)
      if (remove) f.active = false
      else {
        const { text, ...meta } = action.fields
        f.note = text
        f.meta = meta
      }
    } else if (id.startsWith('clip:')) {
      data.clips = data.clips.filter((a) => 'clip:' + anchorKey(a) !== id)
      if (!remove) {
        const converted = 'converted:' + id
        check(!data.notebook?.some((n) => n.id === converted), '该出处已有笔记，请先核对')
        ;(data.notebook ??= []).unshift({ id: converted, sources: actual.sources, ...action.fields })
      }
    } else if (remove) data.notebook = data.notebook.filter((n) => n.id !== id)
    else Object.assign(actual, action.fields)
  }
  validateNotebook(data)
}
export function searchNotes(notes, query, category, pos) {
  const key = normalize(query)
  return notes.filter(
    (n) =>
      (!category || n.category === category) &&
      (!pos || n.pos === pos) &&
      (!key ||
        [
          n.title,
          n.reading,
          n.meaning,
          n.text,
          n.pos,
          ...n.sources.flatMap((a) => [book(a.articleId).title, quote(a)]),
        ].some((s) => normalize(s).includes(key))),
  )
}

export const noteKey = (n) =>
  JSON.stringify([
    n.category,
    n.title.normalize('NFKC').trim(),
    n.reading.trim(),
    n.pos.trim(),
    n.meaning.trim(),
    n.text.trim(),
  ])
export function importNotes(data, items) {
  check(Array.isArray(items) && items.length > 0 && items.length <= 24)
  const keys = new Set(listNotes(data).map(noteKey))
  const ids = new Set(listNotes(data).map((n) => n.id))
  for (const { id, ...fields } of items) {
    validateFields(fields)
    check(/^manual:./.test(id) && !ids.has(id) && !fields.link)
    check(!keys.has(noteKey(fields)), '有重复笔记，请核对后再导入')
    keys.add(noteKey(fields))
    ids.add(id)
  }
  ;(data.notebook ??= []).unshift(...items.map((item) => ({ ...item, sources: [] })))
  validateNotebook(data)
}

export function readingNote(result) {
  const note = fromSelection(result)
  if (!note.id.startsWith('card:') || !note.meaning) return note
  const { p, start, end } = result.raw[0]
  const hit = nearby(book(result.articleId), p, start, end).find(
    (x) => x.card.id === note.link && same([x.span], note.sources[0].expanded),
  )
  if (!hit) return note
  const fixed = senseKey(hit.card, note.meaning.trim())
  if (fixed) return { ...note, id: fixed }
  const matches = senseOptions(hit.card).filter((n) => n.meaning === note.meaning.trim())
  if (matches.length === 1) return { ...note, id: matches[0].id }
  // Keep an unlisted gloss attached to its occurrence rather than defaulting to the first sense.
  return { ...note, id: 'span:' + anchorKey(note.sources[0]) }
}
