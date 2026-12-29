import test from 'node:test'
import assert from 'node:assert/strict'
import {retention} from '../src/n2/retention.mjs'
import {readFileSync} from 'node:fs'
const day=86400000,now=day*100
const hit=(d,grade=3)=>({at:now-d*day,due:now+day,grade,correct:grade>1})
test('掌握度需要跨天，按窗口分组，到期重验',()=>{
 assert.equal(retention([],now,7).label,'未练习')
 assert.equal(retention([hit(0),hit(0),hit(0)],now,7).label,'积累中')
 const a=[hit(7),hit(3),hit(0)]
 const result=retention(a,now,7)
 assert.equal(result.label,'稳定')
 assert.equal(result.previous,'1/1')
 assert.equal(result.recent,'2/2')
 assert.equal(retention(a,now+day,7).label,'待验证')
 assert.equal(retention([...a,hit(0,2)],now,7).label,'需巩固')
})
test('阅读题号、答案、关联图与原文完整',()=>{
 const d=JSON.parse(readFileSync(new URL('../src/n2/sample.json',import.meta.url)))
 assert.deepEqual(d.questions.map(q=>q.n),Array.from({length:21},(_,i)=>i+55))
 for(const q of d.questions){
  assert.ok(q.options[q.answer-1])
  for(const k of q.group===69?['69A','69B']:[q.group])assert.ok(d.materials[k].length)
 }
 for(const [a,b] of d.edges)assert.ok(d.nodes[a]&&d.nodes[b])
 for(const s of Object.values(d.materials).flat())assert.equal(s.words.map(w=>w.text).join(''),s.text)
})
