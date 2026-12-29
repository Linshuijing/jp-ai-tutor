// Productive endings are kept separate from the basic conjugation chart.
// Each stem points to a small shared list. An ambiguous surface can have several lemmas.
const ongoing = [
  ['いる', 'ている形'],
  ['いた', 'ていた形'],
  ['いない', 'ている的否定'],
  ['いなかった', 'ている的过去否定'],
  ['います', 'ている的礼貌形'],
  ['いました', 'ている的礼貌过去'],
  ['いません', 'ている的礼貌否定'],
  ['いませんでした', 'ている的礼貌过去否定'],
]
const auxiliary = [
  ...ongoing,
  ['しまう', 'てしまう'],
  ['しまった', 'てしまう的过去形'],
  ['しまいます', 'てしまう的礼貌形'],
  ['しまいました', 'てしまう的礼貌过去'],
  ['おく', 'ておく'],
  ['おいた', 'ておく的过去形'],
  ['おきます', 'ておく的礼貌形'],
  ['ある', 'てある'],
  ['あった', 'てある的过去形'],
  ['ください', 'てください'],
]
const derived = [
  ['る', '原形'],
  ['た', '过去'],
  ['て', 'て形'],
  ['れば', '条件'],
  ['ない', '否定'],
  ['なかった', '过去否定'],
  ['なくて', '否定连接'],
  ['なく', '否定连用'],
  ['なければ', '否定条件'],
  ['ます', '礼貌形'],
  ['ました', '礼貌过去'],
  ['ません', '礼貌否定'],
  ['ませんでした', '礼貌过去否定'],
  ...ongoing.map(([tail, label]) => ['て' + tail, label]),
]
const negative = [
  ['なければ', 'ない形的条件'],
  ['なくて', 'ない形的连接'],
  ['なく', 'ない形的连用'],
  ['ないで', 'ないで'],
  ['ずに', 'ずに'],
  ['ず', 'ず'],
]
const polite = [
  ['ませんでした', '礼貌过去否定'],
  ['ましょう', '礼貌意志形'],
  ['ながら', 'ながら'],
  ['たい', '愿望'],
  ['たかった', '愿望的过去形'],
  ['たくない', '愿望的否定'],
]
const nominal = [
  ['する', 'サ变 · 基本形'],
  ['した', 'サ变 · 过去'],
  ['して', 'サ变 · て形'],
  ['しない', 'サ变 · 否定'],
  ['しなかった', 'サ变 · 过去否定'],
  ['すれば', 'サ变 · 条件'],
  ['します', 'サ变 · 礼貌形'],
  ['しました', 'サ变 · 礼貌过去'],
  ['しません', 'サ变 · 礼貌否定'],
]
const grammar = new Map([
  ['ている', ['ていた', 'ています', 'ていました', 'ていない', 'ていなかった']],
  ['てしまう', ['てしまった', 'てしまいます', 'てしまいました']],
  ['ておく', ['ておいた', 'ておきます', 'ておきました']],
  ['ようになる', ['ようになった', 'ようになって', 'ようになりました', 'ようになっている']],
  ['ようにする', ['ようにした', 'ようにしている', 'ようにしていた', 'ようにしています']],
  ['ことになる', ['ことになった', 'ことになって', 'ことになっている', 'ことになりました']],
  ['ことにする', ['ことにした', 'ことにしている', 'ことにしました']],
  ['ことができる', ['ことができた', 'ことができない', 'ことができなかった', 'ことができます']],
  ['たことがある', ['たことがあった', 'たことがあります', 'たことがない']],
  ['なければならない', ['なければなりません', 'なければならなかった']],
  ['わけではない', ['わけではなかった', 'わけではありません']],
])
export function grammarForms(title) {
  if (!grammar.has(title)) return []
  const variants = [title, ...grammar.get(title)]
  if (/^て|^たこと/u.test(title)) {
    for (const form of [...variants]) variants.push((form[0] === 'て' ? 'で' : 'だ') + form.slice(1))
  }
  return variants
}

export function extensions(card, basic) {
  if (card.kind !== '词汇') return []
  const t = card.title
  const tags = card.pos?.join(',') ?? ''
  const rules = []
  const add = (base, tails, label = '') => {
    if (base) rules.push({ base, tails, label })
  }
  const suru = t.endsWith('する')
  const noun = !suru && /\bvs(?:-i)?\b|动3|サ变名词/.test(tags) && !/^(する|来る|くる|ずる)$/.test(t)
  if (noun && !basic.て形) {
    add(t, nominal)
    add(t + 'し', polite)
    add(t + 'し', negative.slice(0, 4))
    add(t + 'して', auxiliary)
    add(t + 'され', derived, 'サ变 · 被动等')
    add(t + 'させ', derived, 'サ变 · 使役')
    return rules
  }
  if (!basic.て形 || t === 'ある') return []
  const m = basic.ます形.slice(0, -2)
  const n = basic.ない形.slice(0, -2)
  add(basic.て形, auxiliary)
  add(m, polite)
  add(n, suru ? negative.slice(0, 4) : negative)
  if (suru) {
    const stem = t.slice(0, -2)
    add(stem + 'され', derived, '被动等')
    add(stem + 'させ', derived, '使役')
    add(stem + 'せ', [
      ['ず', '否定'],
      ['ずに', 'ずに'],
    ])
  } else if (t === '来る' || (t.endsWith('くる') && n.endsWith('こ')) || (t.endsWith('る') && m === n)) {
    add(n + 'られ', derived, '可能／被动等')
    add(n + 'させ', derived, '使役')
  } else if (m !== n) {
    add(n + 'れ', derived, '被动等')
    add(n + 'せ', derived, '使役')
    if (basic.ば形) add(basic.ば形.slice(0, -1), derived, '可能')
  }
  return rules
}

export function surfaceLabel(rule, ending) {
  return rule.label ? rule.label + (ending === '原形' ? '' : ' · ' + ending) : ending
}
