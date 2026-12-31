// Used only at the versioned offsets in n3-positions. In particular, a kana
// spelling in this set is not evidence for the same meaning in another text.
const gloss = new Map(Object.entries({
  閉店する:'关店，结束营业', オープンする:'开业', 出し合う:'各自拿出一部分，共同凑齐',
  開店する:'开店营业', 一泊する:'过一夜，住一晚', バラバラ:'零散，各不相同',
  起き上がる:'起身，坐起来', 試食する:'试吃', 捕れる:'捕得到，捕获到',
  入園する:'进入园区', 遠慮ない:'不必客气，没有顾虑', 引っ越しする:'搬家',
  眠らせる:'使入睡，哄睡', 発券する:'出票，打印票券', 愛用する:'喜爱并经常使用',
  お答えする:'回答对方，自谦说法', 休館する:'闭馆，暂停开放', 読み始める:'开始读',
  売り切れる:'售罄', 移り住む:'移居，迁到别处居住', 締め切る:'截止，停止受理',
  待ち合わせる:'约好时间地点碰面', 買い替える:'换购', 向かい合う:'面对面，相对而坐',
  買い物する:'购物', 語り合う:'相互交谈', 落ち着く:'平静下来，安定下来', 買い取る:'收购，买下',
}))
const compounds = new Map([
  ['出す','合う','出し'], ['起きる','上がる','起き'], ['売る','切れる','売り'],
  ['移る','住む','移り'], ['締める','切る','締め'], ['待つ','合わせる','待ち'],
  ['買う','替える','買い'], ['向かう','合う','向かい'],
].map(pair => [pair[2] + pair[1], pair]))

const potential = new Map(Object.entries({
  飲める:'飲む', 滑れる:'滑る', 買い取れる:'買い取る', 増やせる:'増やす',
  語り合える:'語り合う', 落ち着ける:'落ち着く', 行える:'行う', 落とせる:'落とす', 返せる:'返す',
}))
const kanaForms = new Map(Object.entries({
  こわれる:['壊れる','损坏，坏掉'], にぎやか:['賑やか','热闹，充满活力'],
  ごぶさたする:['ご無沙汰する','久未联系，用于久别后的问候'], おろす:['下ろす','从账户取钱'],
  こぐ:['漕ぐ','蹬自行车，划船'], がまんする:['我慢する','忍耐，克制'],
  ふく:['拭く','擦拭'], とける:['溶ける','冰受热融化'], けずる:['削る','削薄，刨碎'],
  たべる:['食べる','吃'], しめ切る:['締め切る','截止，停止受理'],
  ゆれる:['揺れる','摇晃，晃动'], とまる:['止まる','车停下，停在某处'], えらぶ:['選ぶ','选择'],
}))

export function reviewedN3Head(text, tokens, i, original, formation) {
  const t = tokens[i], { start, quote } = t
  const before = text.slice(0, start)
  const note = (page, comment, outcome = '原卷写法') => ({ page, comment, outcome })
  const local = (lemma, pos, count, meaning, kana, extra) =>
    ({ lemma, pos, count, complete:true, meaning, kana, ...extra })
  let head = { ...original }
  if (potential.has(head.lemma)) {
    head.potential = head.lemma
    head.lemma = potential.get(head.lemma)
  }
  if (quote === 'ねっ') return local('ねっ','感動詞',1,'唤起对方注意，相当于“你看”','ねっ')
  if (quote === 'ようす') return local('様子','名詞',1,'情况，样子','ようす')
  if (quote === 'ぬるめ') return local('ぬるめ','名詞',1,'ぬるい ＋ め，水温偏低、稍凉','ぬるめ')
  if (quote === '逆だっ') return local('逆','名詞',2,'逆 ＋ だったら，如果顺序相反','ぎゃくだったら')
  if (quote === '生') return local('生で','副詞',2,'不经烹煮，生吃','なまで')
  if (quote === 'しめ切り' && before.endsWith('応募'))
    return local('締め切り','名詞',1,'报名截止时间','しめきり')
  if (quote === 'はいり' && before.endsWith('予約'))
    return local('はいりません','表現',3,'は ＋ 要りません，表示不需要预约。这里的「は」是提示助词。','はいりません',{isolated:true})
  if (quote === 'まっ' && before.endsWith('始まって')) {
    const meaning = '原卷重复了「まって」，结合前文按「始まっていた」理解，表示那时已经开始。'
    return local('まっていた','表現',4,meaning,'',{isolated:true,paper:note(7,meaning,'建议读法')})
  }
  // Some scans place the reading immediately after the kanji. The annotation
  // and its head stay in one selectable range, without a duplicated reading.
  const ruby = {
    納得:['納得','名詞',3,'なっとく','理解并认同'], 腰:['腰','名詞',2,'こし','腰部'],
    姿勢:['姿勢','名詞',2,'しせい','姿势，坐姿'], 硬:['硬め','名詞',3,'かため','偏硬一些'],
    柔:['柔らかい','形容詞',2,'やわらかい','柔软的'],
  }[quote]
  if (ruby) {
    const [lemma,pos,count,kana,definition] = ruby
    const meaning = definition + '。原卷在汉字后排有注音，读一次即可。'
    return local(lemma,pos,count,meaning,kana,{paper:note(7,meaning,'语境核实')})
  }
  if (quote === '我慢') {
    const meaning = '忍耐，克制。中间的「がまん」是前面「我慢」的注音。'
    return { lemma:'我慢する', pos:'動詞', count:3, suru:true, kana:'がまん'+tokens[i+2].quote,
      meaning, paper:note(tokens[i+2].quote === 'しよ' ? 7 : 8,meaning,'语境核实') }
  }
  if (quote === '防') {
    const meaning = '原卷写作「防せいだり」，按「防ぐ → 防いだり」理解，表示防止。'
    return local('防ぐ','動詞',2,meaning,'ふせい',{paper:note(8,meaning,'建议读法')})
  }
  if (quote === '走ら' || quote === 'さ' && before.endsWith('メモを') ||
      quote === '行わ' && before.endsWith('研究が')) {
    const [page, meaning] = quote === '走ら'
      ? [8,'原卷作「走られたら」，在设定跑步目标的语境下理解为“如果能跑到”，常用「走れたら」。']
      : quote === 'さ' ? [10,'原卷作「メモをされた」，结合前后文理解为朋友交给了她一张便条。']
      : [9,'原卷选项如此印刷。「研究が行われる」是被动表达，意为开展研究。']
    return { ...head, meaning, paper:note(page,meaning) }
  }
  if (head.lemma === '払わす' || head.lemma === '買わす') {
    head.lemma = head.lemma === '払わす' ? '払う' : '買う'
    head.shortCause = true
    head.meaning = head.lemma === '払う' ? '支付，这里是被要求付款' : '购买，这里是被迫购买'
  }
  if (head.lemma === 'はやい') {
    head.lemma = before.endsWith('分') ? '早い' : '速い'
    head.meaning = head.lemma === '早い' ? '时间提前，早' : '动作快，速度快'
  }
  if (head.lemma === 'けっこう') {
    head.lemma = '結構'
    head.meaning = before.endsWith('なくても') ? '可以，没关系' : '委婉拒绝，表示不用了'
  }
  const replacement = kanaForms.get(head.lemma)
  if (replacement) [head.lemma,head.meaning] = replacement
  head.meaning ??= gloss.get(head.lemma)
  if (formation) head.compound = compounds.get(head.lemma)
  return head
}
