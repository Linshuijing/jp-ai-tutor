// Rules emit offsets, never reconstructed normalized text.
function suffix(add,m,lemma,signal,construction=lemma) {
  const range=[m.index,m.index+m[0].length]
  add({lemma,pos:"语法",construction,range,marks:[range],signal})
}
function auxiliaries(text,add) {
  for (const m of text.matchAll(/そう(?:でした|だった|ではない|です|だ|な|に|で|(?=$|[、」]))/gu)) {
    const left=text.slice(Math.max(0,m.index-24),m.index).split(/[、，,「」\s]/u).at(-1)
    if (!left || /(?:かわい|可哀|ごち)$/u.test(left)) continue
    const verbStem=/(?:\p{Script=Han}[きぎしちびみりれえけげせねべめ]|来|見|寝|出|し|なり|あり|やみ|でき|こぼれ|られ|すぎ|始まり|終わり|死に|消え|晴れ|止まり|忘れ|倒れ|壊れ|崩れ|切れ|届き)$/u
    const adjectiveStem=/(?:よさ|なさ|眠|寒|暑|熱|危な|高|低|悪|強|弱|重|軽|痛|多|少な|おいし|うれし|おもしろ|大き|小さ|暖か|冷た|青|赤|甘|辛|安|遠|近)$/u
    const adjectivalNoun=/(?:元気|幸せ|静か|簡単|大変|丈夫|便利|暇|きれい|綺麗|親切|健康|心配)$/u
    if ([verbStem,adjectiveStem,adjectivalNoun].some(rule=>rule.test(left))) {
      suffix(add,m,"そうだ","连用形、形容词词干或特殊接续","样态")
    } else if (/[ただくぐすつぬぶむるうい]$/u.test(left) && !/^そう[なに]$/u.test(m[0])) {
      suffix(add,m,"そうだ","普通形接续","传闻")
    }
  }
  const forms=/ように(?:な(?:り(?:ました|ます|ません)|って(?:いる|いた|います|きた)?|った|る|らない|らなかった)|す(?:る|れば)|し(?:て(?:い(?:る|た|ます|ました|ない|ません))?|た|ます|ました|ない|よう|なかった))/gu
  for (const m of text.matchAll(forms)) {
    if (!/[うくぐすつぬぶむるい]/u.test(text[m.index-1] ?? "")) continue
    const change=m[0].startsWith("ようにな")
    suffix(add,m,change?"ようになる":"ようにする",
      change ? "谓语接ように＋なる，表示状态或能力变化" : "谓语接ように＋する，表示努力或习惯")
  }
}

function coldAndCompletion(text,add) {
  const cold=/風邪を(?:引|ひ)(?:いて|いた|き(?:ませんでした|ません|ました|ます)|かなかった|かない|けば|く|い(?=ちゃ))/gu
  for (const m of text.matchAll(cold)) {
    const range=[m.index,m.index+m[0].length]
    add({lemma:"風邪を引く",reading:"かぜをひく",pos:"搭配",construction:"風邪を引く",
      range,signal:"「風邪を」与「引く」的活用形构成搭配"})
  }
  const forms=/(?:て|で)しま(?:った|って|う|えば|い(?:ました|ます|ません|(?=そう|、))|わない)|[ちじ]ゃ(?:った|う|って|います|いました)/gu
  for (const m of text.matchAll(forms)) {
    const left=text.slice(0,m.index)
    if (!left || /[、，「」\s]$/u.test(left)) continue
    if (/^[でじ]/u.test(m[0]) ? !/[いん]$/u.test(left)
      : !/[一-龯いきしちにびみりえけげせてねべめれっ]$/u.test(left)) continue
    suffix(add,m,"てしまう","て／で接しまう或口语缩约；仅凭形式不能断定遗憾")
  }
}

// Derive the conditional of the exact repeated right-hand form. Merely finding
// ば before ほど would incorrectly accept conditions followed by approximate amounts.
function conditional(base) {
  if (base==="いい") return ["よけれ"]
  if (base.endsWith("い")) return [base.slice(0,-1)+"けれ"]
  const ending="うくぐすつぬぶむる".indexOf(base.at(-1))
  return ending<0 ? [] : [base.slice(0,-1)+"えけげせてねべめれ"[ending]]
}

function proportional(text,add) {
  for (const m of text.matchAll(/ば(?=([、,\s]*)([\p{Script=Han}ぁ-ゖァ-ヺー]{1,20}?)ほど)/gu)) {
    const base=m[2]
    if (base.length<2) continue
    const before=text.slice(0,m.index)
    const left=conditional(base).find(form=>before.endsWith(form))
    if (!left) continue
    const end=m.index+1+m[1].length+base.length+2
    add({lemma:"ば…ほど",pos:"语法",construction:"ば…ほど",
      marks:[[m.index,m.index+1],[end-2,end]],split:true,
      scope:[m.index-left.length,end],signal:"前项的ば形与后项重复的「"+base+"」相符"})
  }
}

export function constructions(text,add) {
  auxiliaries(text,add)
  coldAndCompletion(text,add)
  proportional(text,add)
}
