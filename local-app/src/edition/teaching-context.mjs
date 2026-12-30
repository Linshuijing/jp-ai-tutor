import { reviewedPositions } from './reviewed-positions.mjs'

// A label belongs to a particular version, line and token. Never let offsets
// from a different article (or a re-tokenized predicate) select a reading.
const decoded = new Map()
export function contextFor(articleVersion, p) {
  const row = reviewedPositions.get(articleVersion)
  if (!row || !Number.isInteger(p)) return
  if (!decoded.has(row)) {
    const lines = new Map()
    for (const field of row.split(' ')) {
      const [line, offset, tag] = field.split('.')
      if (!lines.has(+line)) lines.set(+line, new Map())
      if (lines.get(+line).has(+offset)) throw Error('精读批注位置重复')
      lines.get(+line).set(+offset, tag)
    }
    decoded.set(row, lines)
  }
  return decoded.get(row).get(p)
}

export const voices = {
  B: '被动 · 从动作承受方来理解',
  K: '可能 · 表示能力或条件允许',
  Z: '自发 · 感受或想法自然产生',
  I: '推断 · 根据前文可以这样判断',
  O: '观察 · 可见或可听到这种现象',
  S: '使役被动 · 受外力或情境促使而做',
  T: '使役的可能形 · 能让某事发生',
  R: '尊敬 · 抬高做这个动作的人',
  E: '原文疑有缺字或误写，暂不判断语态',
  N: '注号隔开了谓语，结合前文理解为可能',
}
export function voiceAt(tags, token) {
  if (token.detail !== '接尾' || !/^(られる|れる)$/u.test(token.base)) return
  const code = tags?.get(token.start)
  if (voices[code]) return code
}

// PDF page numbers refer to the file, including its cover. Corrections are
// annotations on the immutable text. A suspected typo is not a transcription.
const paperChecks = new Map([
  ['a', [9, 'ひけなかった', '语境核实', '这里指弹钢琴，弾く的可能形为弾ける。']],
  ['b', [10, 'かった', '原卷写法', '原卷作「買った」，即买了。']],
  ['c', [7, '教え与れる', '原卷写法', '原卷作「教えられる」，这里是被动，表示受到教导。']],
  ['d', [12, '包された', '原卷写法', '原卷作「梱包された」，表示已经打包。后接「包み」。']],
  ['e', [13, '包された', '原卷写法', '原卷作「梱包された」，与后面的「まま」连用，仍处于打包的状态。']],
  ['f', [12, '変容された', '建议读法', '原卷同样写作「変容された」。前接「を」，可能意指「変容させた」（使发生变化），不能据此确定语态。']],
  ['g', [10, 'はかがわりなく', '建议读法', '原卷也是这个写法。结合前面的「と」，可能是「とはかかわりなく」，表示与……无关。']],
  ['h', [16, '忘れてはけない', '建议读法', '原卷也是这个写法。疑漏「い」，按「忘れてはいけない」理解为不能忘记。']],
  ['i', [13, '悪くいの', '建议读法', '原卷作「悪いいうの」。结合上文，可能是「悪くいうの」，表示说坏话。']],
  ['j', [11, '見ほうだいている', '原卷写法', '原卷作「見ている」。ほうだい 是后文「膨大」的注音，混入了这里。']],
  ['k', [12, 'はたらかいている', '原卷写法', '原卷作「はたらいている」，指大脑在运转。']],
  ['l', [23, 'もたさない', '原卷写法', '原卷作「もたらさない」。注 2 说明原形为「もたらす」，这里指没能带来变化。']],
])

export function paperHead(text, tokens, i, tags) {
  const { start } = tokens[i]
  const code = tags?.get(start)
  const check = paperChecks.get(code)
  if (!check) return
  const [page, surface, outcome, comment] = check
  const end = start + surface.length
  let last = i
  while (tokens[last]?.end < end) last++
  if (tokens[last]?.end !== end || text.slice(start, end) !== surface) return
  const paper = { page, outcome, comment }
  if (code === 'a') return { paper, lemma: '弾く', potential: '弾ける', pos: '動詞', count: 1, meaning: comment }
  if (code === 'b') return { paper, lemma: '買う', pos: '動詞', count: 1, meaning: comment }
  return { paper, lemma: surface, pos: '表現', count: last - i + 1, complete: true,
    isolated: true, kana: '', meaning: outcome + ' · PDF 第 ' + page + ' 页　' + comment }
}

const heads = new Map()
// Only join complete adjacent tokens. Keep the original tokens for the
// underlying analysis; a repaired span is never a replacement for the text.
function register(spec, pos, extra = {}) {
  for (const field of spec.split(' ')) {
    const [surface, lemma = surface, kana = surface] = field.split('=')
    if (!heads.has(surface[0])) heads.set(surface[0], [])
    heads.get(surface[0]).push({ surface, lemma, kana, pos, ...extra })
  }
}
register('あおぞら ふくらはぎ ふるまい ぬえ おかしみ 出ばな=出ばな=でばな 日ざし=日ざし=ひざし 仕入部=仕入部=しいれぶ 入退館=入退館=にゅうたいかん ぬか喜び=ぬか喜び=ぬかよろこび', '名詞')
register('不分明=不分明=ふぶんめい 不確定=不確定=ふかくてい たいせつ', '名詞', { adjective: true })
register('ふいに', '副詞')
register('とじょうこく かんじせい ちくせき そまつ こうりょ しゃしょう はいりょ', '名詞', { glossOnly: true, explanation: '括号内标注前面词语的读音' })
register('すれちがえる=すれちがう わかり合え=わかり合う=わかりあえ わかりあえ=わかりあう 解き明かせる=解き明かす=ときあかせる 活かせる=活かす=いかせる 活かせ=活かす=いかせ おもしろがれ=おもしろがる',
  '動詞', { can: true })
register('組み立て=組み立てる=くみたて 軽んじ=軽んじる=かろんじ 思いあがっ=思いあがる=おもいあがっ おちいる すっとばし=すっとばす くださり=くださる とりのけ=とりのける ひき受け=ひき受ける=ひきうけ そぎ落とし=そぎ落とす=そぎおとし そぎ落とす=そぎ落とす=そぎおとす 打ちひしが=打ちひしぐ=うちひしが 戦わさ=戦わす=たたかわさ', '動詞')
register('気づかさ=気づく=きづかさ 撮らさ=撮る=とらさ', '動詞', { shortCause: true })

const nouns = new Map(Object.entries({
  よろこび: '喜悦', しくみ: '机制，构造', くるい: '偏差', うるおい: '润泽，滋润感',
  やすらぎ: '安宁', かたまり: '块，团', ちらし: '传单', かかわりあい: '相互关系',
}))
const exceptional = [
  ['いかん', 'ともし', 'がたい', 'とも＋し，和前后构成「いかんともしがたい」，无可奈何'],
  ['他人', 'とじぶん', '', 'と＋じぶん，前者是并列助词'],
  ['そう', 'はいって', 'も', 'は＋言って，即使这样说'],
  ['心配', 'はいりません', '', 'は＋要りません，不需要担心'],
  ['に', 'はやれば', 'できる', 'は＋やれば，如果去做'],
  ['ある', 'とかない', 'とか', 'とか＋ない，列举有和没有两种情况'],
  ['で', 'はもう', '', 'は＋もう，表示现在已经……'],
  ['辺', 'にごろん', 'と', 'に＋ごろん，表示倒下、滚动的样子'],
  ['ご', 'しに', '、', 'ごし＋に，隔着、透过'],
  ['読ん', 'でない', '', 'で＋ない，这里是「読んでいない」的口语省略'],
  ['持ち', 'でない', '', '表示没有持有'],
  ['のを', 'じゃまし合う', '', '互相妨碍'],
  ['さら', 'さらした', '汗', 'さらさらした，清爽不黏的'],
  ['この', 'うえなく', '', 'この上なく，无比地'],
  ['に', 'へいひろし', '（', '人名的一部分'],
  ['(', 'ひこ', '・', '人名的一部分'],
  ['サークル', 'ぽぷら', '', '团体名'],
  ['で', '仕よう', 'がない', '「仕ようがない」表示没有办法'],
  ['時間', 'どろぼう', '', '小偷，窃取者'],
  ['の', 'せかい', 'こども', '世界'],
  ['喜びを', 'おもて', 'に', '表面，外在'],
]

export function repairedHead(text, tokens, i) {
  const t = tokens[i], { start, quote } = t
  const after = text.slice(t.end, t.end + 8), before = text.slice(0, start)
  const local = (lemma, pos, meaning, count = 1, kana = '') =>
    ({ lemma, pos, count, kana, meaning, complete: true })
  for (const m of heads.get(quote[0]) ?? []) {
    if (m.glossOnly && (!/[（(]$/u.test(before) || !/[）)]/u.test(text[start + m.surface.length]))) continue
    if (!text.startsWith(m.surface, start)) continue
    let last = i
    while (tokens[last] && tokens[last].end < start + m.surface.length) last++
    if (tokens[last]?.end !== start + m.surface.length) continue
    if (m.surface === '組み立て' && t.pos !== '動詞') continue
    if (m.surface === 'ふるまい' && (after.startsWith('なさい') || before.endsWith('として') && after.startsWith('、')))
      return { count: 1, pos: '動詞', lemma: 'ふるまう', meaning: '行动，表现' }
    if (m.surface === 'ふいに' && quote === m.surface) continue
    const following = tokens[last + 1]
    if (m.shortCause && following?.base !== 'れる') continue
    // The e-row stem before ば is a conditional, not a potential form.
    const can = m.can && following?.quote !== 'ば'
      ? m.lemma.slice(0, -1) + ({ 'す': 'せ', 'う': 'え', 'る': 'れ' })[m.lemma.at(-1)] + 'る' : undefined
    if (can && !m.surface.endsWith('る') && !/^(て|た|ない|ぬ|ます|ず)$/u.test(following?.base)) continue
    return { ...m, count: last - i + 1, meaning: m.explanation, potential: can }
  }
  if (nouns.has(quote) && t.pos === '動詞' && /^(?:[。、「」』・）（0-9]|です|と|より|など|[のをがやにではも]|$)/u.test(after))
    return local(quote, '名詞', nouns.get(quote), 1, quote)
  if (quote === 'しめ切り' && after.startsWith('後')) return local(quote, '名詞', '截止日期', 1, 'しめきり')
  if (quote === 'たい' && tokens[i+1]?.quote === 'せつな')
    return { ...local('たいせつ', '名詞', '重要，珍贵', 2, 'たいせつな'), adjective: true }
  if (quote === '待ち伏せ' && after.startsWith('(注')) return local(quote, '名詞', '埋伏，守候', 1, 'まちぶせ')
  if (quote === '主' && after.startsWith('な') && tokens[i+1]?.quote === 'な')
    return local('主な', '連体詞', '主要的', 2, 'おもな')
  if (quote === '手軽' && after.startsWith('さ')) return local('手軽', '名詞', '简便，轻松', 1, 'てがる')
  if (quote === '角' && before.endsWith('あの') && after.startsWith('まで')) return local('角', '名詞', '转角', 1, 'かど')
  if (quote === 'のみ' && before.endsWith('期間に')) return local('のみ', '助詞', '仅限于', 1, quote)
  if (quote === 'はって' || quote === 'はっ') {
    if (before.endsWith('胸を')) return { count: 1, lemma: '張る', pos: '動詞' }
  }
  if (quote === 'おき' && before.endsWith('ずに')) return { count: 1, lemma: 'おく', pos: '動詞' }
  if (quote === 'こさ' && before.endsWith('持って')) return { count: 1, lemma: '来る', pos: '動詞', kana: 'こさ' }
  if (quote === '生' && /^で(?:鑑賞|演劇|、好きな出演者)/u.test(after) && tokens[i+1]?.quote === 'で')
    return local('生で', '副詞', '现场观看、亲临现场', 2, 'なまで')
  if (quote === 'たら' && before.endsWith('分') && tokens[i+1]?.quote === 'ず')
    return local('足らず', '名詞', '不足，少于', 2, 'たらず')
  for (const [left, phrase, right, meaning] of exceptional) {
    if (!before.endsWith(left) || !phrase.startsWith(quote) || !text.startsWith(phrase + right, start)) continue
    const end = tokens.findIndex((v, j) => j >= i && v.end === start + phrase.length)
    if (end >= i) return { ...local(phrase, '表現', meaning, end - i + 1), isolated: true }
  }
}
