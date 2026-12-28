const ALLOWED = new Set([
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
  '语法',
  '搭配',
  '五段',
  '一段',
  '不规则',
  '自动词',
  '他动词',
  'サ变名词',
  '复合动词',
  '条件',
  '原因',
  '转折',
  '目的',
  '推测',
  '传闻',
  '限定',
  '变化',
  '许可',
  '义务',
  '比较',
  '时间',
  '敬语',
])

const POS_RULES = [
  [/^n$/, ['名词'], 'JMdict n 名词'],
  [/^n-adv$/, ['名词', '副词'], 'JMdict n-adv 副词性名词'],
  [/^n-t$/, ['名词'], 'JMdict n-t 时间名词'],
  [/^n-pref$/, ['名词', '接头词'], 'JMdict n-pref 接头名词'],
  [/^n-suf$/, ['名词', '接尾词'], 'JMdict n-suf 接尾名词'],
  [/^v5/, ['动词', '五段'], 'JMdict v5* 五段动词'],
  [/^v1$/, ['动词', '一段'], 'JMdict v1 一段动词'],
  [/^vs$/, ['动词', 'サ变名词'], 'JMdict vs サ变名词'],
  [/^vs-i$/, ['动词', '不规则'], 'JMdict vs-i する不规则'],
  [/^vs-s$/, ['动词', '不规则'], 'JMdict vs-s する特殊类'],
  [/^vk$/, ['动词', '不规则'], 'JMdict vk 来る不规则'],
  [/^vz$/, ['动词', '不规则'], 'JMdict vz 特殊活用'],
  [/^vi$/, ['动词', '自动词'], 'JMdict vi 自动词'],
  [/^vt$/, ['动词', '他动词'], 'JMdict vt 他动词'],
  [/^vn$/, ['动词', '五段'], 'JMdict vn 死ぬ类按五段ナ行'],
  [/^vr$/, ['动词', '不规则'], 'JMdict vr 不规则る动词'],
  [/^v-unspec$/, ['动词'], 'JMdict 动词未指定活用'],
  [/^adj-i$/, ['形容词'], 'JMdict adj-i 形容词'],
  [/^adj-ix$/, ['形容词'], 'JMdict adj-ix いい类形容词'],
  [/^adj-na$/, ['形容动词'], 'JMdict adj-na 形容动词'],
  [/^adj-nari$/, ['形容动词'], 'JMdict adj-nari なり形容动词'],
  [/^adj-t$/, ['形容动词'], 'JMdict adj-t たる形容动词'],
  [/^adj-no$/, ['名词'], 'JMdict adj-no の接连名词'],
  [/^adj-pn$/, ['连体词'], 'JMdict adj-pn 连体词'],
  [/^adj-f$/, ['连体词'], 'JMdict adj-f 连体修饰成分'],
  [/^adv$/, ['副词'], 'JMdict adv 副词'],
  [/^adv-to$/, ['副词'], 'JMdict adv-to と副词'],
  [/^conj$/, ['接续词'], 'JMdict conj 接续词'],
  [/^prt$/, ['助词'], 'JMdict prt 助词'],
  [/^aux$/, ['助动词'], 'JMdict aux 助动词'],
  [/^aux-v$/, ['助动词'], 'JMdict aux-v 动词性助动词'],
  [/^aux-adj$/, ['助动词'], 'JMdict aux-adj 形容词性助动词'],
  [/^copula$/, ['助动词'], 'JMdict copula 断定助动词'],
  [/^int$/, ['感叹词'], 'JMdict int 感叹词'],
  [/^pn$/, ['代词'], 'JMdict pn 代词'],
  [/^num$/, ['数词'], 'JMdict num 数词'],
  [/^ctr$/, ['数词'], 'JMdict ctr 助数词'],
  [/^pref$/, ['接头词'], 'JMdict pref 接头词'],
  [/^suf$/, ['接尾词'], 'JMdict suf 接尾词'],
  [/^exp$/, ['语法'], 'JMdict exp 表达/语法'],
  [/^(名词|名詞)$/, ['名词'], '词性标注名词'],
  [/^(动词|動詞)$/, ['动词'], '词性标注动词'],
  [/^(形容词|形容詞|い形容词|い形容詞|形一)$/, ['形容词'], '词性标注形容词'],
  [/^(形容动词|形容動詞|な形容词|な形容詞|形二|形状词|形狀詞)$/, ['形容动词'], '词性标注形容动词'],
  [/^(副词|副詞)$/, ['副词'], '词性标注副词'],
  [/^(接续词|接続詞)$/, ['接续词'], '词性标注接续词'],
  [/^(连体词|連体詞)$/, ['连体词'], '词性标注连体词'],
  [/^(助词|助詞)$/, ['助词'], '词性标注助词'],
  [/^(助动词|助動詞)$/, ['助动词'], '词性标注助动词'],
  [/^(感叹词|感動詞)$/, ['感叹词'], '词性标注感叹词'],
  [/^(代词|代名詞)$/, ['代词'], '词性标注代词'],
  [/^(数词|数詞)$/, ['数词'], '词性标注数词'],
  [/^(接头词|接頭詞)$/, ['接头词'], '词性标注接头词'],
  [/^(接尾词|接尾詞)$/, ['接尾词'], '词性标注接尾词'],
  [/^(五段|五段动词|五段動詞|五段活用|动1|動1)$/, ['动词', '五段'], '词性标注五段'],
  [/^(一段|一段动词|一段動詞|一段活用|上一段|下一段|动2|動2)$/, ['动词', '一段'], '词性标注一段'],
  [/^(サ变|サ変|サ变动词|サ変動詞|サ变名词|サ変名詞)$/, ['动词', 'サ变名词'], '词性标注サ变'],
  [/^(カ变|カ変|カ变动词|カ変動詞)$/, ['动词', '不规则'], '词性标注カ变'],
  [/^(不规则|不規則)$/, ['动词', '不规则'], '词性标注不规则'],
  [/^(自动词|自動詞|自)$/, ['动词', '自动词'], '词性标注自动词'],
  [/^(他动词|他動詞|他)$/, ['动词', '他动词'], '词性标注他动词'],
  [/^(补助动词|補助動詞)$/, ['动词', '助动词'], '补助动词按助动词功能'],
  [
    /^(格助词|格助詞|副助词|副助詞|接续助词|接続助詞|终助词|終助詞|并列助词|並列助詞)$/,
    ['助词'],
    '助词子类',
  ],
  [/^(可能动词|可能動詞)$/, ['动词'], '可能动词'],
  [/^(形式名词|形式名詞)$/, ['名词'], '形式名词'],
  [/^(语法|文法|句型|表达|語法|表達)$/, ['语法'], '语法/表达标注'],
  [/^(搭配|固定搭配|コロケーション)$/, ['搭配'], '搭配标注'],
]

const FUNCTION_TAGS = new Set([
  '条件',
  '原因',
  '转折',
  '目的',
  '推测',
  '传闻',
  '限定',
  '变化',
  '许可',
  '义务',
  '比较',
  '时间',
  '敬语',
])

const GRAMMAR_RULES = [
  [
    '条件',
    /(れば|ければ|ば|たら|なら|ては|では|ないことには|ない限り|ものなら|としたら|とすれば|とすると)$/,
    '词尾条件形式',
  ],
  ['条件', /さえ.+ば/, 'さえ…ば条件'],
  [
    '原因',
    /(ので|ため|ために|せいで|おかげで|ばかりに|あまり|ものだから|もので|ことだし|から)$/,
    '原因表达（から/ため亦可表起点/目的）',
  ],
  [
    '转折',
    /(けれども|けれど|けど|しかし|だが|のに|くせに|ものを|とはいえ|といっても|わりに|にしては|反面|一方)$/,
    '转折表达',
  ],
  ['转折', /^(が|でも)$/, 'が/でも可作转折接续（亦主格/举例）'],
  ['目的', /(ために|ように|べく|ないために)$/, '目的表达（ために亦可表原因）'],
  [
    '推测',
    /(だろう|でしょう|まい|らしい|ようだ|みたいだ|そうだ|はずだ|に違いない|かもしれない|かも知れない|やもしれない|おそれがある|可能性がある|と思われる|と考えられる|とみえる|と見える|べし)$/,
    '推测表达（そうだ/らしい兼传闻，依接续区分）',
  ],
  [
    '传闻',
    /(そうだ|という|とのことだ|とか|んだって|だって|といわれている|とされる|と聞く|と聞いている|由|らしい)$/,
    '传闻表达（そうだ/らしい兼推测，依接续区分）',
  ],
  [
    '限定',
    /(だけ|のみ|しか|ばかり|きり|っきり|限り|こそ|さえ)$/,
    '限定表达（しか呼应ない；ばかり亦可表程度）',
  ],
  ['变化', /(くなる|になる|くする|にする|化する|つつある)$/, '状态变化表达'],
  ['变化', /(てくる|ていく)$/, 'てくる/ていく可表变化（亦移动/继续）'],
  [
    '许可',
    /(てもいい|てもよい|てもかまわない|ても構わない|ていい|てよい|てかまわない|て構わない|なくてもいい|なくてもよい)$/,
    '许可表达',
  ],
  [
    '义务',
    /(なければならない|なければいけない|なきゃならない|なきゃいけない|なくてはならない|なくてはいけない|ないといけない|ないとならない|ねばならない|ねばいけない|ざるをえない|ざるを得ない|べきだ|べきである)$/,
    '义务表达',
  ],
  [
    '比较',
    /(より|のほうが|ほうだ|に比べて|に比べ|と比較して|と比べて|と比べ|に劣らず|一番|最も|もっとも|いちばん)$/,
    '比较表达',
  ],
  ['比较', /(ほど|くらい|ぐらい)$/, 'ほど/くらい可表比较（亦程度/限定）'],
  ['比较', /ば.+ほど/, 'ば…ほど比较'],
  [
    '时间',
    /(とき|時|ころ|頃|ながら|つつ|あいだ|間|うちに|ないうちに|次第|しだい|たとたん|やいなや|や否や|が早いか|かと思うと|かと思ったら|てから|て以来|以来|このかた|てはじめて|て初めて|たところ|たばかり|たきり|たっきり|たまま|っぱなし|かけだ|かけの|ところだ)$/,
    '时间表达（ながら亦可表转折）',
  ],
  ['时间', /^(まえ|前|あと|後)$/, '前/后可表时间（亦空间）'],
  [
    '敬语',
    /(お|ご).+(になる|です|くださる|いただく|願う|いたす|申す|申し上げる|存じる|存ずる|する)$/,
    'お/ご敬语框架',
  ],
  [
    '敬语',
    /^(さま|様|さん|ちゃん|殿|閣下|陛下|殿下|猊下|座下|足下|脚下|机下|座右|侍史|執事|御中)$/,
    '敬称接尾',
  ],
  ['敬语', /^(れる|られる)$/, 'れる/られる可表尊敬（亦被动/可能/自发）'],
]

const SECOND_VERBS = [
  '込む',
  '合う',
  '合わせる',
  '受ける',
  '消す',
  'つける',
  '連ねる',
  'まわす',
  '育つ',
  '住む',
  '始める',
  '終わる',
  '続ける',
  '出す',
  '入る',
  '切る',
  '返す',
  '直す',
  '掛ける',
  '掛かる',
  '上がる',
  '下がる',
  '渡る',
  '越す',
  '抜く',
  '通る',
  '過ぎる',
  '残る',
  '残す',
  '留まる',
  '留める',
  '止まる',
  '止める',
  '立つ',
  '立てる',
  '走る',
  '飛ぶ',
  '泳ぐ',
  '歩く',
  '這う',
  '登る',
  '下る',
  '上る',
  '落ちる',
  '落とす',
  '沈む',
  '浮く',
  '揺れる',
  '振る',
  '震える',
  '取る',
  '持つ',
  '寄る',
  '寄せる',
  '添う',
  '添える',
  '沿う',
  '従う',
  '連れる',
  '連なる',
  '繋ぐ',
  '繋がる',
  '繋げる',
  '結ぶ',
  '括る',
  '縛る',
  '巻く',
  '絡む',
  '絡める',
  '絡まる',
  '混じる',
  '混ざる',
  '混ぜる',
  '交じる',
  '交ぜる',
  '見渡す',
  '見回す',
  '見守る',
  '見届ける',
  '見極める',
  '見分ける',
  '見抜く',
  '見破る',
  '見下す',
  '見上げる',
  '果たす',
  '果てる',
  '尽くす',
  '損じる',
  '損なう',
  '誤る',
  '違う',
  '違える',
  '替える',
  '換える',
  '代える',
  '兼ねる',
  'あぐねる',
  'あぐむ',
  'かねる',
  'かねない',
  'うる',
  '得る',
  'そうになる',
  'かける',
]

const AUX_SECOND = new Set([
  'いる',
  'ある',
  'しまう',
  'くる',
  'いく',
  'おく',
  'みる',
  'くれる',
  'もらう',
  'やる',
  'くださる',
  'いただく',
  'する',
  '来る',
])

const ICHIDAN_RENYO_EXCEPTIONS = new Map([
  ['起き', '起きる'],
  ['浴び', '浴びる'],
  ['借り', '借りる'],
  ['足り', '足りる'],
  ['降り', '降りる'],
])

const I_DAN = new Map([
  ['い', 'う'],
  ['き', 'く'],
  ['し', 'す'],
  ['ち', 'つ'],
  ['に', 'ぬ'],
  ['ひ', 'ふ'],
  ['み', 'む'],
  ['り', 'る'],
  ['ぎ', 'ぐ'],
  ['じ', 'ず'],
  ['び', 'ぶ'],
  ['ぴ', 'ぷ'],
])

const E_DAN = new Set(['え', 'け', 'せ', 'て', 'ね', 'へ', 'め', 'れ', 'げ', 'ぜ', 'で', 'べ', 'ぺ'])

const KANA = /[ぁ-んァ-ンー]/

const NA_ADJ_I_ENDING = new Set([
  '嫌い',
  '曖昧',
  'あいまい',
  '意外',
  '安易',
  '簡易',
  '容易',
  '随意',
  '任意',
  '大概',
  '得意',
  '不得意',
])

function isKanaChar(ch) {
  return KANA.test(ch)
}

function restoreLemma(renyo) {
  if (!renyo) return null
  if (ICHIDAN_RENYO_EXCEPTIONS.has(renyo)) return ICHIDAN_RENYO_EXCEPTIONS.get(renyo)
  const last = renyo[renyo.length - 1]
  if (!isKanaChar(last)) return renyo + 'る'
  if (E_DAN.has(last)) return renyo + 'る'
  if (I_DAN.has(last)) return renyo.slice(0, -1) + I_DAN.get(last)
  return null
}

function splitCompound(title) {
  if (!/[るすくぐつむぶぬう]$/.test(title)) return null
  for (const second of SECOND_VERBS) {
    if (title.length <= second.length || !title.endsWith(second)) continue
    if (AUX_SECOND.has(second)) continue
    const renyo = title.slice(0, title.length - second.length)
    if (renyo === 'し' || renyo === 'き') continue
    const lemma = restoreLemma(renyo)
    if (!lemma) continue
    if (renyo + second !== title) continue
    return [lemma, renyo, second]
  }
  return null
}

export function review(row) {
  const tags = new Set()
  const issues = []
  const parts = []
  const basis = []

  const title = String(row?.title ?? '').trim()
  const kind = String(row?.kind ?? '').trim()
  const reads = Array.isArray(row?.reads) ? row.reads.filter((r) => typeof r === 'string' && r.trim()) : []
  const pos = Array.isArray(row?.pos) ? row.pos.filter((p) => typeof p === 'string' && p.trim()) : []
  const classes = Array.isArray(row?.classes)
    ? row.classes.filter((c) => typeof c === 'string' && c.trim())
    : []
  const senseCount = Number(row?.senseCount)

  const addTags = (list, why) => {
    let added = false
    for (const t of list) {
      if (ALLOWED.has(t) && !tags.has(t)) {
        tags.add(t)
        added = true
      }
    }
    if (added && why) basis.push(why)
  }

  if (!title) issues.push('标题为空')
  if (!Number.isInteger(senseCount) || senseCount <= 0) issues.push('义项数缺失或非正整数')
  if (!reads.length) issues.push('缺少读音')

  const applyPosToken = (token) => {
    const t = token.trim()
    const lower = t.toLowerCase()
    for (const [re, list, why] of POS_RULES) {
      if (re.test(t) || re.test(lower)) {
        addTags(list, `${why}（${t}）`)
        return true
      }
    }
    if (ALLOWED.has(t)) {
      addTags([t], `标注直接给出${t}`)
      return true
    }
    return false
  }

  const unknownPos = []
  for (const p of pos) if (!applyPosToken(p)) unknownPos.push(p)
  for (const c of classes) {
    if (FUNCTION_TAGS.has(c)) {
      addTags([c], `classes标注${c}`)
      continue
    }
    applyPosToken(c)
  }
  if (unknownPos.length) issues.push(`无法识别的词性标注：${unknownPos.join('、')}`)

  if (/^(语法|文法|句型|表达|语法点|句型表达|語法|表達)$/.test(kind)) addTags(['语法'], 'kind为语法')
  else if (/^(搭配|固定搭配|コロケーション)$/.test(kind)) addTags(['搭配'], 'kind为搭配')
  else if (!/^(词汇|单词|词语|語彙|単語|語|)$/.test(kind) && kind) issues.push(`未知kind：${kind}`)

  if (title === 'する' || title === 'くる' || title === '来る') {
    addTags(['动词', '不规则'], 'する/来る为不规则动词')
  } else if (
    title.endsWith('する') &&
    title.length > 2 &&
    !tags.has('五段') &&
    !tags.has('一段') &&
    kind === '词汇'
  ) {
    addTags(['动词', 'サ变名词'], '标题以する结尾，サ变构词')
  } else if (title.endsWith('ずる') && title.length > 2 && !tags.has('五段') && !tags.has('不规则')) {
    issues.push('ずる词尾需结合活用证据核对')
  }

  if (title.endsWith('しい') && !tags.has('名词') && !tags.has('形容动词') && !tags.has('接尾词')) {
    addTags(['形容词'], '词尾しい通常为形容词')
  }

  if (title.endsWith('する') && title.length > 2) {
    for (const type of ['五段', '一段'])
      if (tags.has(type)) issues.push(type + '与する尾形并存，请核对是否为独立词根')
  }
  const grammarContext = /语法|文法|句型|表达/.test(kind) || /[～〜]/.test(title)
  if (grammarContext && title) {
    const t = title.replace(/[～〜\s]/g, '')
    let hitFunction = false
    for (const [tag, re, why] of GRAMMAR_RULES) {
      if (re.test(t)) {
        addTags([tag], `${why}（${t}）`)
        hitFunction = true
      }
    }
    if (hitFunction) addTags(['语法'], '标题命中语法功能形式')
  }

  if (title && tags.has('动词') && !/搭配|语法/.test(kind) && !AUX_SECOND.has(title)) {
    const split = splitCompound(title)
    if (split) {
      parts.push(split)
      addTags(['动词', '复合动词'], `复合动词拆分：${split[0]}→${split[1]}＋${split[2]}`)
    }
  }

  if (tags.has('五段') && tags.has('一段')) issues.push('五段与一段标注冲突')
  if (tags.has('形容词') && tags.has('形容动词') && title !== '同じ')
    issues.push('形容词与形容动词标注冲突')
  if (tags.has('动词') && tags.has('形容词')) issues.push('动词与形容词（い词尾）标注冲突')
  if (tags.has('形容词') && title && !title.endsWith('い') && title !== '同じ')
    issues.push('形容词词尾应为い')
  if (tags.has('形容动词') && title.endsWith('い') && !NA_ADJ_I_ENDING.has(title))
    issues.push('词尾い与形容动词标注不符，请核对（如嫌い/曖昧等例外）')
  if (tags.has('一段') && title && !title.endsWith('る') && !tags.has('不规则'))
    issues.push('一段动词词尾应为る')

  if (tags.has('动词') && title.endsWith('い') && !tags.has('形容词') && !tags.has('助动词'))
    issues.push('动词标注与い词尾冲突')

  return { tags: [...tags], issues, parts, basis }
}
