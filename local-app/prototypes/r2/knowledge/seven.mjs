// Original examples for offline tests. IDs and language analyses are proposals only.
// Compact columns: usage, entry, reading, meaning, formation, surface examples,
// original sentence, raw quote, expanded quote(s). No imported article text.
const rows = [
  ['A1','aru.v','ある','存在、有','存在对象＋が＋ある（五段，特殊否定）','ある/あります/あれば/あった/ない/ありません','机に本がある。','ある','ある'],
  ['A2','aru.det','ある','某个','连体词＋名词，不活用','ある','ある学生が質問した。','ある','ある'],
  ['A3','dearu.cop','である','判断及其否定','名词＋である／ではない等','である/ではない/ではありません/でもありません','これは例外ではありません。','ありません','ではありません'],

  ['B1','naka.n','なか','内部、之中','名词＋の＋中','中/なか','箱の中に鍵がある。','中','中'],
  ['B2','juu.suf','じゅう','整个范围或期限内','时间、空间或范围名词＋中','中/じゅう','一日中、雪が降った。','中','中'],
  ['B3','chuu.suf','ちゅう','活动正在进行','活动或状态名词＋中','中/ちゅう','今は会議中です。','中','中'],

  ['C1','kakeru.v','かける','悬挂','物を掛ける（一段他动词）','掛ける/掛けた/掛けて/かける/かけた/かけて','壁に絵を掛けた。','掛け','掛けた'],
  ['C2','kakeru.v','かける','打电话','電話をかける（一段他动词）','かける/かけた/かけて/掛ける/掛けた','母に電話をかけた。','かけ','かけた'],
  ['C3','kakeru.v','かける','花费','時間等＋を＋かける（一段他动词）','かける/かけた/かけて/掛ける/掛けた','準備に時間をかける。','かける','かける'],
  ['C4','kakeru.v','かける','戴眼镜','眼鏡をかける（一段他动词）','掛ける/掛けた/掛けて/かける/かけた/かけて','眼鏡をかけて読む。','かけて','かけて'],
  ['C5','kakeru.lack','かける','缺少、不足','属性＋が＋欠ける（一段自动词）','欠ける/欠けた/欠けて/欠けている/かける','説明に具体性が欠けている。','欠けて','欠けている'],
  ['C6','kakeru.aux','かける','动作刚开始或未完成','动词连用形＋かける','かける/かけた/かけて/かけの','返事を言いかけて、口を閉じた。','かけて','かけて'],
  ['C7','kakeru.lack','かける','物体缺损','物体＋が＋欠ける（一段自动词）','欠ける/欠けた/欠けて/かけた','茶碗の縁が欠けた。','欠けた','欠けた'],

  ['D1','souda.g','そうだ','传闻','普通形＋そうだ，名词和形二肯定现在式保留だ','そうだ/そうです','予報によると明日は雨だそうだ。','そう','そうだ'],
  ['D2','souda.g','そうだ','样态','动词连用形／形一去い／形二词干＋そうだ，另有よさそう等例外','そうだ/そうです/そうな/そうに','雨が降りそうだ。','そう','そうだ'],

  ['E1','youninaru.g','ようになる','能力变化','可能表达等＋ようになる','ようになる/ようになった/ようになります','漢字が読めるようになった。','ように','ようになった'],
  ['E2','youninaru.g','ようになる','习惯或状态变化','辞书形或ない形＋ようになる','ようになる/ようになった/ようになります','最近、毎朝歩くようになった。','ように','ようになった'],
  ['E3','younisuru.g','ようにする','主动设法做到','辞书形或ない形＋ようにする','ようにする/ようにした/ようにしている/ようにします','毎朝歩くようにしている。','ように','ようにしている'],

  ['F1','kaze.hiku','かぜをひく','患感冒','風邪を＋引く（五段）','風邪を引く/風邪を引いて/風邪を引きます/風邪をひく','風邪を引いてしまった。','引い','風邪を引いて'],
  ['F2','teshimau.g','てしまう','非预期结果，可能有遗憾语气','动词て形＋しまう','てしまう/てしまった/でしまった/ちゃった','風邪を引いてしまった。','しまった','てしまった'],
  ['F3','teshimau.g','てしまう','动作完成','动词て形＋しまう','てしまう/てしまった/でしまった/ちゃった','残りの本も全部読んでしまった。','しまった','でしまった'],
  ['G1','bahodo.g','ば…ほど','越……越……','动词ば形＋同动词辞书形＋ほど，或形一ければ＋原形＋ほど','ば…ほど/ければ…ほど','📘読めば読むほど面白い。','ば','ば…ほど'],
]

function locate(text, quote) {
  const start = text.indexOf(quote)
  if (start < 0 || text.lastIndexOf(quote) !== start) throw Error('Non-unique fixture quote')
  return { p: 0, start, end: start + quote.length, quote }
}

export const snapshots = []
export const usages = rows.map(([usageId, entryId, reading, meaningZh, formation, forms, text, raw, expanded]) => {
  // The two occurrences of shared て belong to the same article.
  const articleId = 'original-' + (usageId === 'F2' ? 'F1' : usageId)
  const ref = { articleId, articleVersion: 'v1' }
  const found = snapshots.find(s => s.articleId === articleId)
  if (found && found.paragraphs[0] !== text) throw Error('Conflicting fixture text')
  if (!found) snapshots.push({
    ...ref, paragraphs: [text], materialFamilyId: articleId,
    rights: { uses: ['offline-test'], basis: 'Original R2 engineering fixture' },
  })
  return {
    target: { entryId, usageId, usageVersion: 1 },
    reading, meaningZh, formation, allowedForms: forms.split('/'),
    sourceId: articleId, reviewStatus: 'candidate',
    anchor: { ...ref, raw: [locate(text, raw)], expanded: expanded.split('…').map(q => locate(text, q)) },
  }
})

export const entries = [...new Set(usages.map(u => u.target.entryId))].map(entryId => ({
  entryId, reviewStatus: 'candidate',
  usageIds: usages.filter(u => u.target.entryId === entryId).map(u => u.target.usageId),
}))

export const relations = [
  { from: 'F2', to: 'F1', type: 'attachesTo', shared: { p: 0, start: 5, end: 6, quote: 'て' } },
  { from: 'D1', to: 'D2', type: 'contrast' },
  { from: 'E2', to: 'E3', type: 'contrast' },
]
