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
const components =
  '湧く 湧き 出る|書く 書き 始める|読む 読み 終える|思う 思い 出す|取る 取り 出す|引く 引き 出す|書く 書き 込む|申す 申し 込む|飛ぶ 飛び 込む|落ちる 落ち 込む|持つ 持ち 帰る|見る 見 上げる|見る 見 直す|取る 取り 消す|取る 取り 上げる|話す 話し 合う|付く 付き 合う|乗る 乗り 換える|振る 振り 返る|繰る 繰り 返す|張る 張り 切る|立つ 立ち 上がる|引く 引き 越す|考える 考え 出す|出る 出 会う|受ける 受け 取る|受ける 受け 入れる|差す 差し 上げる|呼ぶ 呼び 出す|走る 走り 出す|作る 作り 出す|見せる 見せ 付ける|取る 取り 戻す|読む 読み 始める|読む 読み 込む'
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
  const fixed = new Map()
  for (const [a, stem, b] of components) fixed.set(stem + b, [a, b, stem])
  // Explicit combinations only. A productive stem does not license every possible suffix.
  for (const row of [
    '書く 書き 出す 直す 続ける 連ねる 上げる 取る 留める',
    '読む 読み 取る 上げる 比べる 返す',
    '聞く 聞き 直す 出す 逃す',
    '言う 言い 換える 出す 切る 続ける 張る 渡す 聞かせる 返す 放つ 付ける 伝える 残す 直す 表す',
    '取る 取り 押さえる 巻く 込む 除く 組む 替える 入れる 付く 立てる 下げる 乱す 付ける 寄せる 扱う 次ぐ 決める 混ぜる 調べる 返す',
    '受ける 受け 継ぐ 止める 持つ 続ける 付ける',
    '引く 引き 起こす 受ける 締める 渡す 付ける 返す 離す 上げる 下がる 下げる 伸ばす 取る 止める 継ぐ',
    '見る 見 慣れる 極める 受ける 送る 張る 定める 渡す 当たる 逃す 入る 抜く 分ける 落とす 下ろす 付ける 切る 合わせる 回す 回る 守る 据える 掛ける 損なう 破る 積もる 習う 誤る 込む 返す 過ごす 違える',
    '思う 思い 起こす 込む 続ける 当たる 悩む 浮かべる 立つ 浮かぶ 付く',
    '持つ 持ち 合う 合わせる 出す 続ける 歩く 上げる',
    '乗る 乗り 越える 込む 出す 入れる',
    '飛ぶ 飛び 上がる 回る 起きる 跳ねる',
    '考える 考え 直す',
    '貸す 貸し 出す',
    '話す 話し 掛ける 込む',
    '走る 走り 回る',
    '降る 降り 出す 続く',
    '飲む 飲み 込む',
    '泣く 泣き 出す',
    '食べる 食べ 過ぎる',
    '探す 探し 出す',
    '学ぶ 学び 合う',
    '売れる 売れ 残る',
    '切る 切り 取る',
    '使う 使い 果たす 慣れる 込む 続ける 分ける',
  ]) {
    const [a, stem, ...tails] = row.split(' ')
    for (const b of tails) fixed.set(stem + b, [a, b, stem])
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
