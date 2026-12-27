import {parseLesson,task} from '../shared/context-reading.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
const input={targets:[{title:'お得',form:'お得な'}],topic:'购物'}
const data=()=>({text:'最近とてもお得な買い物をした。'.repeat(10),title:'買い物',zh:'买东西',items:[{stem:'意味は？',quote:'お得な',options:['实惠','贵','有趣','漂亮'],reason:'这里说的是购物很实惠，所以选项1正确。'}]})
test('shuffle preserves correct text and removes stale option references',()=>{
 const [q]=parseLesson(data(),input,()=>0).items
 assert.equal(q.options[q.answer],'实惠');assert.doesNotMatch(q.reason,/选项1/)
})
test('invalid source, duplicate option, missing targets rejected',()=>{
 assert.throws(()=>task({...input,targets:[]}))
 for(const patch of [{quote:'未出现'},{quote:'最近'},{options:['a','b','b','c']}]){
  const x=data();Object.assign(x.items[0],patch);assert.throws(()=>parseLesson(x,input))
 }
})
test('translation feedback requires a verdict for every target',()=>{
 assert.throws(()=>parseLesson({feedback:'建议',items:[]},{...input,answer:'中文'}))
})
test('independent reviewer must agree on unique answer and target',async()=>{
 const {verifyReading}=await import('../shared/context-reading.mjs')
 const lesson={items:[{answer:2}]}
 const valid={index:3,unique:true,relevant:true}
 assert.equal(verifyReading(lesson,{answers:[valid]}).verified,true)
 for(const patch of [{index:1},{unique:false},{relevant:false}])assert.throws(()=>verifyReading(lesson,{answers:[{...valid,...patch}]}))
})
