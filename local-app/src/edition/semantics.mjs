import { connectContrasts } from './contrast-links.mjs'
// These associations navigate by headword. They do not authorize merging study records.
const pairs = {
  反义: '大きい 小さい|高い 低い|高い 安い|長い 短い|多い 少ない|暑い 寒い|熱い 冷たい|明るい 暗い|強い 弱い|早い 遅い|良い 悪い|新しい 古い|増える 減る|増やす 減らす|上がる 下がる|始まる 終わる|入る 出る|買う 売る|貸す 借りる|賛成 反対|成功 失敗|安全 危険|必要 不要|以前 以後|以上 以下|肯定 否定|具体的 抽象的|簡単 難しい|便利 不便|可能 不可能|近い 遠い|進む 戻る|開ける 閉める',
  近义: '大切 重要|すぐ 直ちに|とても 非常に|ほとんど 大部分|少し ちょっと|たぶん おそらく|必ず きっと|しかし だが|だから それで|わけ 理由|意見 考え|いろいろ さまざま|ほぼ だいたい|突然 急に|ついに とうとう|やっと ようやく',
  辨析: 'ようになる ようにする|ために ように|ながら つつ|そうだ らしい|ば たら|しか だけ|まで までに|は が|に で|から ので|こと もの|見る 見える|聞く 聞こえる|知る 分かる|会う 合う|掛ける 欠ける|貸す 返す',
}
const frames = [
  ['電話をかける', '打电话', '電話', 'かける', '掛ける'],
  ['時間をかける', '花时间', '時間', 'かける', '掛ける'],
  ['眼鏡をかける', '戴眼镜', '眼鏡', 'かける', '掛ける'],
  ['風邪を引く', '感冒', '風邪', '引く'],
  ['役に立つ', '派上用场', '役', '立つ'],
  ['気を付ける', '注意', '気', '付ける'],
  ['気に入る', '中意', '気', '入る'],
  ['気がする', '感觉', '気', 'する'],
  ['手に入れる', '获得', '手', '入れる'],
  ['目にする', '看到', '目', 'する'],
  ['写真を撮る', '拍照', '写真', '撮る'],
  ['電車に乗る', '乘电车', '電車', '乗る'],
  ['電車を降りる', '下电车', '電車', '降りる'],
  ['本を読む', '读书', '本', '読む'],
  ['日記を書く', '写日记', '日記', '書く'],
  ['目標を立てる', '定目标', '目標', '立てる'],
  ['意見を述べる', '陈述意见', '意見', '述べる'],
  ['影響を与える', '施加影响', '影響', '与える'],
  ['興味を持つ', '感兴趣', '興味', '持つ'],
  ['決して～ない', '绝不', '決して'],
  ['必ずしも～ない', '未必', '必ずしも'],
  ['まるで～ようだ', '简直像', 'まるで', 'ようだ'],
  ['たとえ～ても', '即使', 'たとえ', 'ても'],
  ['もし～なら', '假如', 'もし', 'なら'],
  ['せっかく～のに', '难得……却', 'せっかく', 'のに'],
]
const grammar = {
  条件: 'ば と なら たら としたら とすれば とすると さえ～ば 限り 次第',
  原因: 'から ので ため ために おかげで せいで ものだから ばかりに ことから',
  转折让步: 'のに ても けれども けど ながら つつ ものの にもかかわらず くせに ところが',
  推测判断: 'そうだ らしい ようだ みたいだ だろう でしょう かもしれない はずだ に違いない と思う',
  时间顺序: '間 間に うちに たびに とき 前に 後で てから ながら 最中に ところ ところだ とたんに 次第',
  变化习惯: 'ようになる ようにする ことになる ことにする ていく てくる ようにしている',
  比较程度: 'ほど より ば～ほど くらい ぐらい に比べて ほど～ない',
  目的: 'ために ように に行く',
  限定强调: 'だけ しか しか～ない のみ こそ さえ まで ばかり に限り に限る',
  义务禁止: 'なければならない なくてはならない てはいけない てはならない ざるを得ない べきだ',
  许可请求: 'てもいい てもよい てください てもらえませんか てもかまわない てほしい',
  引用传闻: 'と という だそうだ そうだ によると によれば と言われている とのことだ',
}
export function functionsFor(title) {
  return Object.keys(grammar).filter((k) => grammar[k].split(' ').includes(title.replaceAll('~', '～')))
}
export function connect(index, records, heading) {
  const lists = new Map()
  for (const { card } of index) {
    const t = heading(card)
    if (!lists.has(t)) lists.set(t, [])
    lists.get(t).push(card)
  }
  for (const [type, rows] of Object.entries(pairs))
    for (const row of rows.split('|')) {
      const [a, b] = row.split(' ')
      for (const [x, y] of [
        [a, b],
        [b, a],
      ])
        for (const c of lists.get(x) ?? []) {
          if (!lists.get(y)?.some((other) => other.kind === c.kind)) continue
          const r = records.get(c.id)
          r.relations.push({ type, title: y })
          r.tags.add(type)
        }
    }
  connectContrasts(lists,records)
  for (const [phrase, meaning, ...words] of frames)
    for (const t of words)
      for (const c of lists.get(t) ?? []) {
        const r = records.get(c.id)
        r.tags.add('搭配与呼应')
        r.frames.push({ phrase, meaning, others: words.filter((w) => w !== t && lists.has(w)) })
      }
}
