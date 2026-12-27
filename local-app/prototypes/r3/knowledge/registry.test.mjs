import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bindUsage, registry, legacyCrosswalk } from './registry.mjs'
import { validateAlias, validateUsage } from '../../r2/contracts/validate.mjs'
import { snapshots, usages } from '../../r2/knowledge/seven.mjs'

function make(text, lemma, forms, meta = {}) {
  const span = quote => {
    const start = text.indexOf(quote)
    assert(start >= 0, quote)
    return { p:0, start, end:start+quote.length, quote }
  }
  const expanded = (Array.isArray(forms) ? forms : [forms]).map(span)
  return {
    snapshot:{ articleId:'dev', articleVersion:'v1', materialFamilyId:'original',
      rights:{uses:['offline-test'],basis:'Original test'},paragraphs:[text] },
    raw:structuredClone(expanded),
    candidate:{ lemma, expanded, scope:[span(text)], markers:[], signals:[], ...meta },
  }
}

function expect(input,id) {
  const before = structuredClone(input)
  const result = bindUsage(input)
  assert.equal(result.status,'verified',JSON.stringify({input,result}))
  assert.deepEqual(result.target, registry.find(u=>u.target.usageId===id).target)
  validateUsage(result.target)
  assert(result.basis.every(Boolean))
  assert.deepEqual(input,before)
}
function reject(input,status='pending') {
  const result = bindUsage(input)
  assert.equal(result.status,status,JSON.stringify({input,result}))
  assert(!('target' in result))
  assert(result.basis.length)
}

test('22 original usage identities retained, experience is an independent entry and source', () => {
  assert.equal(registry.length,23)
  assert.equal(new Set(registry.map(r=>r.target.usageId)).size,23)
  assert.equal(new Set(registry.map(r=>r.target.entryId)).size,16)
  for (const u of registry) {
    assert(u.sense && u.formation && u.source && u.reading && u.lemma)
    assert.equal(u.reviewStatus,'candidate')
    validateUsage(u.target)
  }
  for (const old of usages) {
    const u = registry.find(r=>r.target.usageId===old.target.usageId)
    assert.deepEqual(u.target,old.target)
    const snapshot = snapshots.find(s=>s.articleId===old.sourceId)
    const quote = snapshot.paragraphs[0]
    const candidate = {lemma:u.lemma,reading:u.reading,expanded:old.anchor.expanded,
      scope:[{p:0,start:0,end:quote.length,quote}],markers:[],signals:[]}
    expect({snapshot,raw:old.anchor.raw,candidate},u.target.usageId)
  }
})

test('real legacy references resolve to sample nodes only; even singleton aliases stay pending', () => {
  const {nodes} = JSON.parse(readFileSync(new URL('../../../src/n2/sample.json',import.meta.url)))
  const rows = legacyCrosswalk()
  assert.equal(rows.length,11)
  for (const {source,standardRef,alias} of rows) {
    validateAlias(alias)
    assert.equal(alias.state,'pending')
    const id = alias.legacyKey.slice(3)
    assert.equal(nodes[id].id,id)
    assert.equal(nodes[id].standard,standardRef)
    assert(source.endsWith('/'+id))
    assert.equal(alias.namespace,nodes[id].kind==='词汇'?'vocab':'grammar')
    assert(alias.candidates.every(t=>registry.some(r=>r.target===t)))
  }
  assert.equal(new Set(rows.map(r=>r.alias.legacyKey)).size,11)
  assert.deepEqual(rows.find(r=>r.alias.legacyKey.endsWith('492d1dccd0973f94')).alias.candidates.map(t=>t.usageId),['A1','A3'])
})

test('ある: case, prenominal modifier, copula and experience remain distinct', () => {
  expect(make('右手に書店があります。','ある','あります'),'A1')
  expect(make('ある研究者の意見を聞く。','ある','ある',{pos:'連体詞'}),'A2')
  expect(make('彼は職員でもありません。','である','ありません'),'A3')
  expect(make('京都へ行ったことがあります。','ある','あります',{construction:'たことがある',reading:'ある'}),'A4')
  expect(make('この雑誌を読んだことがある。','たことがある','だことがある'),'A4')
  const partial = make('海外で働いたことがある。','ある','たことがある')
  partial.raw = [{p:0,start:6,end:8,quote:'こと'}]
  expect(partial,'A4')
  reject(make('休日も働くことがある。','ある','ある',{construction:'たことがある'}))
  reject(make('橋がある。','ある','ある',{construction:'たことがある'}))
  reject(make('机に本がある。','ある','ある',{pos:'連体詞'}))
  reject(make('ある。','ある','ある',{pos:'動詞'}))
})

test('中: actual nominal, range and activity contexts overrule readings', () => {
  expect(make('財布の中から硬貨が出た。','中','中',{reading:'ナカ'}),'B1')
  expect(make('世界中を旅した。','中','中',{reading:'じゅう'}),'B2')
  expect(make('今月中に決めます。','中','中'),'B2')
  expect(make('現在、工事中です。','中','中',{reading:'ちゅう'}),'B3')
  reject(make('工事中です。','中','中',{reading:'なか'}))
  reject(make('中国語の教室。','中','中'))
  reject(make('中。','中','中',{reading:'じゅう'}))
})

test('かける: spelling, object and continuative are checked together', () => {
  for (const [id,text,form] of [
    ['C1','玄関に帽子を掛けておく。','掛けて'],
    ['C2','父に電話を掛けました。','掛けました'],
    ['C3','調査に費用をかけた。','かけた'],
    ['C4','サングラスをかけます。','かけます'],
    ['C5','この案は説得力に欠ける。','欠ける'],
    ['C6','手紙を書きかけた。','かけた'],
    ['C7','皿の角が欠けていた。','欠けていた'],
  ]) expect(make(text,'かける',form),id)
  reject(make('電話をかけた。','欠ける','かけた'))
  reject(make('眼鏡を掛けた。','掛ける','掛けた',{construction:'電話をかける'}))
  reject(make('駅で友人を見かけた。','かける','かけた'))
  reject(make('何かをかける。','かける','かける'))
})

test('そうだ: contrasting verbal forms and nominal だ, not candidate assertions', () => {
  expect(make('明日は雪が降るそうです。','そうだ','そうです',{construction:'伝聞'}),'D1')
  expect(make('この本は人気だそうだ。','そうだ','そうだ'),'D1')
  expect(make('雪が降りそうです。','そうだ','そうです',{construction:'様態'}),'D2')
  expect(make('おいしそうな料理だ。','そうだ','そうな'),'D2')
  reject(make('雪が降りそうだ。','そうだ','そうだ',{construction:'传闻'}))
  reject(make('明日帰るそうだ。','そうだ','そうだ',{construction:'样态'}))
  reject(make('そうだ、出かけよう。','そうだ','そうだ',{signals:['hearsay']}))
})

test('ように: change of ability, new habit, deliberate effort and unrelated purpose', () => {
  expect(make('妹も泳げるようになりました。','〜ようになる','ようになりました'),'E1')
  expect(make('毎晩、本を読むようになった。','～ようになる','ようになった'),'E2')
  expect(make('毎日野菜を食べるようにしています。','ようにする','ようにしています'),'E3')
  reject(make('英字が読めるようになった。','ようにする','ようになった'))
  reject(make('忘れないようにメモした。','ようになる','ように'))
})

test('shared て keeps both possible analyses pending; completion requires evidence', () => {
  const text = '風邪を引いてしまった。'
  for (const [lemma,form,id] of [['風邪を引く','風邪を引いて','F1'],['てしまう','てしまった','F2']]) {
    const request = make(text,lemma,form)
    expect(request,id)
    request.raw = [{p:0,start:5,end:6,quote:'て'}]
    reject(request)
  }
  expect(make('風邪をひきました。','風邪を引く','ひきました'),'F1')
  expect(make('宿題を全部やってしまいました。','てしまう','てしまいました'),'F3')
  expect(make('うっかり鍵を落としてしまった。','てしまう','てしまった'),'F2')
  reject(make('パンを食べてしまった。','てしまう','てしまった'))
  reject(make('うっかり全部食べてしまった。','てしまう','てしまった'))
  reject(make('綱を引いてしまった。','風邪を引く','引いて'))
})

test('conditional and proportional markers require corresponding forms in one scope', () => {
  for (const text of ['📙考えれば考えるほど迷う。','急げば急ぐほど危ない。','安ければ安いほど良い。','練習すればするほど上達する。']) {
    const r = make(text,'～ば～ほど',['ば','ほど'])
    r.candidate.markers = structuredClone(r.candidate.expanded)
    r.raw = r.raw.slice(0,1)
    expect(r,'G1')
    r.candidate.scope = r.candidate.expanded
    reject(r)
  }
  reject(make('急げば歩くほど疲れる。','ば…ほど',['ば','ほど']))
  reject(make('晴れれば、昨日ほど寒くない。','ば…ほど',['ば','ほど']))
})

test('invalid snapshots, stale pins, reordered markers, escaped scope and surrogate halves fail closed', () => {
  const good = make('📘読めば読むほど楽しい。','ば…ほど',['ば','ほど'])
  for (const change of [
    r=>{r.articleVersion='v0'}, r=>{r.candidate.articleVersion='v0'},
    r=>{r.candidate.articleId='old'}, r=>{r.raw[0].quote='は'},
    r=>{r.candidate.expanded.reverse()}, r=>{r.candidate.markers=[...r.raw].reverse()},
    r=>{r.candidate.scope=[r.raw[0]]}, r=>{r.candidate.scope=[]},
    r=>{r.candidate.markers=[{p:0,start:0,end:1,quote:r.snapshot.paragraphs[0][0]}]},
    r=>{r.snapshot.paragraphs[0]='版違い'}, r=>{r.snapshot.rights.basis=null},
  ]) {
    const r = structuredClone(good)
    change(r)
    reject(r,'unknown')
  }
  reject(make('晴れた。','晴れる','晴れた'),'unknown')
  reject(null,'unknown')
})

test('title, signals, unknown side fields, and previous calls cannot assign a target', () => {
  const request = make('ある日、橋がある。','ある','ある')
  request.candidate.signals = ['existence','A1']
  request.candidate.target = {usageId:'A1'}
  expect(request,'A2')
  const other = structuredClone(request)
  other.raw = other.candidate.expanded = [{p:0,start:6,end:8,quote:'ある'}]
  expect(other,'A1')
  other.raw = request.raw
  reject(other,'unknown')
  const returned = bindUsage(request)
  returned.target.usageId = 'D1'
  expect(request,'A2')
})

test('read-only sample: distinct senses within one legacy ある node use the actual local offset', () => {
  const {nodes,materials} = JSON.parse(readFileSync(new URL('../../../src/n2/sample.json',import.meta.url)))
  const samples = [
    ['492d1dccd0973f94',0,'ある','A1'], ['492d1dccd0973f94',1,'ある','A3'],
    ['c8a7e7c0b13ecfb2',0,'ある','A2'], ['41cd058aec41d2bd',0,'中','B2'],
    ['103990d036d9bf70',0,'中','B1'], ['9e25e4c2e6e2390e',0,'そうだ','D1'],
    ['91bb10fcc353613f',1,'ようになる','E2'], ['b854136ad50f3894',0,'ようにする','E3'],
  ]
  for (const [id,index,lemma,expected] of samples) {
    const r = nodes[id].refs[index]
    const s = materials[r.k][r.i]
    const start = r.start - s.start, end = r.end - s.start
    const span = {p:0,start,end,quote:s.text.slice(start,end)}
    const req = make(s.text,lemma,span.quote)
    req.raw = req.candidate.expanded = [span]
    req.snapshot.rights = {uses:[],basis:null}
    req.snapshot.articleId = 'sample-sentence-' + r.k + '-' + r.i
    expect(req,expected)
  }
})

test('conflicting references, malformed UTF-16, unrelated markers and untrusted hint text', () => {
  reject(make('手間を掛けました。','掛ける','掛けました',{pos:'自動詞'}))
  reject(make('会議中です。','中','中',{construction:'たことがある'}))
  const spaced = make('昨日、電話をかけた。','かける','かけた')
  spaced.candidate.markers = [{p:0,start:0,end:2,quote:'昨日'}]
  reject(spaced)
  reject(make('一日中電話をかけた。','中','中',{reading:'なか',signals:['じゅう']}))
  const wrong = make('ある人が来た。','ある','ある')
  wrong.snapshot.paragraphs[0] += '\ud800'
  reject(wrong,'unknown')
  reject(make('急げば急ぐほど良い。','ば…ほど','急げば急ぐほど',{
    markers:[{p:0,start:2,end:3,quote:'ば'},{p:0,start:5,end:7,quote:'ほど'}],
  }))
})
