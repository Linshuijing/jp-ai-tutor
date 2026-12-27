import assert from "node:assert/strict";
import test from "node:test";
import { material, nextMode, match, noteCards, assessment, rank, timeline, convertQuiz } from "../src/jlpt/study.mjs";
import { latest, recordAttempt } from "../src/jlpt/review.mjs";

const now = new Date(2026,0,2,12).getTime();
const item = material[0];

test("每个语块序列完整还原原句，变式有正确答案", () => {
  const grammar = material.filter(q=>q.kind==="语法");
  assert.equal(grammar.length,16);
  for (const q of grammar) {
    assert.ok(q.translation && q.chunks.length>2);
    assert.equal(q.chunks.join(""),q.quote);
    assert.ok(match(q,"order",q.chunks.join("")));
    assert.ok(!match(q,"order",[...q.chunks].reverse().join("")));
  }
  for (const q of material) {
    assert.ok(q.modes.includes(nextMode(q)));
    for (const mode of q.modes) assert.ok(q.modes.includes(nextMode(q,mode)));
    if (q.modes.includes("cloze")) assert.ok(q.quote.includes(q.term));
  }
});

test("假名书写与中译日默写分别核对，支持半角和片假名", () => {
  assert.ok(match(item,"recall","座席"));
  assert.ok(match(item,"recall"," ざせき "));
  assert.ok(match(item,"kana","ｻﾞｾｷ"));
  assert.ok(!match(item,"kana","座席"));
  assert.ok(!match(item,"recall","ざせ"));
  assert.throws(()=>match(item,"flash","座席"));
  assert.equal(nextMode(item,"recall"),"cloze");
});

test("到期排序、主动作答低分与连续三次巩固相互独立", () => {
  const [a,b,c,d,e] = material;
  const p = {
    [a.id]: {attempts:[{at:now-1,correct:false,grade:1,due:now+1}]},
    [b.id]: {attempts:[{at:now-1,correct:true,grade:3,due:now}]},
    [c.id]: {marked:true},
    [d.id]: {attempts:[{at:now-1,correct:true,grade:2,due:now+1}]}
  };
  assert.deepEqual(rank([e,c,d,a,b],p,now).map(row=>row.item.id),[b.id,a.id,d.id,c.id,e.id]);
  const rows = grades=>grades.map(grade=>({grade,correct:grade!==1,due:now+1}));
  assert.ok(assessment({attempts:rows([1,1,4])},now).weak);
  assert.ok(!assessment({attempts:rows([1,3,4])},now).weak);
  assert.ok(assessment({attempts:rows([1,3,3,4])},now).stable);
  assert.ok(!assessment({attempts:rows([3,4])},now).stable);
});

test("切换题型仍复用同一个 FSRS 状态，保留历史与自评",()=>{
  const a = recordAttempt({},item.id,"没写出",1,now,"recall");
  const b = recordAttempt(JSON.parse(JSON.stringify(a)),item.id,"ざせき",3,now+60000,"cloze");
  assert.equal(b[item.id].card.reps,2);
  assert.deepEqual(b[item.id].attempts.map(a=>a.mode),["recall","cloze"]);
  assert.equal(latest(b[item.id]).correct,true);
  assert.equal(latest(a[item.id]).correct,false);
});

test("日历以本地日期跨年，未练习当天仍显示截至昨天的连续天数",()=>{
  const date = offset=>new Date(2026,0,2-offset,0,0,1).getTime();
  const attempts = [1,1,2,3,5].map(i=>({at:date(i),correct:true}));
  const stats = timeline({a:{attempts}},now);
  assert.equal(stats.streak,3);
  assert.equal(stats.today.total,0);
  assert.equal(stats.calendar.at(-3).key,"2025-12-31");
  assert.equal(stats.calendar.at(-2).total,2);
  assert.equal(stats.events[0].mode,"choice");
  assert.equal(timeline({a:{attempts:[...attempts,{at:date(0),correct:false}]}},now).streak,4);
});

test("文字笔记转翻卡，跳过空白笔记",()=>{
  const cards = noteCards([{id:"a",title:"家",body:"いえ"},{id:"b",title:"空",body:"  "}]);
  assert.equal(cards.length,1);
  assert.equal(cards[0].answer,"いえ");
  assert.deepEqual(cards[0].modes,["flash"]);
});

test("专项错题去掉选项，笔记题保留翻译方向，首次巩固通过后解除专项错题优先级",()=>{
  const q = {id:"a",type:"blank",jp:"友達＿＿＿相談した。",options:["に","から"],ans:0,cn:"找朋友商量了。"};
  const b = {id:"b",kind:"zh-ja",source:"你好",options:["こんにちは"],ans:0};
  assert.deepEqual(convertQuiz([q],[],{},{}),[]);
  const [card,note]=convertQuiz([q],[b],{a:{w:1,u:now-1}},{});
  assert.equal(card.gap,"友達（　　　）相談した。");
  assert.equal(card.quote,"友達に相談した。");
  assert.ok(note.reverse);
  assert.equal(note.translation,"こんにちは");
  assert.ok(rank([card],{},now)[0].state.weak);
  const p=recordAttempt({},card.id,"に",3,now,"cloze");
  assert.ok(!rank([card],p,now)[0].state.weak);
});
test('N2 cards share an FSRS identity across learning center and reader',()=>{
 const n={id:'a',title:'読む',body:'读',key:'n2:0123456789abcdef'}
 assert.equal(noteCards([n])[0].id,n.key)
 assert.equal(noteCards([{...n,key:'読む'}])[0].id,'personal/a')
})
