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
