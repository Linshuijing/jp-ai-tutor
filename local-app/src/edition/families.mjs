import { heading } from './catalog.mjs'
const fields = {
  词性: '名代数动形ナ副连体助辅叹前后组法',
  活用: '五一三',
  自他: '自他',
  构词: '复サ',
  语法功能: '条因转目推传限变许义比时敬',
  存疑: '疑',
}
const labels = Object.fromEntries(
  '名名词 代代词 数数词 动动词 五五段 一一段 三不规则 自自动词 他他动词 ササ变名词 复复合动词 形イ形容词 ナナ形容词 副副词 连接续词 体连体词 助助词 辅助动词 叹感叹词 前接头词 后接尾词 组词组 条条件 因原因 转转折 目目的 推推测 传传闻 限限定 变变化 许许可 义义务 比比较 时时间 敬敬语 法语法 疑存疑'
    .split(' ')
    .map((v) => [v[0], v.slice(1)]),
)
export function describe(v) {
  return v ? [...v.labels].map((t) => labels[t]).join(' · ') : '暂无结果'
}
export function compare(votes) {
  const seen = votes.filter(Boolean)
  if (seen.length < 2) return []
  const diff = Object.entries(fields)
    .filter(
      ([, codes]) =>
        new Set(seen.map((v) => [...codes].filter((t) => v.labels.includes(t)).join(''))).size > 1,
    )
    .map(([key]) => key)
  if (new Set(seen.map((v) => JSON.stringify(v.parts))).size > 1) diff.push('拆分')
  return diff
}
// Missing labels are not negative votes. Multi-label sets may overlap.
export function conflicts(votes) {
  const seen = votes.filter(Boolean)
  const result = []
  for (const key of ['活用', '自他']) {
    const sets = seen
      .map((v) => [...fields[key]].filter((t) => v.labels.includes(t)))
      .filter((a) => a.length)
    if (sets.some((a, i) => sets.slice(i + 1).some((b) => !a.some((t) => b.includes(t))))) result.push(key)
  }
  if (new Set(seen.filter((v) => v.parts).map((v) => JSON.stringify(v.parts))).size > 1) result.push('拆分')
  return result
}
const same = (a, b) => JSON.stringify([...new Set(a ?? [])].sort()) === JSON.stringify(b)
export function buildFamilies(index, taxonomy, snapshot) {
  const byId = new Map(),
    family = new Map(),
    reviews = new Map(),
    labelsById = new Map()
  for (const row of snapshot?.rows ?? []) {
    const diff = compare(row.votes)
    const parts = row.votes[0]?.parts
    const consensus =
      parts && row.votes.every((v) => JSON.stringify(v?.parts) === JSON.stringify(parts)) ? parts : null
    const review = { ...row, diff, consensus, conflicts: conflicts(row.votes) }
    for (const id of row.ids) reviews.set(id, review)
  }
  function member(key, c) {
    if (!family.has(key)) family.set(key, new Map())
    const group = family.get(key)
    if (!group.has(heading(c)) || c.id.startsWith('db:')) group.set(heading(c), c.id)
  }
  for (const { card: c } of index) {
    const r = taxonomy.get(c.id)
    const review = reviews.get(c.id)
    const groups = new Set()
    const parts = r.parts.filter((p) => p.sure)
    if (review) {
      const stale =
        review.title !== c.title.replace(/（[a-zA-Z /,.-]+）|[（(](传闻|样态)[）)]|-adjectives/gu, '') ||
        !same(
          c.reads?.filter((x) => /^[ぁ-ヿー]+$/u.test(x)),
          review.reads,
        ) ||
        !same(c.pos, review.pos)
      byId.set(c.id, { ...review, stale })
      if (stale) groups.add('记录已变更')
      else {
        if (review.votes[2]) groups.add('Sol 已审')
        if (review.alternate) {
          groups.add('千问替代复核')
          if (review.votes[1] && !review.votes[0] && !review.votes[2]) groups.add('仅替代补齐双审')
        }
        if (review.votes[1] && (review.votes[0] || review.votes[2])) {
          groups.add('已双审')
          if (!review.diff.length) groups.add('标签一致')
        }
        if (review.diff.length) groups.add('存在分歧')
        if (review.conflicts.length) groups.add('明确冲突')
        if (review.diff.length && !review.conflicts.length) groups.add('标注差异')
        if (review.votes.some((v) => v?.labels.includes('疑'))) groups.add('模型存疑')
        for (const key of review.diff) groups.add(key + '分歧')
        if (review.consensus && !parts.length) groups.add('三方同拆')
      }
    }
    for (const { a, b } of parts) {
      groups.add('前项 ' + a)
      groups.add('后项 ' + b)
      member('前项 ' + a, c)
      member('后项 ' + b, c)
    }
    labelsById.set(c.id, groups)
  }
  return { family, byId, labelsById }
}
