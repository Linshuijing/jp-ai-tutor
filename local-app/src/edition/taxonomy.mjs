import { fixed } from './compounds.mjs'
import { connect, functionsFor } from './semantics.mjs'
import { forms, heading } from './catalog.mjs'
const labels = { near: '近音', form: '同形异读', homophone: '同音', sense: '近义' }
const grammar = [
  ['条件', /条件|如果|假如|只要|一旦/],
  ['原因', /原因|理由|因为|由于/],
  ['转折让步', /让步|转折|尽管|虽然|即使/],
  ['推测判断', /推测|推量|好像|似乎|看来|传闻/],
  ['时间顺序', /时间|之前|之后|期间|一边|一…就/],
  ['变化习惯', /变化|习惯|变得|ように(なる|する)/],
  ['比较程度', /程度|比较|越…|ほど/],
  ['目的', /目的|为了/],
  ['限定强调', /限定|强调|仅仅|只有/],
  ['义务禁止', /必须|禁止|不得不|不允许/],
  ['敬语', /尊敬|谦让|敬语|自谦/],
]
const pairs =
  '開く 開ける|閉まる 閉める|始まる 始める|止まる 止める|集まる 集める|変わる 変える|壊れる 壊す|増える 増やす|減る 減らす|上がる 上げる|下がる 下げる|入る 入れる|出る 出す|落ちる 落とす|決まる 決める|続く 続ける|残る 残す|付く 付ける|消える 消す|伝わる 伝える|届く 届ける|育つ 育てる|建つ 建てる|直る 直す|見つかる 見つける|戻る 戻す|並ぶ 並べる|動く 動かす|流れる 流す|焼ける 焼く|冷える 冷やす|掛かる 掛ける'
    .split('|')
    .map((x) => x.split(' '))
const cache = new WeakMap()
export function classify(index) {
  if (cache.has(index)) return cache.get(index)
  const records = new Map(),
    verbs = new Map(),
    stems = new Map(),
    readings = new Map()
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, new Set())
    map.get(key).add(value)
  }
  for (const { card: c, classes } of index) {
    const t = heading(c),
      tags = new Set(),
      r = { tags, frames: [], relations: [], groups: [], parts: [], loans: [], functions: [] }
    records.set(c.id, r)
    if (c.reason) tags.add('来源待核')
    if (!c.senses?.some((s) => s?.trim())) tags.add('无独立释义')
    if (c.meanings?.length) tags.add('已分义')
    if (c.kind === '语法') {
      const text = [t, ...(c.senses ?? [])].join(' ')
      r.functions = [
        ...new Set([
          ...functionsFor(t),
          ...grammar.filter(([, pattern]) => pattern.test(text)).map(([k]) => k),
        ]),
      ]
      for (const k of r.functions) tags.add(k)
      if (!r.functions.length) tags.add('功能待定')
      continue
    }
    if (c.kind !== '词汇') continue
    const pos = (c.pos ?? []).join(',').split(/[,·、]/)
    const has = (re) => pos.some((p) => re.test(p))
    if (classes.includes('动词')) {
      add(verbs, t, c.id)
      const first = has(/^v5|动1|五段/),
        second = has(/^v1|动2|一段/),
        third =
          has(/^vs|^vk|动3|サ变|カ变/) ||
          ['する', '来る'].includes(t) ||
          (/[一-龯ァ-ヶ]する$/u.test(t) && !first && !second)
      if (first) tags.add('一类 · 五段')
      if (second) tags.add('二类 · 一段')
      if (third) tags.add('三类 · 不规则')
      if (!first && !second && !third) tags.add('活用待定')
      if (has(/^vi$|自动|自他动|自動/)) tags.add('自动词')
      if (has(/^vt$|他动|他動/)) tags.add('他动词')
      if (tags.has('自动词') && tags.has('他动词')) tags.add('自他均有记录')
      if (!tags.has('自动词') && !tags.has('他动词')) tags.add('自他待定')
      if (third && classes.includes('名词')) tags.add('サ变名词')
      const stem = forms(c)['ます形']?.slice(0, -2)
      if (stem && /\p{Script=Han}/u.test(stem)) add(stems, stem, t)
    }
    if (classes.length > 1) tags.add('多词性')
    if ((c.reads?.length ?? 0) > 1) tags.add('多读音')
    for (const k of c.reads ?? []) if (k) add(readings, k, t)
    if (/^[ァ-ヺー・]+$/u.test(t)) tags.add('片假名表记')
    if (/^(.{1,4})\1$/u.test(t)) tags.add('叠词形式')
    for (const row of c.comparisons ?? []) {
      if (row.category === 'loan') {
        tags.add('外来语')
        r.loans.push(row)
      }
      for (const group of row.groups) {
        if (!r.groups.some((g) => g.id === group.id)) r.groups.push(group)
        for (const k of group.types) if (labels[k]) tags.add(labels[k])
      }
    }
    if (r.groups.length) tags.add('易混辨析')
  }
  // Only copy a classification suggestion across identical spellings and single readings.
  const byId = new Map(index.map(({ card }) => [card.id, card]))
  for (const ids of verbs.values())
    for (const id of ids) {
      const c = byId.get(id),
        r = records.get(id)
      r.suggestions = []
      if (c.reads?.length !== 1 || !c.reads[0]) continue
      const peers = [...ids].filter(
        (k) => k !== id && byId.get(k).reads?.length === 1 && byId.get(k).reads[0] === c.reads[0],
      )
      for (const [pending, options] of [
        ['活用待定', ['一类 · 五段', '二类 · 一段', '三类 · 不规则']],
        ['自他待定', ['自动词', '他动词']],
      ]) {
        if (!r.tags.has(pending)) continue
        const possible = options.filter((o) => peers.some((k) => records.get(k).tags.has(o)))
        if (possible.length === 1) r.suggestions.push(possible[0])
      }
      if (r.suggestions.length) r.tags.add('有分类建议')
    }
  function relate(a, b, type) {
    if (!verbs.has(b)) return
    for (const id of verbs.get(a) ?? []) {
      const r = records.get(id)
      if (!r.relations.some((x) => x.title === b && x.type === type)) r.relations.push({ title: b, type })
      if (type === '自他对应') r.tags.add('自他对应')
      else r.tags.add('参与构词')
    }
  }
  for (const [a, b] of pairs) {
    relate(a, b, '自他对应')
    relate(b, a, '自他对应')
  }
  for (const [t, ids] of verbs) {
    if (['出来る', '持て成す', '召し上がる'].includes(t)) continue
    const parts = []
    if (fixed.has(t)) parts.push(fixed.get(t))
    else
      for (let i = 1; i < t.length; i++) {
        const stem = t.slice(0, i),
          b = t.slice(i)
        if (!verbs.has(b) || !/^\p{Script=Han}/u.test(b)) continue
        for (const a of stems.get(stem) ?? []) parts.push([a, b, stem])
      }
    if (!parts.length) continue
    const sure = fixed.has(t)
    for (const id of ids) {
      const r = records.get(id)
      r.tags.add(sure ? '复合动词' : '复合候选')
      r.parts = parts.map(([a, b, stem]) => ({ a, b, stem, sure }))
    }
    for (const [a, b] of parts) {
      relate(a, t, sure ? '作前项' : '前项候选')
      relate(b, t, sure ? '作后项' : '后项候选')
    }
  }
  for (const { card } of index) {
    const r = records.get(card.id)
    r.sounds = [...new Set((card.reads ?? []).flatMap((k) => [...(readings.get(k) ?? [])]))].filter(
      (t) => t !== heading(card),
    )
    if (r.sounds.length) r.tags.add('同读音词头')
  }
  connect(index, records, heading)
  cache.set(index, records)
  return records
}
