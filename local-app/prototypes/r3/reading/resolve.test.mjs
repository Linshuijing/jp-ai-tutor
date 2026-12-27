import test from "node:test"
import assert from "node:assert/strict"
import {validateAnchor} from "../../r2/contracts/validate.mjs"
import {analyze} from "./resolve.mjs"

// Original development examples. Brackets encode only the user's selection.
function input(marked,prefix=[]) {
  const text = marked.replace(/[【】]/gu,"")
  const raw = []
  for (const m of marked.matchAll(/【([^【】]+)】/gu)) {
    const start = m.index-2*raw.length
    raw.push({p:prefix.length,start,end:start+m[1].length,quote:m[1]})
  }
  const snapshot={articleId:"local",articleVersion:"v1",materialFamilyId:"dev",
    paragraphs:[...prefix,text],rights:{uses:[],basis:null}}
  return {snapshot,raw}
}

function validated(request,status="matched") {
  const before=structuredClone(request)
  const result=analyze(request)
  assert.deepEqual(request,before)
  assert.equal(result.status,status,JSON.stringify(result))
  const {snapshot,raw}=request
  const ref={articleId:snapshot.articleId, articleVersion:snapshot.articleVersion}
  const {candidates}=result
  assert.equal(candidates.length===1,status==="matched")
  assert.equal(candidates.length>1,status==="ambiguous")
  for (const c of candidates) {
    assert(c.lemma && !/[〜～~]/u.test(c.lemma))
    assert(c.signals.length && c.signals.every(s=>typeof s==="string" && s.trim()))
    validateAnchor({...ref,raw,expanded:c.expanded},snapshot)
    for (const segments of [c.expanded,c.markers,c.scope]) {
      if (segments===c.markers && !segments.length) continue
      validateAnchor({...ref,raw:segments,expanded:c.scope},snapshot)
      for (const x of segments)
        assert(c.scope.some(s=>s.p===x.p && s.start<=x.start && x.end<=s.end))
    }
  }
  return candidates
}

const positive=[
  ["棚の奥に封筒が【ありま】した。","ある","ありました","动词"],
  ["受付は二階に【あ】る。","ある","ある","动词"],
  ["【ある】研究者が相談に来た。","ある","ある","连体词"],
  ["小舟で湖を渡ったことが【あ】る。","ある","たことがある","动词","たことがある"],
  ["納豆を食べ【たこと】はありません。","ある","たことはありません","动词","たことがある"],
  ["沖で泳いだことも【あります】。","ある","だこともあります","动词","たことがある"],
  ["休日は映画を見ることが【ある】。","ある","ことがある","动词","ことがある"],
  ["戸棚に【あっ】た。","ある","あった","动词"],
  ["市内に空室が【あり】そうだ。","ある","あり","动词"],
  ["この建物は図書館で【ある】。","である","である","助动词","である"],
  ["当日は休館日では【ありませ】ん。","である","ではありません","助动词","である"],
  ["引き出しの【中】にある。","中","中","名词",undefined,"なか"],
  ["袋の【中】を見せてください。","中","中","名词",undefined,"なか"],
  ["一晩【中】庭で話した。","中","中","接尾词",undefined,"じゅう"],
  ["世界【中】から注文が届いた。","中","中","接尾词",undefined,"じゅう"],
  ["運転【中】は端末を触らない。","中","中","接尾词",undefined,"ちゅう"],
  ["現在は研修【中】です。","中","中","接尾词",undefined,"ちゅう"],
  ["父に電話を【かけま】した。","かける","電話をかけました","动词","電話をかける"],
  ["丸い眼鏡を【掛けて】いる。","掛ける","眼鏡を掛けている","动词","眼鏡をかける"],
  ["準備に手間を【かけな】かった。","かける","手間をかけなかった","动词","手間をかける"],
  ["隣の人に声を【かけ】た。","かける","声をかけた","动词","声をかける"],
  ["声を【か】けずに通った。","かける","声をかけずに","动词"],
  ["作業時間を【かけ】た。","かける","かけた","动词"],
  ["海外から国際電話を【掛け】ました。","掛ける","国際電話を掛けました","动词","国際電話をかける"],
  ["三時間を【かけ】て仕上げた。","かける","三時間をかけて","动词"],
  ["壁に絵を【掛け】ました。","掛ける","掛けました","动词"],
  ["電話を。絵を【かけ】た。","かける","かけた","动词"],
  ["皿の端が【欠け】ていた。","欠ける","欠けていた","动词"],
  ["論拠が【欠け】ています。","欠ける","欠けています","动词"],
  ["小説を読み【かけ】て眠った。","かける","かけて","接尾词","かける"],
  ["手紙は書き【かけ】です。","かける","かけ","接尾词","かける"],
  ["先月、橋が完成した【そう】です。","そうだ","そうです","语法","传闻"],
  ["明日の当番は田中さんだ【そう】だ。","そうだ","そうだ","语法","传闻"],
  ["弟は来ない【そう】だ。","そうだ","そうだ","语法","传闻"],
  ["試合が始まり【そう】だ。","そうだ","そうだ","语法","样态"],
  ["楽し【そう】に踊った。","そうだ","そうに","语法","样态"],
  ["空が暗くて雨が降り【そう】です。","そうだ","そうです","语法","样态"],
  ["よさ【そう】な案が浮かんだ。","そうだ","そうな","语法","样态"],
  ["一人でも帰れる【ように】なりました。","ようになる","ようになりました","语法","ようになる"],
  ["甘い物を食べない【ように】なった。","ようになる","ようになった","语法","ようになる"],
  ["毎朝窓を開ける【よう】にしています。","ようにする","ようにしています","语法","ようにする"],
  ["夜は走らないように【した】。","ようにする","ようにした","语法","ようにする"],
  ["弟が風邪を【ひい】た。","風邪を引く","風邪をひいた","搭配"],
  ["また風邪を【引い】てしまいました。","風邪を引く","風邪を引いて","搭配"],
  ["また風邪を【引いて】しまいました。","風邪を引く","風邪を引いて","搭配"],
  ["風邪を引いて【しまい】ました。","てしまう","てしまいました","语法","てしまう"],
  ["日記を全部読んで【しま】った。","てしまう","でしまった","语法","てしまう"],
  ["全部飲ん【じゃ】った。","てしまう","じゃった","语法","てしまう"],
  ["遅くなっ【てしまい】そうだ。","てしまう","てしまい","语法","てしまう"],
  ["予約を忘れ【ちゃ】った。","てしまう","ちゃった","语法","てしまう"]
]
for (const [marked,lemma,quote,pos,construction,reading] of positive) {
  test(marked,()=>{
    const [c]=validated(input(marked))
    assert.equal(c.lemma,lemma)
    assert.deepEqual(c.expanded.map(x=>x.quote),[quote])
    assert.equal(c.pos,pos)
    if (construction) assert.equal(c.construction,construction)
    if (reading) assert.equal(c.reading,reading)
  })
}

for (const [marked,scope] of [
  ["🌲歩け【ば】歩くほど体が温まる。","歩けば歩くほど"],
  ["急げば急ぐ【ほ】ど間違いやすい。","急げば急ぐほど"],
  ["考えれ【ば】、考える【ほど】難しい。","考えれば、考えるほど"],
  ["費用は安けれ【ば】安いほどいい。","安ければ安いほど"],
  ["練習すれ【ば】練習するほど自信がつく。","練習すれば練習するほど"],
  ["【見れば見るほど】似ている。","見れば見るほど"],
  ["買えば買うほど、読め【ば】読むほど迷う。","読めば読むほど"]
]) test(marked,()=>{
  const [c]=validated(input(marked,["前の段落。"]))
  assert.equal(c.lemma,"ば…ほど")
  assert.equal(c.scope[0].quote,scope)
  assert.equal(c.scope[0].p,1)
  assert.deepEqual(c.markers.map(x=>x.quote),["ば","ほど"])
  assert.deepEqual(c.expanded,c.markers)
})

test("共享的て保留两个候选，搭配与补助动词各自覆盖该字",()=>{
  const cs=validated(input("弟は風邪を引い【て】しまった。"),"ambiguous")
  assert.deepEqual(cs.map(c=>c.lemma),["風邪を引く","てしまう"])
  assert.equal(cs[0].expanded[0].end,cs[1].expanded[0].start+1)
  assert.equal(cs[1].markers[0].quote,"てしまった")
})

test("同表层重复出现时按原文绝对坐标取对应语境",()=>{
  const [a]=validated(input("晴れ【そう】だが、明日は雨だそうだ。"))
  const [b]=validated(input("晴れそうだが、明日は雨だ【そう】だ。"))
  assert.equal(a.construction,"样态")
  assert.equal(b.construction,"传闻")
  assert(a.expanded[0].end<b.expanded[0].start)
  assert.equal(validated(input("会議中、机の【中】を探した。"))[0].reading,"なか")
})

test("孤立同形与候选不足",()=>{
  for (const marked of ["【ある】","【中】","【かける】"]) validated(input(marked),"ambiguous")
})
for (const marked of [
  "雨が降れ【ば】、駅まで三分ほどだ。","読め【ば】書くほど楽しい。",
  "走れば【走る】ほど疲れる。","走れ【ば】急ぐ【ほど】疲れる。",
  "電車で【出かけた】。","【中】国語を話す。","本を棚に置いて【ある】。",
  "【電話】をかける。","眼鏡【を】掛けた。",
  "【ある】いは延期する。","【そう】だ、切手を買おう。","かわい【そう】だ。","今日は【あった】かい。",
  "棚に靴を【しまった】。","忘れない【ように】。","📕【風】が吹いた。","本【がある。隣】に椅子がある。"
]) test("拒答 "+marked,()=>validated(input(marked),"refused"))

test("无效输入、错引文、代理对中间、倒序、跨段不能产生候选",()=>{
  const good=input("𠮷田さんが見れ【ば】見る【ほど】迷う。")
  for (const raw of [[],null,[{p:0,start:1,end:2,quote:"\uDFB7"}],
    [{...good.raw[0],quote:"に"}],good.raw.toReversed(),[good.raw[0],good.raw[0]]])
    validated({...good,raw},"refused")
  const both=input("見れば見る【ほど】迷う。",["見れば"])
  both.raw.unshift({p:0,start:2,end:3,quote:"ば"})
  validated(both,"refused")
  assert.equal(analyze().status,"refused")
})

test("材料元数据不决定候选",()=>{
  const r=input("会議【中】です。")
  const other={...r.snapshot,articleId:"other",articleVersion:"v2",materialFamilyId:"x"}
  assert.deepEqual(analyze(r),analyze({...r,snapshot:other}))
})

test("生产性检查，替换谓语词干及五段词尾，加入标点和代理对",()=>{
  // Generated forms are not a list of recognized whole sentences in the resolver.
  for (const [dict,conditional] of [
    ["習う","習え"],["働く","働け"],["稼ぐ","稼げ"],["探す","探せ"],["待つ","待て"],
    ["死ぬ","死ね"],["遊ぶ","遊べ"],["悩む","悩め"],["語る","語れ"],["調べる","調べれ"],
    ["来る","来れ"],["する","すれ"],["明るい","明るけれ"]
  ]) {
    const pair=conditional+"ば、"+dict+"ほど"
    const [c]=validated(input("🌱"+conditional+"【ば】、"+dict+"【ほど】。"))
    assert.equal(c.scope[0].quote,pair)
    assert.equal(c.scope[0].start,2)
    assert.equal(c.lemma,"ば…ほど")
    validated(input(conditional+"【ば】閉じるほど。"),"refused")
  }
})

test("无前置标注时也能找回短语法标志，句末标点不进入补全",()=>{
  const [c]=validated(input("荷物を発送している【そうだ。】"))
  assert.equal(c.expanded[0].quote,"そうだ")
  assert.equal(c.construction,"传闻")
  const [other]=validated(input("今にも寝【そう】。"))
  assert.equal(other.construction,"样态")
})

test("同一段内两个表达各自定位，跨多个不相关标志拒答",()=>{
  const request=input("宿題を終えた。父に電話をかけて、母にも電話を【かけ】ました。")
  const [c]=validated(request)
  assert.equal(c.expanded[0].start,request.snapshot.paragraphs[0].lastIndexOf("電話を"))
  validated(input("父に電話を【かけ】て、母にも電話を【かけ】ました。"),"refused")
})

test("经验接续保留た或だ，非过去的偶发形式不借用过去标志",()=>{
  for (const [s,marks] of [["空を飛ん【だこと】がある。",["だ","ことがある"]],
    ["一度試し【たこと】もある。",["た","こともある"]],
    ["休日は買い物に行く【こと】がある。",["ことがある"]]]) {
    const [c]=validated(input(s))
    assert.deepEqual(c.markers.map(x=>x.quote),marks)
    assert.deepEqual(c.scope,c.expanded)
    assert.equal(c.expanded[0].quote,marks.join(""))
  }
})
