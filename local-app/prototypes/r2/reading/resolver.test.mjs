import test from "node:test"
import assert from "node:assert/strict"
import {development,span} from "./seven.dev.mjs"
import {resolveSelection} from "./resolver.mjs"
import {replay} from "./replay.mjs"

const run = ({snapshot,data,request}) => resolveSelection(snapshot,data,request)
const dev = id => structuredClone(development.find(d=>d.id===id))
for (const d of development) {
  test(d.id+" "+d.marked+" · "+d.why,()=>{
    const x = run(d)
    if (["ambiguous","unavailable"].includes(d.expected)) {
      assert.equal(x.status,d.expected)
      assert.equal(x.primary,undefined)
      if (x.status==="ambiguous") assert(x.candidates.length>=2)
    } else {
      assert.equal(x.status,"matched")
      assert.equal(x.primary.label,d.expected)
      assert.equal(x.primary.target,undefined)
      assert.deepEqual(x.anchor.raw,d.request.raw)
      assert(x.anchor.expanded.length)
      assert(x.candidates.every(c=>c.reason))
    }
    const reversed = dev(d.id)
    reversed.data.occurrences.reverse()
    assert.deepEqual(run(reversed),x)
  })
}

test("原始选区、补全、同位词与语法理由分别保留",()=>{
  const d = dev("D16")
  delete d.request.mode
  const result = run(d)
  assert.deepEqual(result.anchor.raw,[{p:0,start:3,end:5,quote:"引い"}])
  assert.deepEqual(result.anchor.expanded,[{p:0,start:3,end:10,quote:"引いてしまった"}])
  assert.equal(result.primary.reason,"word-completion")
  assert.equal(result.candidates.length,3)
  const r = run(dev("D19"))
  assert.equal(r.primary.reason,"word-exact")
  assert.equal(r.anchor.raw[0].start,9)
  assert.equal(r.anchor.raw[0].end,16)
  assert.equal(r.candidates.find(c=>c.kind==="grammar").reason,"grammar-exact")
  assert.equal(run(dev("D18")).primary.reason,"grammar-anchor")
  assert.equal(run(dev("D17")).primary.reason,"phrase-exact")
  assert.equal(run(dev("D15")).primary.reason,"sentence-exact")
})

test("两个标志联动，跨度内的普通词不会被语法抢占",()=>{
  const a = run(dev("D20")), b = run(dev("D22"))
  assert.deepEqual(a.anchor.expanded,b.anchor.expanded)
  assert.deepEqual(a.anchor.expanded.map(x=>x.quote),["ば","ほど"])
  assert.equal(run(dev("D21")).candidates.find(c=>c.kind==="grammar").reason,"overlap-only")
  const d = dev("D20")
  d.request.raw = [span(d.snapshot.paragraphs[0],"ば読むほど")]
  assert.equal(run(d).primary.reason,"grammar-anchor")
})

function cross() {
  const d = dev("D20")
  const paragraphs = ["読めば","読むほど発見がある。"]
  const scope = paragraphs.map((s,p)=>span(s,s,p))
  const anchors = [span(paragraphs[0],"ば"),span(paragraphs[1],"ほど",1)]
  d.snapshot.paragraphs = paragraphs
  d.data.occurrences = [{...d.data.occurrences[0],scope,anchors}]
  d.request.raw = [anchors[1]]
  return d
}

test("跨段锚点均为段内坐标，原选区可以是单段或多段",()=>{
  const d = cross(), g = d.data.occurrences[0]
  const x = run(d)
  assert.deepEqual(x.anchor.expanded,g.anchors)
  assert.equal(x.anchor.raw[0].p,1)
  assert.equal(x.anchor.raw[0].start,2)
  d.request.raw = g.anchors
  assert.deepEqual(run(d).anchor.raw,g.anchors)
  d.request.raw = [span(d.snapshot.paragraphs[1],"読む",1)]
  assert.equal(run(d).status,"unavailable")
})

test("拒绝空数组、乱序、重叠、越界、错引文及越出作用域的锚点",()=>{
  const d = cross()
  const [a,b] = d.data.occurrences[0].anchors
  for (const spans of [[],[b,a],[a,a],[{...a,p:2}],[{...b,quote:"誤"}],
    [{...a,start:-1}],[{...a,end:a.start}],[{...a,end:3.5}],[{...b,end:200}]]) {
    for (const key of ["raw","scope","anchors"]) {
      const bad = cross()
      if (key==="raw") bad.request.raw = spans
      else bad.data.occurrences[0][key] = spans
      assert.equal(run(bad).status,"invalid")
    }
  }
  d.data.occurrences[0].scope.pop()
  assert.equal(run(d).status,"invalid")
})

test("拒绝拆分代理对、错误文章或标注版本，保留合法代理对",()=>{
  const d = dev("D24")
  assert.equal(run(d).anchor.expanded[0].quote,"𠮷田")
  for (const [start,end] of [[0,1],[1,3]]) {
    const bad = dev("D24")
    bad.request.raw = [{p:0,start,end,quote:bad.snapshot.paragraphs[0].slice(start,end)}]
    assert.equal(run(bad).status,"invalid")
  }
  for (const field of ["articleId","articleVersion"]) {
    for (const side of ["request","data"]) {
      const bad = dev("D24")
      bad[side][field] = "stale"
      assert.equal(run(bad).status,"stale")
    }
  }
})

test("未经核验保留旧键和候选，不生成用法身份",()=>{
  const d = dev("D01"), item = d.data.occurrences[0]
  const target = {entryId:"dev-aru",usageId:"dev-exists",usageVersion:1}
  const base = {namespace:"example",legacyKey:"old-aru",mappingVersion:1}
  item.target = target
  assert.equal(run(d).primary.target,undefined)
  item.legacyAlias = {...base,state:"pending",candidates:[target]}
  assert.equal(run(d).primary.target,undefined)
  assert.deepEqual(run(d).primary.legacyAlias,item.legacyAlias)
  item.legacyAlias = {...base,state:"verified",target}
  assert.deepEqual(run(d).primary.target,target)
  for (const bad of [{...target,usageVersion:0},{...target,usageVersion:undefined},
    {...target,entryId:""},{...target,usageId:""}]) {
    item.legacyAlias = {...base,state:"verified",target:bad}
    assert.equal(run(d).status,"invalid")
  }
  item.legacyAlias = {...base,state:"pending",candidates:[target,target]}
  assert.equal(run(d).status,"invalid")
})

test("缺权利依据时不能声明用途，错误阈值不能悄悄生效",()=>{
  const d = dev("D01")
  d.snapshot.rights.uses = ["public"]
  assert.equal(run(d).status,"invalid")
  for (const threshold of [0,1.01,NaN]) {
    const bad = dev("D01")
    bad.request.threshold = threshold
    assert.equal(run(bad).status,"invalid")
  }
})

test("N2 固定基线与阈值取舍，包括 69B S1 短标志仍未命中的反例",()=>{
  const {hash,counts,reverseChanges,shortMark,failures} = replay()
  assert.equal(hash,"abd66eb6650aaf6973c15764ce57adec7de725dd9ee5e4c5ae028ea96e9ac2d6")
  const matrix = Object.fromEntries(Object.entries(counts).map(([k,v])=>
    [k,[v.total,v.old,v.original80,v.grammar80,v.grammar60]]))
  assert.deepEqual(matrix,{
    sentence:[98,0,98,98,98], word:[1746,1724,1746,1739,1727],
    wordLeft:[1107,1085,1107,1101,1097], phrase:[5,5,5,5,5],
    grammar:[104,98,98,104,104], left:[104,0,98,104,104],
    right:[104,0,98,104,104], both:[104,0,65,67,100]
  })
  assert.equal(reverseChanges,28)
  assert.equal(failures.filter(f=>f.name==="both"&&f.grammar80==="unavailable").length,33)
  assert.deepEqual(shortMark,{label:"そうだ",kind:"word",legacyKey:"n2:6e37cc7e6ad787bb",
    grammarReason:"overlap-only"})
  // A separate original fixture shows how explicit anchors fix this class of failure.
  assert.equal(run(dev("D11")).primary.kind,"grammar")
})
