// Local lexical evidence. Patterns cover selected conjugations, not a full parser.
const leftOf = (s,i) => s.slice(Math.max(0,i-32),i).split(/[、，,「」]/u).at(-1)

function aru(text,add) {
  const form = /ある|あった|あれば|あり(?:ませんでした|ません|ました|ます|(?=そう|、))|なかった|ない/gu
  for (const m of text.matchAll(form)) {
    const a=m.index, b=a+m[0].length, left=leftOf(text,a), right=text.slice(b)
    const negative = /^な/u.test(m[0])
    if (m[0]==="ある" && /^(?:いは|く|き|け|こ|じ|まい)/u.test(right)) continue
    if (left.endsWith("て") || (m[0]==="あった" &&
      (/[しりみきちびぎ]$/u.test(left) || /^か[いくっ]/u.test(right)))) continue
    const copula = left.match(/で[はも]?$/u)?.[0]
    if (copula && (!negative || copula.length>1)) {
      // Avoid interpreting a resultative such as 積んである as the copula.
      if (copula==="で" && /[んい]で$/u.test(left)) continue
      const range=[a-copula.length,b]
      add({lemma:"である",pos:"助动词",reading:"である",range,marks:[range],
        construction:"である",signal:"判断形式 "+copula+m[0]})
      continue
    }
    const experience=left.match(/[ただ](?:こと|事)(?:が|は|も)?$/u)
    if (experience) {
      const range=[a-experience[0].length,b]
      const [past]=range
      add({lemma:"ある",reading:"ある",pos:"动词",construction:"たことがある",range,
        marks:[[past,past+1],[past+1,b]],signal:"过去形的「"+text[past]+"」接こと＋存在表达，提示经历"})
      continue
    }
    // Nonpast V + ことがある expresses occasional events, not past experience.
    if (/[うくぐすつぬぶむる]こと[がもは]$/u.test(left)) {
      const range=[a-3,b]
      add({lemma:"ある",reading:"ある",pos:"动词",construction:"ことがある",range,
        marks:[range],signal:"非过去形＋ことがある，可能表示有时发生"})
      continue
    }
    const existential = /[がにはも]$/u.test(left)
    if (negative && !existential) continue
    const noun = /^(?:[\p{Script=Han}ァ-ヺ]|ひと|ところ|もの|とき|こと)/u.test(right)
    const determiner = m[0]==="ある" && noun
    const exists = () => add({lemma:"ある",reading:"ある",pos:"动词",range:[a,b],
      signal:existential ? "前接格助词或提示助词" : "存在动词的表层候选"})
    const indefinite = () => add({lemma:"ある",reading:"ある",pos:"连体词",range:[a,b],
      signal:determiner ? "后接名词，可能表示某个" : "无上下文，保留连体词候选"})
    if (determiner && !existential) indefinite()
    else if (determiner && /[はも]$/u.test(left)) { exists(); indefinite() }
    else if (m[0]==="ある" && !existential && !left && !right) { exists(); indefinite() }
    else if (existential || m[0]!=="ある" || /^(?:の|と|か|が|らしい|そう|だろう)/u.test(right)) exists()
  }
}

function naka(text,add) {
  for (const m of text.matchAll(/中/gu)) {
    const a=m.index,b=a+1,left=leftOf(text,a),right=text.slice(b)
    const emit = (reading,pos,signal) => add({lemma:"中",reading,pos,signal,range:[a,b]})
    if (/^(?:国|央|学|心|旬|止|断|立|途|古|級|性|身|間|野|村|山|島|川|華|部|小|高|毒)/u.test(right)) continue
    if (left.endsWith("の")) {
      emit("なか","名词","「の」后表示内部或范围")
    } else if (/(?:一日|いちにち|一晩|一週間|一か月|一年|年|今週|今月|今日|明日|世界|全国|日本|国|町|街|家|学校|村|島|市|部屋|会場|体|身体|クラス|社|館|地球|[一二三四五六七八九十0-9０-９]+日)$/u.test(left)) {
      emit("じゅう","接尾词","时空或整体范围名词后的接尾用法")
    } else if (/(?:会議|授業|食事|電話|工事|営業|準備|移動|勉強|仕事|作業|旅行|試験|練習|実験|検討|調査|運転|勤務|休憩|留学|出張|入院|開催|放送|配信|使用|実施|受付|説明|故障|研修|休業|通話|集中|滞在|午前|期間|夏休み|[0-9０-９]+人)$/u.test(left)) {
      emit("ちゅう","接尾词","活动、期间或总数后的接尾用法")
    } else if (!left && /^[にはでをがへ]/u.test(right)) emit("なか","名词","方位名词后接助词")
    else if (!left && !right) {
      emit("なか","名词","无前后文，可能指内部")
      emit("ちゅう","接尾词","无前后文，可能指活动期间")
      emit("じゅう","接尾词","无前后文，可能指整个范围")
    }
  }
}

// Only lexicalized senses (calling, addressing, spending, wearing, imposing
// trouble, locking) expand. Physical objects such as 絵 remain verb-level.
const fixedObject = /((?:携帯|公衆|固定|国際)?電話|でんわ|声|(?:[一二三四五六七八九十百千何数0-9０-９]+)?時間|手間|費用|お金|眼鏡|メガネ|めがね|鍵|かぎ|迷惑|心配)を$/u
function kakeru(text,add) {
  const forms=/(?:か|掛|欠)け(?:て(?:い(?:ませんでした|ません|ました|ます|なかった|ない|た|る))?|ませんでした|ません|ました|ます|なかった|ない|ずに|れば|よう|られた|られる|る|た|の|(?=だ|です))/gu
  for (const m of text.matchAll(forms)) {
    const a=m.index, b=a+m[0].length, left=leftOf(text,a)
    const emit=(lemma,signal,pos="动词",construction)=>add({
      lemma,reading:"かける",pos,construction,range:[a,b],signal,
      ...(pos==="接尾词"?{marks:[[a,b]]}:{})
    })
    if (m[0].startsWith("欠")) { emit("欠ける","「欠」字表记，缺损或不足"); continue }
    const fixed=left.match(fixedObject)
    if (fixed) {
      const start=a-fixed[0].length
      // An unknown compound ending in a recognized noun isn't a known object.
      if (!/[\p{Script=Han}ァ-ヺ0-9０-９]$/u.test(text.slice(Math.max(0,start-2),start))) {
        add({lemma:m[0][0]==="掛"?"掛ける":"かける",reading:"かける",pos:"动词",
          construction:fixed[1]+"をかける",range:[start,b],trigger:[a,b],
          signal:"紧邻的「"+fixed[0]+"」限定了かける的搭配义"})
        continue
      }
      emit(m[0][0]==="掛"?"掛ける":"かける","名词左界不明确，仅返回动词")
      continue
    }
    const obj = left.match(/(声|電話|でんわ|時間|手間|費用|お金|金|日数|眼鏡|メガネ|めがね|絵|写真|時計|上着|コート|帽子|鍵|かぎ|水|塩|ソース|迷惑|心配|音楽|布団|毛布|カーテン|ポスター|額|鞄|かばん|タオル)(?:を|も|は)$/u)?.[1]
    if (obj) {
      emit(m[0][0]==="掛"?"掛ける":"かける","直前宾语为「"+obj+"」","动词",obj+"をかける")
    } else if (m[0][0]==="掛") emit("掛ける","掛字表记，需按对象核对义项")
    else if (/(?:言い|読み|書き|飲み|歩き|走り|泣き|聞き|作り|食べ|忘れ|眠り|倒れ|消え|死に|壊れ|止まり|開き|閉じ|降り|やり|立ち|考え|着替え)$/u.test(left)) {
      emit("かける","前接动词连用形，可能表示开始或未完成","接尾词","かける")
    } else if (/(?:具体性|説得力|能力|配慮|魅力|注意力|縁|端|歯|一部|角|皿|茶碗)[がに]$/u.test(left)) {
      emit("欠ける","缺损对象或不足属性与格助词相邻")
    } else if (!left || /[をにがはも]$/u.test(left)) {
      emit("掛ける","只有假名，未确认他动词义项")
      emit("欠ける","只有假名，无法排除缺损义")
    }
  }
}

export function lexical(text,add) {
  aru(text,add)
  naka(text,add)
  kakeru(text,add)
}
