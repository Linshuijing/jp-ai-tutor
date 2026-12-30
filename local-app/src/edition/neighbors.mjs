import { heading, groupHeads } from './catalog.mjs'
import { classify } from './taxonomy.mjs'
import { book } from './lookup.mjs'

// Only navigation. The starting card and each destination retain their original IDs.
const memo = new WeakMap()
export function neighborhood(index) {
  if (memo.has(index)) return memo.get(index)
  const records = classify(index)
  const heads = new Map(groupHeads(index.map((x) => x.card)).map((g) => [heading(g[0]), g]))
  const cards = new Map(index.map((x) => [x.card.id, x.card]))
  const classes = new Map(index.map((x) => [x.card.id, x.classes.filter((t) => t !== '其他或待定')]))
  const sentences = new Map(),
    sources = new Map(),
    families = new Map()
  const add = (map, key, c) => {
    if (!map.has(key)) map.set(key, new Set())
    map.get(key).add(c)
  }
  for (const { card: c } of index) {
    for (const part of records.get(c.id).parts.filter((x) => x.sure)) {
      add(families, '前项 ' + part.a, c)
      add(families, '后项 ' + part.b, c)
    }
    for (const { anchor: a } of c.refs ?? []) {
      const s = book(a.articleId)?.snapshot
      if (!s || s.articleVersion !== a.articleVersion) continue
      const { p, start, end, quote } = a.raw[0],
        text = s.paragraphs[p]
      if (text?.slice(start, end) !== quote) continue
      const key = JSON.stringify([
        a.articleId,
        a.articleVersion,
        p,
        text.slice(0, start).split(/[。！？]/u).length,
      ])
      add(sentences, key, c)
      add(sources, c.id, key)
    }
  }
  function links(c) {
    const r = records.get(c.id),
      found = new Map()
    if (!r) return []
    function edge(other, type, note = '') {
      if (!other || heading(other) === heading(c)) return
      const prior = found.get(heading(other))
      if(prior){
        if(!prior.note && note && type===prior.type) prior.note=note
        return
      }
      found.set(heading(other), { card: other, type, note })
    }
    function word(title, type, note = '', kind) {
      const group = heads.get(heading({ title })) ?? []
      const matches = group.filter((x) => !kind || x.kind === kind)
      if (matches.length) edge(matches.find(x=>x.id.startsWith('db:')) ?? matches[0], type, note)
    }
    const peers = c.id.startsWith('db:')
      ? (heads.get(heading(c)) ?? []).filter((x) => {
          if (
            !x.refs?.length ||
            c.kind !== x.kind ||
            c.reads?.length !== 1 ||
            x.reads?.length !== 1 ||
            c.reads[0] !== x.reads[0]
          )
            return false
          const a = classes.get(c.id),
            b = classes.get(x.id)
          return a.length <= 1 && b.length <= 1 && (!a.length || !b.length || a[0] === b[0])
        })
      : []
    const refs = [c, ...peers]
    for (const source of refs)
      for (const l of source.links ?? [])
        edge(cards.get(l.id), l.type, (source === c ? '' : '原文 · ') + (l.note ?? ''))
    for (const { a, b, stem, sure } of r.parts)
      if (sure) {
        const note = a + ' → ' + stem + ' ＋ ' + b
        word(a, '前项', note, '词汇')
        word(b, '后项', note, '词汇')
      }
    for (const x of r.relations) if (!x.type.includes('候选')) word(x.title, x.type, x.note ?? '', c.kind)
    for (const f of r.frames) for (const t of f.others) word(t, '搭配', f.phrase + ' · ' + f.meaning)
    for (const g of r.groups)
      for (const m of g.members) {
        const match = heads.get(heading(m))?.find((x) => x.reads?.includes(m.reading))
        edge(match, '易混', g.contrast || g.title)
      }
    for (const { a, b, sure } of r.parts)
      if (sure)
        for (const k of ['前项 ' + a, '后项 ' + b]) {
          for (const other of families.get(k) ?? []) edge(other, '同' + k.slice(0, 2), k)
        }
    for (const t of r.sounds) word(t, '同音')
    // At most two contextual neighbors. They are occurrences, never synonym claims.
    let remaining = 2
    for (const source of refs)
      for (const key of sources.get(source.id) ?? []) {
        if (!remaining) break
        for (const other of sentences.get(key)) {
          if (!remaining) break
          if (
            heading(other) === heading(c) ||
            found.has(heading(other)) ||
            !/[一-龯ァ-ヶ]/u.test(other.title)
          )
            continue
          edge(other, '同句', book(JSON.parse(key)[0]).title)
          remaining--
        }
      }
    return [...found.values()]
  }
  memo.set(index, links)
  return links
}
