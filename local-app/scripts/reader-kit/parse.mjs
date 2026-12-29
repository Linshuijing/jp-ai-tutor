import { inspectRange } from "../../shared/reader.mjs";
import { linksAt } from "../../shared/grammar-links.mjs";
export {inspectRange, linksAt};

const pos = new Set("名词 代词 动词 形容词 形容动词 副词 助词 助动词 连体词 接续词 感叹词 数词 量词 接头词 接尾词 专名 语法".split(" "));
const separators = /^[\s、。！？…「」『』【】（）“”‘’()\[\]〈〉《》——：；，．,.!?=・〜～:]+/u;
const kana = /^[ぁ-ゖァ-ヺー・ゝゞヽヾ]+$/u;
export function splitArticle(input) {
  const paragraphs=input.replace(/\r/g,"").split("\n").filter(p=>p.trim());
  if(!paragraphs.length) throw Error("请先填入日语原文。");
  const full=paragraphs.join("\n\n");
  const sentences=[];
  let start=0;
  paragraphs.forEach((pText,p)=>{
    if(p) start+=2;
    for(const text of pText.match(/[^。！？]*[。！？]+[」』）]*|[^。！？]+$/gu)??[]) {
      sentences.push({text,start,end:start+text.length,p,index:sentences.length});
      start+=text.length;
    }
  });
  return {full,paragraphs,sentences};
}
export function parseAnswer(input,answer) {
  const {full,paragraphs,sentences}=splitArticle(input);
  const groups=sentences.map(()=>[]), warnings=[];
  const rows=answer.replace(/^\uFEFF/,"").split(/\r?\n/).map((line,i)=>({
    line:i+1, fields:line.trim().split("|").map(v=>v.trim())
  })).filter(({fields:f})=>f.length>1 || (f[0] && !/^```(txt|text)?$/i.test(f[0])));
  let row=0;
  for(const s of sentences) {
    const id="S"+(s.index+1);
    const fail=(msg,at=rows[row]?.line)=>{throw Error(id+(at?"（回答第 "+at+" 行）":"")+" · "+msg)};
    const head=rows[row]?.fields;
    if(head?.[0]!==id || head.length!==3 || !head[1] || !head[2]) fail("需要 "+id+"|中文翻译|句解。请按编号贴齐所有批次。");
    s.zh=head[1];s.structure=head[2];s.words=[];s.parts=[];s.phrases=[];s.chunks=[];
    if(head.join("").includes("待核")) warnings.push(id+" 含待核说明，请先复核。");
    row++;
    let offset=s.start;
    function skipPunctuation() {
      const text=full.slice(offset,s.end).match(separators)?.[0];
      if (text) {s.words.push({text,start:offset,end:offset+text.length});offset+=text.length}
    }
    function locate(text) {
      const i=s.text.indexOf(text);
      if(i<0) fail("未在本句找到「"+text+"」，请逐字照抄原文。");
      if(i!==s.text.lastIndexOf(text)) fail("「"+text+"」出现多次，请扩大定位片段或省去不确定的搭配。");
      const start=s.start+i;
      return {text,start,end:start+text.length};
    }
    const links=groups[s.index];
    while(row<rows.length && !/^S\d+$/.test(rows[row].fields[0])){
      const f=rows[row].fields;
      if(f.some(x=>!x)) fail("字段不能为空，不需要的末列请连同竖线一起省略。");
      if(f[0]==="G") {
        if(f.length!==6) fail("G 需要 6 列，含开头的 G。");
        if(links.length>=2) fail("重点语法超过两处，请只留最值得学习的表达。");
        const [,pattern,gloss,excerpt,rule,pitfall]=f;
        const marks=[...excerpt.matchAll(/\[([^\[\]]+)\]/g)];
        if(!marks.length || /[\[\]]/.test(excerpt.replace(/\[[^\[\]]+\]/g,""))) fail("请用半角 [ ] 框出语法标志，不可嵌套。");
        const span=locate(excerpt.replace(/[\[\]]/g,""));
        const parts=marks.map((mark,i)=>{
          const start=span.start+mark.index-i*2, text=mark[1], end=start+text.length;
          if(!text.trim() || text.length>16 || /[。？！、]/.test(text)) fail("只框关键形式，长句作用范围写在句解里。");
          if(links.some(l=>l.parts.some(p=>p.start<end && p.end>start))) fail("不同语法重复框选同一位置。");
          return {text,start,end,role:"成分"+(i+1)};
        });
        links.push({...span,parts,index:s.index,id:id+"-"+links.length,kind:"重点",pattern,gloss,meaning:s.zh,rule,pitfall});
      } else if(f[0]==="P") {
        if(f.length!==5 || !kana.test(f[2])) fail("P 需要 5 列，读音请用假名。");
        const [,text,reading,lemma,meaning]=f, span=locate(text);
        const inside=s.words.filter(w=>w.start>=span.start && w.end<=span.end && w.entry);
        if(inside.length<2 || inside[0].start!==span.start || inside.at(-1).end!==span.end ||
          s.phrases.some(p=>p.text===text)) fail("P 必须覆盖至少两个完整单词且不能重复。");
        s.phrases.push({...span,entry:{text,reading,lemma,pos:"固定搭配",meaning,note:""}});
      } else {
        if(f.length<5 || f.length>6) fail("单词须有 5 或 6 列，使用半角 | 分隔。");
        const [text,reading,lemma,part,meaning,note=""]=f;
        skipPunctuation();
        if(!s.text.startsWith(text,offset-s.start) || separators.test(text) || /[。、！？\s]/.test(text))
          fail("应从「"+full.slice(offset,Math.min(s.end,offset+14))+"」继续，实际收到「"+text+"」。检查漏词、重复或改写。");
        if(!kana.test(reading)) fail("「"+text+"」的表层读音请填假名。");
        if(!pos.has(part)) fail("「"+part+"」不在约定的词性清单内。");
        if(["动词","形容词","形容动词"].includes(part) && lemma!==text && !note) warnings.push(id+"「"+text+"」请检查是否漏写活用。");
        if(/^(れる|られる|ません|ました|ている|ていた|た|させる)$/.test(text)) warnings.push(id+"「"+text+"」可能切得过细，请检查前一词。");
        s.words.push({text,start:offset,end:offset+text.length,entry:{text,reading,lemma,pos:part,meaning,note}});
        offset+=text.length;
      }
      row++;
    }
    skipPunctuation();
    if(offset!==s.end) fail("句末缺少「"+full.slice(offset,s.end)+"」的词条。",rows[row-1].line);
  }
  if(row!==rows.length) throw Error("回答第 "+rows[row].line+" 行起有多余内容。");
  const wordCount=sentences.flatMap(s=>s.words.filter(w=>w.entry)).length;
  return {format:"chidoku-trial-1",full,paragraphs,sentences,groups,wordCount,warnings};
}
