import {splitArticle,parseAnswer,inspectRange,linksAt} from "./parse.mjs";
import {makePrompt} from "./prompt.mjs";
const {demo,trials,rules,example}=KIT;
const $=id=>document.getElementById(id);
const el=(tag,text,cls="")=>{
  const node=document.createElement(tag);
  node.textContent=text;
  node.className=cls;
  return node;
};
const items=[...trials,{title:"自选文章",origin:"粘贴日文",text:""},demo];
const drafts=items.map(item=>item===demo?example:"");
items.forEach((t,i)=>$("lesson").add(new Option(t.title+"　·　"+t.origin,i)));
let index=0, model, mode="plain", active, current, lastError="";
const item=()=>items[index];
function step(n){
  for(let i=0;i<3;i++){
    $("page"+i).hidden=n!==i;
    $("step"+i).setAttribute("aria-pressed",String(n===i));
  }
  $("status").textContent="";
  window.scrollTo(0,0);
}
function reset(){
  model=null; $("step2").disabled=true; $("result").textContent="";$("repair").hidden=true;
}
function buildTask(){
  const value=+$("batch").value;
  $("task").value=item().text.trim()?makePrompt(rules,example,item(),value||1,value?value+1:Infinity):"";
}
function prepare(){
  reset();
  const t=item();
  $("original").textContent=t.text;
  $("custom").hidden=index!==trials.length;
  $("original").hidden=!$("custom").hidden;
  $("answerTitle").textContent=t.title;
  $("answer").value=drafts[index];
  $("batch").replaceChildren(new Option("整篇","0"));
  $("numbered").replaceChildren();
  $("copy").disabled=$("saveTask").disabled=!t.text.trim();
  if(!t.text.trim()) { $("count").textContent="请粘贴原文";buildTask();return; }
  const {sentences}=splitArticle(t.text);
  $("count").textContent=sentences.length+" 句 · "+t.text.replace(/\s/g,"").length+" 字符";
  for(let i=1;i<=sentences.length;i+=2) $("batch").add(new Option("S"+i+" – S"+Math.min(i+1,sentences.length),i));
  for(const s of sentences) $("numbered").append(el("p","S"+(s.index+1)+"　"+s.text));
  buildTask();
}
function save(text,suffix){
  const url=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));
  const link=el("a","");
  link.href=url;link.download=item().title+"-"+suffix;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function copy(text){
  try {await navigator.clipboard.writeText(text);$("status").textContent="已复制，可以粘贴给 AI。"}
  catch {
    const box=el("textarea",text);document.body.append(box);box.select();
    if(document.execCommand("copy")){box.remove();$("status").textContent="已复制。";}
    else {$("status").textContent="请按 Ctrl+C 复制已选内容。";box.onblur=()=>box.remove();}
  }
}
function explain(node,heading,value){
  if(value) node.append(el("h3",heading),el("p",value));
}
function inspect(start,end,forceSentence=false){
  const result=inspectRange(model,start,end);
  if(!result) return;
  const s=result.sentence, hit=forceSentence?null:result.word;
  const link=mode==="grammar" && !forceSentence ? linksAt(model.groups[s.index],start,end)[0] : null;
  const panel=$("explain");
  panel.replaceChildren(el("small","第 "+(s.index+1)+" 句 · "+(link?"重点语法":hit?"词语详解":"句子解析")));
  active=link;
  current=link?null:hit??s;
  if(link) {
    panel.append(el("h2",link.pattern),el("p",link.gloss),el("div",link.text,"callout"));
    explain(panel,"本句用法",link.rule);explain(panel,"易错点",link.pitfall);
  } else if(hit) {
    const e=hit.entry;
    panel.append(el("h2",hit.text),el("p",e.reading+"　·　"+e.pos),el("div",e.meaning,"callout"));
    explain(panel,"原形",e.lemma);explain(panel,"用法与变化",e.note);
    if(result.related){
      const rel=result.related;
      const b=el("button",rel.text+" · "+rel.entry.meaning);
      b.onclick=()=>inspect(rel.start,rel.end);panel.append(b);
    }
  } else {
    panel.append(el("div",s.text,"callout"));
    explain(panel,"参考译文",s.zh);explain(panel,"句子结构",s.structure);
  }
  if(hit||link){
    const b=el("button","看整句"); b.onclick=()=>inspect(s.start,s.end,true);panel.append(b);
  }
  panel.scrollTop=0;
  for(const n of $("article").querySelectorAll("[data-start]")){
    const a=+n.dataset.start,b=+n.dataset.end;
    n.classList.toggle("lit",!!active?.parts.some(p=>p.start<b && a<p.end));
    n.classList.toggle("picked",!!current && current.start<b && a<current.end);
  }
}
function render(){
  for(const name of ["plain","grammar","bilingual"]) $(name).setAttribute("aria-pressed",String(mode===name));
  const root=$("article");root.replaceChildren();
  for(const s of model.sentences){
    if(s.index && model.sentences[s.index-1].p!==s.p) root.append("\n\n");
    const row=el("span","","sentence");
    if(mode==="bilingual") row.dataset.zh=s.zh;
    const marks=mode==="grammar"?model.groups[s.index].flatMap(l=>l.parts):[];
    for(const w of s.words){
      const cuts=[w.start,...new Set(marks.flatMap(p=>[p.start,p.end]).filter(x=>w.start<x && x<w.end)),w.end].sort((a,b)=>a-b);
      for(let i=1;i<cuts.length;i++){
        const start=cuts[i-1],end=cuts[i];
        const marked=marks.some(p=>p.start<end && start<p.end);
        const n=el("span",model.full.slice(start,end),marked?"marked":w.entry?"word":"");
        n.dataset.start=start;n.dataset.end=end;
        n.onclick=()=>{
          if(!getSelection()?.isCollapsed)return;
          if(marked) inspect(start,end);
          else if(w.entry) inspect(w.start,w.end);
          else inspect(s.start,s.end,true);
        };
        row.append(n);
      }
    }
    root.append(row);
  }
  if(root.textContent!==model.full) throw Error("预览原文校验未通过。");
  const first=mode==="grammar"?model.groups.flat()[0]?.parts[0]:null;
  if(first) inspect(first.start,first.end);
  else if(mode==="plain") {
    $("explain").replaceChildren(el("h2","先读一遍原文"),el("p","遇到不熟悉的词，点一下或划选。想核对自己的翻译时，点句末标点看整句。"));
  } else inspect(0,model.sentences[0].end,true);
}
function check(){
  try{
    model=parseAnswer(item().text,$("answer").value);
    $("readTitle").textContent=item().title;
    $("stats").textContent="格式通过 · "+model.sentences.length+" 句 · "+model.wordCount+" 处词语 · "+model.groups.flat().length+" 处重点语法";
    $("warnings").textContent=[...model.warnings,"格式通过后仍需检查读音、译义和语法判断。"].join("　");
    $("grammar").disabled=!model.groups.flat().length;
    mode="plain";render();$("step2").disabled=false;step(2);
  }catch(e){
    reset();step(1);lastError=e.message;
    $("result").textContent=lastError;$("result").className="error";$("repair").hidden=false;
  }
}
$("article").onpointerup=()=>setTimeout(()=>{
  const sel=getSelection(),root=$("article");
  if(!model || !sel?.rangeCount || sel.isCollapsed) return;
  const r=sel.getRangeAt(0);
  if(!root.contains(r.startContainer)||!root.contains(r.endContainer)) return;
  const before=document.createRange();before.selectNodeContents(root);before.setEnd(r.startContainer,r.startOffset);
  const start=before.toString().length;inspect(start,start+r.toString().length);
},0);
$("lesson").onchange=()=>{index=+$("lesson").value;prepare()};
$("customText").oninput=()=>{item().text=$("customText").value;prepare()};
$("batch").onchange=buildTask;
$("copy").onclick=()=>copy($("task").value);
$("saveTask").onclick=()=>save($("task").value,"任务"+$("batch").value+".txt");
$("saveText").onclick=$("saveRaw").onclick=()=>save($("answer").value,"标注.txt");
$("saveJson").onclick=()=>save(JSON.stringify({title:item().title,...model},null,2),"试读.json");
$("answer").oninput=()=>{drafts[index]=$("answer").value;reset()};
$("check").onclick=check;
$("demo").onclick=()=>{index=items.length-1;$("lesson").value=String(index);drafts[index]=example;prepare();check()};
$("repair").onclick=()=>copy("请按原任务修正以下错误，只返回出错句的完整标注，保留 S 编号。\n"+lastError+"\n原文：\n"+$("numbered").innerText);
$("step0").onclick=()=>step(0);
$("edit").onclick=$("step1").onclick=$("next").onclick=()=>step(1);
$("step2").onclick=()=>step(2);
for(const name of ["plain","grammar","bilingual"]) $(name).onclick=()=>{mode=name;render()};
prepare();step(0);
