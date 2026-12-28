const aliases = new Map()

function register(tags, forms) {
  for (const form of forms.split('|')) aliases.set(form, tags)
}

register(['名词'], '名词|名詞|普通名詞|固有名詞|n|n-pr|n-adv|n-t')
register(['名词', '接头词'], 'n-pref')
register(['名词', '接尾词'], 'n-suf')
register(['动词'], '动词|動詞|v|verb')
register(['动词', '五段'], '五段|五段动词|五段動詞|动1|動1|一类动词|Ⅰ类动词|i类动词|v5')
register(
  ['动词', '一段'],
  '一段|一段动词|一段動詞|上一段|下一段|上一段動詞|下一段動詞|动2|動2|二类动词|ii类动词|v1|v1-s',
)
register(
  ['动词', '不规则'],
  '不规则|不規則|不规则动词|动3|動3|三类动词|iii类动词|サ变|サ変|サ変動詞|カ变|カ変|カ変動詞|vs-i|vs-s|vs-c|vk|vz|vr',
)
register(['自动词'], '自动词|自動詞|自動|自动|vi')
register(['他动词'], '他动词|他動詞|他動|他动|vt')
register(['名词', 'サ变名词'], 'サ变名词|サ変名詞|サ変接続|サ变接续|vs')
register(['动词', '复合动词'], '复合动词|複合動詞')
register(['形容词'], '形容词|形容詞|イ形容詞|い形容词|い形容詞|形一|形1|adj-i|adj-ix|adj-ku|adj-shiku')
register(['形容动词'], '形容动词|形容動詞|ナ形容詞|な形容词|な形容詞|形二|形2|adj-na|adj-nari|adj-t')
register(['副词'], '副词|副詞|adv|adv-to')
register(['接续词'], '接续词|接続詞|接续詞|conj')
register(['连体词'], '连体词|連体詞|连体詞|adj-pn')
register(['助词'], '助词|助詞|格助詞|副助詞|係助詞|接続助詞|終助詞|prt')
register(['助动词'], '助动词|助動詞|aux|aux-v|aux-adj')
register(['感叹词'], '感叹词|感嘆詞|感動詞|叹词|int')
register(['代词'], '代词|代詞|代名詞|pn')
register(['数词'], '数词|数詞|num')
register(['接头词'], '接头词|接頭詞|接頭辞|前缀|pref')
register(['接尾词'], '接尾词|接尾詞|接尾辞|后缀|suf|ctr')
register(['语法'], '语法|文法|句型')
register(['搭配'], '搭配|固定搭配|慣用句|惯用句')

const grammarGroups = [
  ['条件', '条件|仮定|假定', 'とすれば|としたら|とすると|ならば|ばこそ'],
  ['原因', '原因|理由|因果', 'おかげで|せいで|ことから|ものだから'],
  ['转折', '转折|逆接|让步|譲歩', 'にもかかわらず|とはいえ|ものの|にしては'],
  ['目的', '目的', 'ために|べく|んがために'],
  ['推测', '推测|推量|猜测', 'かもしれない|にちがいない|に違いない|だろう'],
  ['传闻', '传闻|伝聞', 'とのことだ|んだって'],
  ['限定', '限定|限制', 'に限る|に限り|に限って|しかない'],
  ['变化', '变化|変化', 'ようになる|くなる|になっていく'],
  ['许可', '许可|許可', 'てもいい|てもよい|てもかまわない'],
  ['义务', '义务|義務|必要', 'なければならない|なくてはいけない|ないといけない|ねばならない'],
  ['比较', '比较|比較', 'に比べて|よりも|ほどではない'],
  ['时间', '时间|時間|时点|時点', 'たとたん|た途端|て以来|に先立って|際に'],
  [
    '敬语',
    '敬语|敬語|尊敬語|謙譲語|丁寧語|尊敬语|谦让语',
    'おっしゃる|いらっしゃる|なさる|でございます|させていただく',
  ],
]

const constructionTags = new Map()
for (const [tag, labels, titles] of grammarGroups) {
  register([tag], labels)
  for (const title of titles.split('|')) constructionTags.set(title, tag)
}
// 这些形式在缺少用例时存在整条语法义的歧义。
const ambiguousGrammar = new Set(['そうだ', 'ようだ', 'らしい', 'ために', 'ばかり', 'ところ', 'しかない'])

// 整词白名单避免把以「切る」「込む」「出す」收尾的独立词或惯用句误拆。
// 元组显式给出拼写，避免把连用形倒推为不唯一的原形。
const compoundParts = new Map([
  ['読み始める', ['読む', '読み', '始める']],
  ['読み終える', ['読む', '読み', '終える']],
  ['食べ残す', ['食べる', '食べ', '残す']],
  ['話し合う', ['話す', '話し', '合う']],
  ['書き直す', ['書く', '書き', '直す']],
  ['聞き取る', ['聞く', '聞き', '取る']],
  ['受け取る', ['受ける', '受け', '取る']],
  ['取り戻す', ['取る', '取り', '戻す']],
  ['持ち込む', ['持つ', '持ち', '込む']],
  ['申し込む', ['申す', '申し', '込む']],
  ['使い切る', ['使う', '使い', '切る']],
  ['走り出す', ['走る', '走り', '出す']],
  ['飛び込む', ['飛ぶ', '飛び', '込む']],
  ['立ち上がる', ['立つ', '立ち', '上がる']],
  ['引き受ける', ['引く', '引き', '受ける']],
  ['押し付ける', ['押す', '押し', '付ける']],
  ['見落とす', ['見る', '見', '落とす']],
  ['思い出す', ['思う', '思い', '出す']],
  ['乗り越える', ['乗る', '乗り', '越える']],
  ['落ち着く', ['落ちる', '落ち', '着く']],
  ['取り消す', ['取る', '取り', '消す']],
  ['打ち切る', ['打つ', '打ち', '切る']],
  ['差し出す', ['差す', '差し', '出す']],
  ['追い付く', ['追う', '追い', '付く']],
])

const godan = /^v5(?:aru|[bgkmnrstu]|[kru]-s|uru)$/u
const godanEndings = {
  a: 'る',
  b: 'ぶ',
  g: 'ぐ',
  k: 'く',
  m: 'む',
  n: 'ぬ',
  r: 'る',
  s: 'す',
  t: 'つ',
  u: 'う',
}
const historicVerb = /^v(?:2[adghkmnrstwyz]-[ks]|4[bhknmrstg])$/u
const inflection = ['五段', '一段', '不规则']
const corePos = new Set([
  '名词',
  '动词',
  '形容词',
  '形容动词',
  '副词',
  '接续词',
  '连体词',
  '助词',
  '助动词',
  '感叹词',
  '代词',
  '数词',
  '接头词',
  '接尾词',
])

function* labelsOf(values) {
  for (const value of values ?? []) {
    yield* value
      .normalize('NFKC')
      .toLowerCase()
      .split(/[\s/、,;・|+()\[\]【】]+/u)
  }
}

function parseLabels(values) {
  const result = new Set()
  for (const label of labelsOf(values)) {
    const parsed =
      aliases.get(label) ??
      (godan.test(label) ? ['动词', '五段'] : historicVerb.test(label) ? ['动词'] : [])
    for (const tag of parsed) result.add(tag)
  }
  return result
}

function toHiragana(text) {
  return text
    .normalize('NFKC')
    .replace(/[ァ-ヶ]/gu, (kana) => String.fromCharCode(kana.charCodeAt(0) - 0x60))
}

export function review(row) {
  const { title, kind, reads, pos, classes, senseCount } = row
  const tags = new Set()
  const issues = new Set()
  const basis = new Set()
  const parts = []

  const kindTags = parseLabels([kind])
  for (const tag of ['语法', '搭配']) {
    if (kindTags.has(tag)) tags.add(tag)
  }
  if (tags.size) basis.add('条目类型')

  const posTags = parseLabels(pos)
  const classTags = parseLabels(classes)
  if (posTags.size) basis.add('词性标签')
  if (classTags.size) basis.add('分类标签')
  for (const tag of [...posTags, ...classTags]) tags.add(tag)

  const written = title.trim()
  const grammarTitle = written.replace(/^[〜～~]+\s*/u, '')
  const standalone = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]+$/u.test(written)
  if (tags.has('语法')) {
    if (ambiguousGrammar.has(grammarTitle)) {
      issues.add('形式可对应不同语法用法，需核对例句')
    } else if (constructionTags.has(grammarTitle)) {
      tags.add(constructionTags.get(grammarTitle))
      basis.add('整条句型匹配')
    }
  }

  const conjugations = inflection.filter((tag) => tags.has(tag))
  if (conjugations.length > 1) {
    issues.add('活用标签并列，需逐义项核对')
    for (const tag of conjugations) tags.delete(tag)
  } else if (standalone && !tags.has('语法') && !tags.has('搭配')) {
    const ending = toHiragana(written).slice(-1)
    const expectedGodanEndings = [...labelsOf(pos), ...labelsOf(classes)]
      .filter((label) => godan.test(label))
      .map((label) => (label === 'v5uru' ? 'る' : godanEndings[label[2]]))
    const contradicted =
      (tags.has('一段') && ending !== 'る') ||
      (tags.has('五段') && !'うくぐすつぬぶむる'.includes(ending)) ||
      expectedGodanEndings.some((expected) => ending !== expected)
    if (contradicted) {
      issues.add('标题词尾与所标活用不符，需核对原形')
      tags.delete(conjugations[0])
    }
  }

  const otherPos = [...tags].some((tag) => corePos.has(tag) && tag !== '动词')
  const split = compoundParts.get(title)
  if (split && !otherPos && !tags.has('语法') && !tags.has('搭配')) {
    parts.push([...split])
    tags.add('动词')
    tags.add('复合动词')
    basis.add('整词复合构形匹配')
  } else if (split && otherPos && !tags.has('语法') && !tags.has('搭配')) {
    issues.add('标题有复合动词构形，词性需核对')
  }

  if ((tags.has('自动词') || tags.has('他动词')) && !tags.has('动词') && !otherPos) {
    tags.add('动词')
    basis.add('自他性标签指向动词')
  }
  if ((tags.has('自动词') || tags.has('他动词')) && !tags.has('动词')) {
    issues.add('自他性缺少动词词性支持')
    tags.delete('自动词')
    tags.delete('他动词')
  } else if (tags.has('自动词') && tags.has('他动词') && senseCount === 1) {
    issues.add('同条兼标自他性，需核对两种用法')
  }

  const posCount = [...tags].filter((tag) => corePos.has(tag)).length
  if (senseCount === 1 && posCount > 1) issues.add('单义项含多个词类，需核对兼类依据')
  if (/^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(written) && reads?.length) {
    const comparable = reads.filter((read) =>
      /^[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.test(read.normalize('NFKC')),
    )
    if (
      comparable.length === reads.length &&
      !comparable.some((read) => toHiragana(read) === toHiragana(written))
    ) {
      issues.add('假名标题与所列读音不一致')
    }
  }
  return { tags: [...tags], issues: [...issues], parts, basis: [...basis] }
}
