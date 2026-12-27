import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {compileReader,inspectRange} from "../shared/reader.mjs";
const read = f=>readFileSync(new URL("../data/"+f,import.meta.url),"utf8");
const id="203-2014-reading-04";
const {paragraphs}=JSON.parse(read("articles.json")).find(x=>x.id===id);
const source=read("reader/"+id+".txt"), terms=read("reader/terms.txt");
const m=compileReader(paragraphs,source,terms);
const pick=text=>inspectRange(m,m.full.indexOf(text),m.full.indexOf(text)+text.length);
test("精读样篇逐字还原正文，保留段落与 UTF-16 坐标",()=>{
  assert.equal(m.sentences.length,19);
  assert.deepEqual(paragraphs.map((_,p)=>m.sentences.filter(s=>s.p===p).map(s=>s.words.map(w=>w.text).join("")).join("")),paragraphs);
  for(const s of m.sentences) for(const x of [s,...s.words,...s.chunks,...s.phrases]) assert.equal(m.full.slice(x.start,x.end),x.text);
  assert.throws(()=>compileReader(paragraphs,source.replace("現代的な","生活"),terms));
  assert.throws(()=>compileReader(paragraphs,source,terms+"\n生活 せいかつ 重复"));
});
test("少划假名、汉字异写与被动词尾",()=>{
  assert.equal(pick("こばれる").word.text,"はこばれる");
  assert.equal(pick("はこばれる").word.entry.lemma,pick("運ばれる").word.entry.lemma);
  const start=m.full.indexOf("はこばれる")+3;
  assert.equal(inspectRange(m,start,start+2).related.text,"はこばれる");
});
test("固定表达和内部成分独立可查",()=>{
  for(const t of ["時間を持て余す","まけぬほど","運ばなくてはならない","というわけにはいかない","からこそ"]) assert.equal(pick(t).word.text,t);
  assert.equal(pick("わけ").related.text,"というわけにはいかない");
  assert.equal(pick("持て余す").related.text,"時間を持て余す");
  assert.equal(pick("現代的な生活は").word,null);
});
test("每个标注词、内部形式和搭配都能按原文位置反查，跨句不误报单词",()=>{
  for (const s of m.sentences) {
    for(const w of [...s.words.filter(w=>w.entry),...s.parts,...s.phrases]) {
      const hit=inspectRange(m,w.start,w.end);
      assert.equal(hit.word?.text,w.text);
      assert.equal(m.full.slice(w.start,w.end),w.text);
      assert.ok(w.entry.reading && w.entry.meaning && w.entry.pos && w.entry.lemma);
    }
  }
  assert.equal(inspectRange(m,0,m.full.length).word,null);
  assert.equal(inspectRange(m,-1,1),null);
  assert.equal(inspectRange(m,0,0),null);
  assert.equal(pick("こそ").related.text,"からこそ");
  assert.equal(pick("ぬ").word.entry.pos,"助动词");
});
test("标注必须覆盖全部段落，缺少词条或内部形式时拒绝加载",()=>{
  assert.throws(()=>compileReader(paragraphs,source.trim().split(/\r?\n\r?\n/).slice(0,-1).join("\n\n"),terms),/不完整/);
  assert.throws(()=>compileReader(paragraphs,source,terms.replace("たいへん たいへん","仮 かり")),/缺失词条/);
  assert.throws(()=>compileReader(paragraphs,source,terms.replace("まけぬ/ぬ","まけぬ/は")),/内部形式/);
});

import {compileLinks,linksAt,linkNote,readingHighlights} from "../shared/grammar-links.mjs";
const annotations=read("reader/"+id+".links.txt");
const groups=compileLinks(m,annotations);
test("全文关联锚点精确回指原文，每个角色都可反查、收藏",()=>{
  assert.equal(groups.length,19);
  assert.equal(groups.flat().length,31);
  for(const group of groups) {
    assert.ok(group.length);
    for(const link of group) {
      assert.equal(m.full.slice(link.start,link.end),link.text);
      const note=linkNote(link);
      assert.ok(note.includes(link.rule) && note.includes(link.pitfall));
      for(const part of link.parts) {
        assert.equal(m.full.slice(part.start,part.end),part.text);
        assert.ok(linksAt(group,part.start,part.end).includes(link));
        assert.ok(note.includes(part.role+" · "+part.text));
      }
    }
  }
});
test("递进关联定位到も；两组なんと各自收束，排除第12句推测",()=>{
  const [a,b]=groups[2];
  assert.deepEqual(groups[1][0].parts.map(p=>p.text),["はもちろんのこと","も"]);
  assert.ok(a.end<b.start);
  for(const l of [a,b]) {
    assert.deepEqual(l.parts.map(p=>p.text),["なんと","だろう"]);
    for(const p of l.parts) assert.deepEqual(linksAt(groups[2],p.start,p.end),[l]);
  }
  assert.equal(groups[11][0].parts.at(-1).role,"推测语气");
});
test("比较与推测分开；嵌套条件优先且保留整句的否定范围",()=>{
  const comparison=groups[7][0];
  assert.equal(comparison.kind,"比较");
  assert.ok(!comparison.parts.some(p=>p.text.includes("らしい")));
  const [outer,inner]=groups[16];
  assert.equal(outer.start,m.sentences[16].start);
  assert.equal(outer.parts[0].text,m.sentences[16].text.split("——")[0]);
  assert.equal(outer.parts[1].text,"というわけにはいかない");
  for(const p of inner.parts) assert.deepEqual(linksAt(groups[16],p.start,p.end),[inner,outer]);
  assert.equal(linksAt(groups[16],outer.start,outer.end)[0],outer);
});
test("拒绝歧义坐标、错位标记、重复关联与漏标角色",()=>{
  assert.throws(()=>compileLinks(m,annotations.replace("「刺激 = 反応」の生活","「刺激 = 無反応」の生活").replace("[なんと]「刺激 = 無反応」の生活[だろう]","[なん][と]")),/定位不唯一/);
  assert.throws(()=>compileLinks(m,annotations.replace("[忙しく]","[忙しい]")),/原文不符/);
  assert.throws(()=>compileLinks(m,annotations.replace("提出话题|","")),/标记/);
  assert.throws(()=>compileLinks(m,annotations.trim()+"\n\n"+annotations),/重复/);
});

test("语法模式只标精选形式，不把主谓、比较项和否定范围变成点击区",()=>{
  const shown=readingHighlights(groups);
  assert.equal(shown.flat().length,10);
  assert.equal(new Set(shown.flat().map(x=>x.pattern)).size,8);
  assert.deepEqual(shown[0],[]);
  assert.deepEqual(shown[2].map(x=>x.parts.map(p=>p.text)),[["なんと","だろう"],["なんと","だろう"]]);
  assert.deepEqual(shown[7][0].parts.map(p=>p.text),["よりも"]);
  assert.deepEqual(shown[16][0].parts.map(p=>p.text),["というわけにはいかない"]);
  const weather=m.full.indexOf("天気が回復したら");
  assert.deepEqual(linksAt(shown[16],weather,weather+2),[]);
  assert.ok(linkNote(shown[16][0]).includes("天気が回復したら"));
  assert.throws(()=>compileLinks(m,annotations.replace("多么……啊|1,2","多么……啊|1,9")),/重点语法/);
});
