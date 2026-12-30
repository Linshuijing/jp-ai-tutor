import { heading, groupHeads, wordClasses } from './catalog.mjs'

// These are reading hints, never a usage ID or a decision to create a note.
// A clue must touch the word, in the same clause and the same table cell.
const objects = [
  ['かける 掛ける', '電話を 通話を', '打电话', 'kakeru.call'],
  ['かける 掛ける', '眼鏡を めがねを メガネを サングラスを', '戴上眼镜', 'kakeru.wear'],
  ['かける 掛ける', '時間を 手間を 費用を お金を 何年も', '花费时间、精力或金钱', 'kakeru.spend'],
  ['かける 掛ける', '壁に 釘に フックに', '挂在某处', 'kakeru.hang'],
  ['かける 掛ける', '水を 熱湯を お湯を ソースを', '浇、淋', 'kakeru.pour'],
  ['かける 掛ける', 'エンジンを', '发动机器', 'kakeru.start'],
  ['かける 掛ける', '声を', '向人搭话'],
  ['かける 掛ける', '迷惑を 負担を', '给人造成麻烦或负担'],
  ['かける 掛ける', '鍵を かぎを', '上锁'],
  ['取る', '連絡を', '取得联系'],
  ['取る', '休みを 休暇を', '休假'],
  ['取る', '資格を 免許を', '取得证书或执照'],
  ['取る', 'メモを ノートを', '记录'],
  ['取る', '年を 歳を', '上年纪'],
  ['使う', '時間を お金を 費用を', '花费'],
  ['使う', '気を 神経を', '费心、留心'],
  ['使う', '道具を 言葉を 漢字を 方法を', '使用'],
  ['引く', '風邪を かぜを', '感冒'],
  ['引く', '辞書を 辞典を', '查阅'],
  ['引く', '注意を 関心を 興味を 人目を', '吸引'],
  ['引く', '線を', '画线'],
  ['上げる', '例を', '举例'],
  ['上げる', '手を', '举手'],
  ['上げる', '声を', '发出声音'],
  ['上げる', '能率を 効率を 成績を 速度を', '提高'],
  ['高い', '値段が 価格が 物価が 料金が 家賃が 費用が', '价格高、贵'],
  ['高い', '山が 背が 身長が 天井が', '高度或身高大'],
  ['高い', '可能性が 確率が 割合が 評価が 関心が 意識が', '程度或比例高'],
  ['聞く', '音楽を ラジオを 話を', '听'],
  ['聞く', '道を 理由を 名前を', '询问'],
  ['見る', '面倒を', '照顾'],
  ['見る', '夢を', '做梦'],
  ['持つ', '関心を 興味を 疑問を', '抱有某种想法或兴趣'],
  ['立つ', '役に', '有用、派上用场'],
  ['出す', '声を 音を', '发出'],
  ['出す', '結論を 答えを', '得出'],
  ['入れる', '手に', '得到'],
  ['入れる', '力を', '着力、投入精力'],
  ['開く', '会議を 会を 店を 展覧会を 講座を', '召开或开办', null, 'ひらく'],
  ['開く', '窓が ドアが 扉が', '门窗打开', null, 'あく'],
]
const frames = new Map()
for (const [heads, cues, meaning, key, reading] of objects) {
  for (const title of heads.split(' ')) {
    if (!frames.has(title)) frames.set(title, [])
    for (const cue of cues.split(' ')) frames.get(title).push({ cue, meaning, key, reading })
  }
}
const names = {
  動詞: '动词',
  形容詞: '形容词',
  連体詞: '连体词',
  接続詞: '接续词',
  副詞: '副词',
  名詞: '名词',
  助詞: '助词',
  助動詞: '助动词',
  接頭詞: '接头词',
}
const canonical = (c) => heading(c).replace(/[（(].*$/u, '')
const variant = (c, key) =>
  key === 'sou.hearsay'
    ? /传闻|伝聞|hearsay/u.test(c.title)
    : key === 'sou.appearance' && /样态|様態|appearance/u.test(c.title)

// A price clue has to be close to the adjective, not just somewhere
// in the same paragraph (or another cell of a price table).
export function priceClue(text, { start, end }) {
  const left = text.slice(Math.max(0, start - 16), start)
  const right = text.slice(end, end + 8)
  return (
    left.match(
      /(?:値段|料金|価格|家賃|物価|費用|金額|価格帯|代金|経費|入場料|運賃|単価|時給|[０-９\d]+円)(?:が|も|は|を|の|で、?)?(?:あまり|少し|やや|決して|かなり)?$/u,
    )?.[0] || right.match(/^(?:値段|価格|料金|家賃|費用|金額|運賃)/u)?.[0]
  )
}

export function contextCue(text, hit, tokens = []) {
  const { start, end, quote, cards } = hit
  if (!cards.length || text.slice(start, end) !== quote || /[\t\n。！？]/u.test(quote)) return null
  const heads = new Set(cards.map(canonical))
  const left = text
    .slice(Math.max(0, start - 22), start)
    .split(/[。！？、，\t\n」』]/u)
    .at(-1)
  const next = text.slice(end, end + 10)
  const token = tokens.find((t) => t.start === start && t.end <= end)
  const prev = tokens.find((t) => t.end === start)
  const result = (head, meaning, reason, key = null, reading = '', cue = '') => ({
    head,
    meaning,
    reason,
    key,
    reading,
    evidence: { start: start - cue.length, end, quote: cue + quote },
  })
  const before = (head, cue, meaning, key, reading) =>
    result(head, meaning, '前面接「' + cue + '」', key, reading, cue)
  if (heads.has('高い') || heads.has('安い')) {
    const price = priceClue(text, hit)
    if (price)
      return result(
        heads.has('高い') ? '高い' : '安い',
        heads.has('高い') ? '价格高、贵' : '价格低、便宜',
        '附近的「' + price + '」提示价格',
      )
  }
  if (heads.has('行う') && heads.has('行く')) {
    const action = left.match(
      /(?:調査|実験|活動|検査|研究|説明|工事|会議|試験|手術|投票|訓練|作業|授業|討論|確認|分析|募集|講演|事業|演奏|アンケート|テスト|インタビュー)を$/u,
    )?.[0]
    if (action) return before('行う', action, '进行、实施', null, 'おこなう')
    if (/へ$/u.test(left)) return result('行く', '前往', '「へ」指向移动的目的地', null, 'いく', 'へ')
    if (/に$/u.test(left) && token?.base === '行く')
      return result('行く', '前往', '「に」和动词的读法提示目的地或移动目的', null, 'いく', 'に')
    // A bare を may mark a route. Never use the tokenizer's default for this tie.
    return null
  }
  if (heads.has('中') && quote === '中') {
    const duration = left.match(
      /(?:一日|１日|1日|一晩|一年|一週間|一生|世界|国|町|家|体|学校|日本|部屋)$/u,
    )?.[0]
    if (duration && (!tokens.length || tokens.some((t) => t.start === start - duration.length)))
      return before('中', duration, '整个范围或整段时间', 'naka.throughout', 'じゅう')
    const ongoing = left.match(
      /(?:仕事|授業|勉強|会議|営業|作業|工事|利用|期間|開催|使用|在学|準備|旅行|食事|研究|研修|試験|移動|放送|勤務|募集|受付|検討|調査|実施)$/u,
    )?.[0]
    if (ongoing && (!tokens.length || tokens.some((t) => t.start === start - ongoing.length)))
      return before('中', ongoing, '活动进行期间', 'naka.during', 'ちゅう')
    if (/の$/u.test(left)) return before('中', 'の', '里面、之中', 'naka.inside', 'なか')
    return null
  }
  if (heads.has('ある')) {
    if (/(?:ことが|[てで])$/u.test(left)) return null
    // 「理由がある人」 can be a relative clause, even next to a typical noun.
    if (
      /[がに]$/u.test(left) &&
      (tokens.some((t) => t.start === end && t.pos === '名詞') || /^[一-龯]/u.test(next))
    )
      return null
    if (
      quote === 'ある' &&
      (/^(?:日[、。]|朝|晩|年[、の]|人[がはのに]|時[、点期]|程度|意味|種の|会社|場所|国[ので]|研究者)/u.test(
        next,
      ) ||
        token?.pos === '連体詞')
    )
      return result('ある', '某个、某种', '「ある」直接限定后面的名词', 'aru.some', 'ある')
    if (/[がに]$/u.test(left) && !/^(?:日|人)/u.test(next) && token?.pos !== '連体詞')
      return before('ある', left.at(-1), '有、存在', 'aru.exist', 'ある')
    return null
  }
  if (heads.has('一日中') && quote === '一日中')
    return result('一日中', '一整天', '「中」接在时间范围后，读作「じゅう」', null, 'いちにちじゅう')
  if (heads.has('そうだ') && quote.startsWith('そう')) {
    if (!left) return null
    const sou = (meaning, reason, key) => {
      const relevant = cards.filter((c) => canonical(c) === 'そうだ')
      if (relevant.every((c) => variant(c, key === 'sou.hearsay' ? 'sou.appearance' : 'sou.hearsay')))
        return null
      return result('そうだ', meaning, reason, key)
    }
    if (prev && /^(動詞|形容詞|助動詞)$/u.test(prev.pos)) {
      if (/基本形|終止/u.test(prev.form))
        return sou('传闻、听说', '前接普通形「' + prev.quote + '」，转述消息', 'sou.hearsay')
      if (/連用|ガル接続/u.test(prev.form))
        return sou('样态、看起来', '前接「' + prev.quote + '」，从迹象作判断', 'sou.appearance')
    }
    if (!tokens.length && /[くぐすつぬぶむるいだた]$/u.test(left))
      return sou('传闻、听说', '前接疑似普通形，需核对接续', 'sou.hearsay')
    if (prev?.detail === '形容動詞語幹') return sou('样态、看起来', '前接形容动词词干', 'sou.appearance')
    return null
  }
  for (const head of heads) {
    for (const f of frames.get(head) ?? []) {
      if (!left.endsWith(f.cue)) continue
      const begin = start - f.cue.length
      if (tokens.length && !tokens.some((t) => t.start === begin)) continue
      if (cards.every((c) => c.kind === '语法')) continue
      return before(head, f.cue, f.meaning, f.key, f.reading)
    }
  }
  if (heads.has('ようになる'))
    return result('ようになる', '状态、能力或习惯的变化', '「なる」着眼于变化的结果')
  if (heads.has('ようにする')) return result('ようにする', '有意识地尽量做到', '「する」着眼于主动采取的做法')
  if (heads.has('ている') && /[わかがさたなばまら]れ$/u.test(left))
    return result('ている', '留意被动或持续状态', '先看谁受到动作影响，再判断是否表示持续')
  // Morphology can prioritize a lemma or distinguish readings. It cannot pick
  // a translation or a sense ID by itself.
  if (!token || !names[token.pos] || !heads.has(token.base)) return null
  const matching = cards.filter(
    (c) => c.kind === '词汇' && heading(c) === token.base && wordClasses(c).includes(names[token.pos]),
  )
  if (!matching.length) return null
  const reading = token.end === end && matching.some((c) => c.reads?.includes(token.kana)) ? token.kana : ''
  if (heads.size > 1 || (reading && matching.some((c) => c.reads.length > 1)))
    return result(
      token.base,
      '',
      '本地分词提示「' + token.base + '」为' + names[token.pos] + '，释义请结合原句选择',
      null,
      reading,
    )
  return null
}

export function rankedGroups(hit, cue) {
  const groups = groupHeads(hit.cards)
  if (!cue) return groups
  const score = (c) =>
    (canonical(c) === cue.head ? 2 : 0) +
    (variant(c, cue.key) ? 3 : 0) +
    (cue.reading && c.reads?.includes(cue.reading) ? 1 : 0)
  return groups.sort(([a], [b]) => score(b) - score(a))
}

export function rankedSenses(options, cue) {
  const preferred = cue?.key && 'card:standard:' + cue.key
  return options
    .map((item) => ({ item, suggested: !!preferred && item.id === preferred }))
    .sort((a, b) => Number(b.suggested) - Number(a.suggested))
}
