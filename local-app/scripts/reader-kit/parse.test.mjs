import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {demo,trials} from "./lessons.mjs";
import {parseAnswer,splitArticle,inspectRange,linksAt} from "./parse.mjs";
import {makePrompt} from "./prompt.mjs";
const example=readFileSync(new URL("../../../docs/reader-kit/示范答案.txt",import.meta.url),"utf8").trim();
const parse=(s)=>parseAnswer(demo.text,s);
const model=parse(example);
test("示范原文、标点、段间双换行与读音",()=>{
  assert.equal(model.wordCount,30);
  assert.equal(model.full,demo.text.replace("\n","\n\n"));
  for(const s of model.sentences){
    assert.equal(s.words.map(w=>w.text).join(""),s.text);
    for(const w of s.words) assert.equal(model.full.slice(w.start,w.end),w.text);
  }
  const start=model.full.indexOf("かけません");
  assert.equal(inspectRange(model,start,start+4).word.text,"出かけませんでした");
  const at=model.full.indexOf("風邪");
  assert.equal(inspectRange(model,at,at+6).word.entry.lemma,"風邪を引く");
  assert.equal(inspectRange(model,at,at+2).related.text,"風邪を引いた");
});
test("连续活用内部的ば联动两个も，句子可无语法",()=>{
  const [links,next]=model.groups;
  assert.deepEqual(links[0].parts.map(x=>x.text),["も","ば","も"]);
  for(const p of links[0].parts) assert.equal(linksAt(links,p.start,p.end)[0],links[0]);
  assert.equal(next.length,0);
});
test("定位错字、漏词、重复、编号错位、缺读音与误标",()=>{
  for(const [bad,pattern] of [
    [example.replace("家|いえ","家屋|いえ"),/S1.*原文|S1.*应从/],
    [example.replace("友達|ともだち|友達|名词|朋友",""),/S1.*友達/],
    [example.replace("S2|","S3|"),/需要 S2/],
    [example.replace("友達|ともだち","友達|友達"),/读音/],
    [example.replace("[も]あれ","[は]あれ"),/未在本句/],
    [example.replace(/読む日\[も\].*?も\]ある/,"[も]"),/出现多次/],
    [example.replace("引いた|ひいた|引く|动词|患上","引いた|ひいた|引く|动词|患上\n引いた|ひいた|引く|动词|患上"),/S3/],
  ])assert.throws(()=>parse(bad),pattern);
});
test("跨批保留句号编号，四篇原文逐字回拼",()=>{
  for(const t of trials){
    const {sentences,paragraphs}=splitArticle(t.text);
    assert.equal(sentences.map(s=>s.text).join(""),paragraphs.join(""));
    const prompt=makePrompt("规则",example,t,3,4);
    assert.match(prompt,/只输出 S3 至 S4/);
    assert.ok(prompt.includes("S1（只读上下文）") && prompt.includes("S3　"+sentences[2].text));
  }
  assert.throws(()=>parse(example+"\n总结"),/列|标注/);
});
test("单处语法可落在完整活用内部，保留分词与待核提示",()=>{
  const raw="教えてくれた。";
  const answer="S1|他教了我。|待核：主语由上文判断。\n教えてくれた|おしえてくれた|教える|动词|教了我|て形接くれた。\nG|～てくれる|为我做|教え[てくれた]|受益者是我。|注意动作方向。";
  const out=parseAnswer(raw,answer);
  const mark=out.groups[0][0].parts[0];
  assert.equal(raw.slice(mark.start,mark.end),"てくれた");
  assert.equal(inspectRange(out,mark.start,mark.end).word.text,"教えてくれた");
  assert.equal(out.warnings.length,1);
  assert.throws(()=>parseAnswer(raw,answer+"\n"+answer.split("\n")[2]),/重复框选/);
  assert.throws(()=>parse(example.replace("P|風邪を引いた","P|風邪を引い")),/完整单词/);
});
test("四份可直接发送的任务和工作台按相同规则生成",()=>{
  const get=name=>readFileSync(new URL("../../../docs/reader-kit/"+name,import.meta.url),"utf8").replace(/\r\n/g,"\n").trim();
  assert.equal(trials.length,4);
  assert.equal(get("示范原文.txt"),demo.text);
  for(const [i,t] of trials.entries()) {
    assert.equal(get("试标任务/0"+(i+1)+"-"+t.title+".txt"),makePrompt(get("给AI的标注标准.txt"),example.replace(/\r\n/g,"\n"),t));
  }
});
