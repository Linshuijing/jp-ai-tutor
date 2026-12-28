// Local display overlay; reviewed per dictionary ID, never used as an automatic scheduler mapping.
const verbs = [
  ['hang', 'かける', '动词', '悬挂', '壁に写真を掛ける'],
  ['wear', 'かける', '动词', '佩戴', '眼鏡をかける'],
  ['call', 'かける', '动词', '打电话', '電話をかける'],
  ['spend', 'かける', '动词', '花费', '時間をかける'],
  ['pour', 'かける', '动词', '浇、淋', '水をかける'],
  ['start', 'かける', '动词', '启动机器', 'エンジンをかける'],
]
const rows = {
  '3e73d866c969c91eefd2': [
    'ある',
    'aru',
    [
      ['exist', 'ある', '动词', '有、存在', '名词＋がある'],
      ['some', 'ある', '连体词', '某个', 'ある＋名词，如ある日'],
    ],
  ],
  '80ff338700b0b8f79471': [
    '中',
    'naka',
    [
      ['inside', 'なか', '名词', '里面、之中', '箱の中'],
      ['during', 'ちゅう', '接尾词', '正在进行', '仕事中'],
      ['throughout', 'じゅう', '接尾词', '整个范围或期限内', '一日中、世界中'],
    ],
  ],
  a790205a89b29e24a8c5: ['かける', 'kakeru', verbs],
  '3f81fbcd3c01608f9e15': ['掛ける', 'kakeru', verbs],
  d7ce49a4ce5ac38874db: [
    'お得',
    'otoku',
    [['value', 'おとく', '形容动词', '划算的，优惠的', 'お得な＋名词']],
  ],
  '551de6fe05ffe3368a24': [
    'そうだ',
    'sou',
    [
      ['hearsay', 'そうだ', '语法', '传闻、听说', '普通形＋そうだ，如降るそうだ'],
      ['appearance', 'そうだ', '语法', '样态、看起来', '动词ます形去ます＋そうだ，如降りそうだ'],
    ],
  ],
}
export function overlay(card) {
  if (card.id === 'db:532bd8996854d62a7466' && card.title === '湧き出る' && card.kind === '词汇')
    return { ...card, pos: ['自动2'] }
  const row = rows[card.id.slice(3)]
  if (!row || card.title !== row[0] || card.kind !== '词汇') return card
  const meanings = row[2].map(([key, reading, pos, meaning, text]) => ({
    key: row[1] + '.' + key,
    reading,
    pos,
    meaning,
    text,
  }))
  return { ...card, meanings, senses: meanings.map((x) => x.meaning) }
}
