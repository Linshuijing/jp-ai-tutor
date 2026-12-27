// Original, manually supplied development candidates. No linguistic inference or blind gold.
export function span(text, quote, p = 0) {
  const start = text.indexOf(quote)
  if (!quote || start < 0 || text.lastIndexOf(quote) !== start) throw Error("Non-unique quote: "+quote)
  return {p,start,end:start+quote.length,quote}
}

const word = (label,quote) => ({kind:"word",label,quote})
const phrase = (label,quote) => ({kind:"phrase",label,quote})
const grammar = (label,quote,...marks) => ({kind:"grammar",label,quote,marks})
const cases = []
function example(group,marked,mode,expected,why,...items) {
  const id = "D"+String(cases.length+1).padStart(2,"0")
  const text = marked.replace(/[【】]/g,"")
  const start = marked.indexOf("【"), end = marked.indexOf("】")-1
  const raw = [{p:0,start,end,quote:text.slice(start,end)}]
  const ref = {articleId:"dev-"+id,articleVersion:"v1"}
  const snapshot = {...ref,materialFamilyId:"dev-"+group,paragraphs:[text],rights:{uses:[],basis:null}}
  const occurrences = items.map(({kind,label,quote,marks},i) => ({
    occurrenceId:id+"-"+i,kind,label,scope:[span(text,quote)],
    ...(marks ? {anchors:marks.map(m=>span(text,m))} : {})
  }))
  cases.push({id,group,marked,why,expected,snapshot,data:{...ref,occurrences},request:{...ref,raw,mode}})
}

const O="original", G="grammar"
const exists=word("ある·存在","ある"), some=word("ある·某个","ある")
example("ある","机に鍵が【ある】。",O,exists.label,"物体的存在",exists)
example("ある","【ある】朝、橋が消えた。",O,some.label,"连体词修饰朝",some)
example("ある","【ある】",O,"ambiguous","孤立同形词缺上下文",exists,some)

example("中","箱の【中】に切手がある。",O,"なか","名词，内部",word("なか","中"))
example("中","ただいま会議【中】です。",O,"ちゅう","进行中的接尾词",word("ちゅう","中"),word("会議中","会議中"))
example("中","町【中】が停電した。",O,"じゅう","全镇范围",word("じゅう","中"),word("町中","町中"))

example("かける","子どもに【声をかけた】。",O,"声をかける","跨词搭配，搭话",
  phrase("声をかける","声をかけた"),word("声","声"),word("かける","かけた"))
example("かける","壁に絵を【かけ】た。",O,"掛ける","残选先补全挂画的谓语",
  word("掛ける","かけた"),phrase("絵を掛ける","絵をかけた"))
example("かける","【かける】",O,"ambiguous","缺少对象，保留多个义项",
  ...["挂","拨打","花费"].map(x=>word(x,"かける")))

const sou=word("そうだ","そうだ")
example("そうだ","雲が低い。雨が降り【そうだ】。",G,"样态","连用形接续",
  sou,grammar("样态","降りそうだ","そうだ"))
example("そうだ","予報では、明日は雨だ【そうだ】。",G,"传闻","普通形接续",
  sou,grammar("传闻","雨だそうだ","そうだ"))
example("そうだ","【そうだ】、鍵を返そう。",O,"想起来了","独立感叹",word("想起来了","そうだ"))

const change="ようになる／ようにする"
example(change,"毎朝泳げる【ようにな】った。",G,"ようになる","能力变化，补全标志",
  grammar("ようになる","泳げるようになった","ようになった"),word("なる","なった"))
example(change,"夜は画面を見ない【ようにしている】。",G,"ようにする","有意识的习惯",
  grammar("ようにする","見ないようにしている","ようにしている"),word("する","している"))
example(change,"【早く寝るようになった。】",O,"整句","整句优先",
  {kind:"sentence",label:"整句",quote:"早く寝るようになった。"},word("寝る","寝る"),
  grammar("ようになる","寝るようになった","ようになった"))

const cold="風邪を引いてしまった"
const layers=[word("引く","引いてしまった"),phrase("風邪を引く",cold),
  grammar("てしまう","引いてしまった","てしまった")]
example(cold,"風邪を【引い】てしまった。",O,"引く","优先补全教学词",...layers)
example(cold,"【風邪を引いてしまった】。",O,"風邪を引く","完整搭配",...layers)
example(cold,"風邪を引い【てしまった】。",G,"てしまう","不如意的结果",...layers)
example(cold,"𠮷田さんが風邪を【引いてしまった】。",O,"引く","代理对之后的同位词法竞争",...layers)

const more="～ば～ほど"
const linked=[grammar(more,"読めば読むほど","ば","ほど"),word("読む·条件","読めば"),
  word("読む","読む"),word("程度","ほど")]
example(more,"読め【ば】読むほど疑問が増える。",G,more,"第一处锚点",...linked)
example(more,"読めば【読む】ほど疑問が増える。",G,"読む","作用域中的实词仍可查",...linked)
example(more,"読めば読む【ほど】疑問が増える。",G,more,"第二处锚点",...linked)
example(more,"雨が降れ【ば】、駅まで十分ほどかかる。",G,"条件","后文ほど表约数",
  grammar("条件","雨が降れば","ば"),grammar("约数","十分ほど","ほど"))
example(cold,"【𠮷】田さんが風邪を引いた。",O,"𠮷田","完整代理对补全姓名",word("𠮷田","𠮷田"))
example(more,"歩け【ば】歩くほど、見える景色が変わる。",G,"unavailable","故意不给标注，不能猜答案")

export const development = cases
