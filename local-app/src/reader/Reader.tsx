import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Article, Selection } from "../types";
import { compileReader, inspectRange, type Sentence, type Span } from "../../shared/reader.mjs";
import { compileLinks, linksAt, linkNote, readingHighlights, type GrammarLink } from "../../shared/grammar-links.mjs";
import annotations from "../../data/reader/203-2014-reading-04.links.txt?raw";
import { GrammarPanel, MarkedText } from "./Grammar";
import source from "../../data/reader/203-2014-reading-04.txt?raw";
import terms from "../../data/reader/terms.txt?raw";
import CollectButton from "../components/CollectButton";
import { useCollectEnv } from "../components/collectContext";
import "./reader.css";

const paths = {
  book:"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  back:"m15 6-6 6 6 6", next:"m9 6 6 6-6 6", close:"m6 6 12 12M18 6 6 18",
  list:"M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5",
  chat:"M8 18H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6l-5 4zM8 11h.1m3.9 0h.1m3.9 0h.1",
  tree:"M4 4v14h4M4 9h4m4-3h8v6h-8zm0 9h8v6h-8z",
  pen:"m4 16 12-12 4 4L8 20H4zm9-9 4 4M13 20h8",
  home:"m3 11 9-8 9 8v10h-7v-7h-4v7H3z"
};
function Icon({name}:{name:keyof typeof paths}) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}
interface Props {
  article:Article;
  navigate:(target:"203"|"notes"|"map"|"quiz")=>void;
  classic:(quiz:boolean)=>void;
  ask:(s:Selection)=>void;
}
const num=(n:number)=>String(n).padStart(2,"0");
const grammarMode=1;
function rangeOffset(root:HTMLElement,node:Node,offset:number) {
  const range=document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node,offset);
  return range.toString().length;
}
import {ReadSeal} from '../fuji/Journey'
import {account as trailUser} from '../account/store'
export default function Reader({article,navigate,classic,ask}:Props) {
  const model=useMemo(()=>compileReader(article.paragraphs,source,terms),[article]);
  const {sentences}=model;
  const groups=useMemo(()=>readingHighlights(compileLinks(model,annotations)),[model]);
  const [initial]=useState(()=>sentences[Number(new URLSearchParams(location.search).get("grammar"))-1]);
  const lines=useMemo(()=> (article.underlines??[]).map(l=>{
    const base=article.paragraphs.slice(0,l.p).reduce((n,p)=>n+p.length+2,0);
    return {start:base+l.start,end:base+l.end,text:""};
  }),[article]);
  const [focus,setFocus]=useState<Span>(initial??sentences[0]);
  const [mode,setMode]=useState(initial?grammarMode:0);
  const [linkId,setLinkId]=useState("");
  const [size,setSize]=useState(19);
  const [sheet,setSheet]=useState(false);
  const [tab,setTab]=useState(initial && groups[initial.index].length?2:0);
  const [original,setOriginal]=useState<Span|null>(null);
  const body=useRef<HTMLDivElement>(null);
  const panel=useRef<HTMLElement>(null);
  const rail=useRef<HTMLDivElement>(null);
  const env=useCollectEnv();
  const result=inspectRange(model,focus.start,focus.end)!;
  const s=result.sentence;
  const links=groups[s.index];
  const matching=linksAt(links,focus.start,focus.end);
  const active=tab===2 ? links.find(l=>l.id===linkId)??matching[0]??links[0] : undefined;
  const word=tab===1 ? result.word : null;
  const entry=word?.entry;
  const current=active??word??s;
  const selection={start:current.start,end:current.end,text:current.text};
  const note=active ? linkNote(active) : entry ? [entry.reading,entry.lemma,entry.meaning,entry.note,s.text].filter(Boolean).join("\n") : s.zh+"\n"+s.structure;
  const group=s.phrases.find(p=>word && p.start<=word.start && p.end>=word.end && p.text!==word.text);
  const related=result.related || group;
  const selectedSentences=sentences.filter(t=>t.start<focus.end && t.end>focus.start);
  useEffect(()=>{
    const url=new URL(location.href);
    if(mode===grammarMode) url.searchParams.set("grammar",String(s.index+1));
    else url.searchParams.delete("grammar");
    if (url.href!==location.href) history.replaceState(history.state,"",url);
  },[mode,s.index]);
  useEffect(()=>{
    const fit=()=>panel.current?.style.setProperty("--zd-lift",Math.min(84,Math.max(0,window.scrollY))+"px");
    fit();
    window.addEventListener("scroll",fit,{passive:true});
    return ()=>window.removeEventListener("scroll",fit);
  },[]);
  useEffect(()=>{
    if(initial) body.current?.querySelector('[data-sentence="'+initial.index+'"]')?.scrollIntoView({block:"center"});
  },[initial]);
  function showLink(link:GrammarLink,span:Span=link) {
    setMode(grammarMode);
    setFocus(span);
    setOriginal(span);
    setLinkId(link.id);
    setTab(2);
    setSheet(true);
    rail.current?.scrollTo(0,0);
  }
  function choose(span:Span,asWord=true,allowGrammar=false) {
    const hit=inspectRange(model,span.start,span.end);
    if (!hit) return;
    if (allowGrammar && mode===grammarMode) {
      const options=groups[hit.sentence.index];
      const link=asWord ? linksAt(options,span.start,span.end)[0] : options[0];
      if (link) return showLink(link,span);
    }
    setOriginal(span);
    setFocus(span);
    setTab(asWord && hit.word ? 1 : 0);
    setSheet(true);
    if(rail.current) rail.current.scrollTop=0;
  }
  function jump(target:Sentence) {
    choose(target,false,true);
    const el=body.current?.querySelector('[data-sentence="'+target.index+'"]');
    el?.scrollIntoView({block:matchMedia("(max-width: 850px)").matches?"start":"center",behavior:"smooth"});
  }
  useEffect(()=>{
    function onKey(e:KeyboardEvent){if(e.key==="Escape") setSheet(false)}
    function onSelect(){
      const root=body.current, sel=window.getSelection();
      if(!root || !sel?.rangeCount || sel.isCollapsed) return;
      const range=sel.getRangeAt(0);
      if(!root.contains(range.startContainer)||!root.contains(range.endContainer)) return;
      const start=rangeOffset(root,range.startContainer,range.startOffset);
      const end=rangeOffset(root,range.endContainer,range.endOffset);
      if(end>start) choose({start,end,text:model.full.slice(start,end)},true,true);
    }
    let timer:number;
    const delayed=()=>{clearTimeout(timer);timer=window.setTimeout(onSelect,160)};
    document.addEventListener("selectionchange",delayed);
    document.addEventListener("keydown",onKey);
    return ()=>{clearTimeout(timer);document.removeEventListener("selectionchange",delayed);document.removeEventListener("keydown",onKey)};
  },[model,mode]);
  const siblings=sentences.flatMap(t=>t.words.filter(w=>entry && w.entry?.lemma===entry.lemma && w.start!==word?.start).map(w=>({t,w})));
  return <div className="zd">
    <nav><div className="zd-inner">
      <button className="zd-logo" onClick={()=>navigate("203")}><b><Icon name="book"/></b>知読</button>
      <div className="zd-links">
        <button aria-current="page" onClick={()=>window.scrollTo({top:0,behavior:"smooth"})}>真题精读</button>
        <button onClick={()=>navigate("map")}>考点地图</button>
        <button onClick={()=>navigate("quiz")}>专项刷题</button>
        <button onClick={()=>navigate("notes")}>笔记本</button>
      </div>
      <button className="zd-home" onClick={()=>navigate("203")}><Icon name="home"/>考研首页</button>
    </div></nav>
    <main className="zd-inner">
      <section className="zd-paper">
        <div className="zd-hero">
          <button onClick={()=>classic(false)}><Icon name="list"/>切换篇目</button>
          <h1 lang="ja">現代の退屈</h1>
          <div>2014 年考研日语 203 <i/> 阅读理解 · 第四篇</div>
        </div>
        <div className="zd-tools">
          <div>{["原文","语法","双语"].map((label,i)=><button key={i} aria-pressed={mode===i} onClick={()=>{
            if(i===grammarMode && links.length) return showLink(active??matching[0]??links[0],focus);
            setMode(i);
            if(tab===2) { setTab(0); rail.current?.scrollTo(0,0); }
          }}>{label}</button>)}</div>
          <button title="减小字号" aria-label="减小字号" disabled={size<=16} onClick={()=>setSize(size-1)}>A−</button>
          <button title="增大字号" aria-label="增大字号" disabled={size>=25} onClick={()=>setSize(size+1)}>A+</button>
          <button className="zd-exam" onClick={()=>classic(true)}><Icon name="pen"/>原题 {article.readingQuestions?.length}</button>
        </div>
        <div className="zd-hint">{mode===grammarMode
          ? "点绿色虚线看语法，点其他词查词义。"
          : "点击或划选词语查义，点击句末「。」看整句解析"}</div>
        <div ref={body} className={"zd-body zd-mode"+mode} lang="ja" style={{fontSize:size}} data-testid="article-body">
          {article.paragraphs.map((_,p)=><Fragment key={p}>{p>0?"\n\n":""}<div className="zd-paragraph" data-number={num(p+1)}>
            {sentences.filter(t=>t.p===p).map(t=><span key={t.index} className={"zd-sentence"+(s===t?" current":"")} data-sentence={t.index} data-zh={t.zh} tabIndex={0} role="button" onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose(t,false,true)}}}
              onClick={e=>{
                if(!window.getSelection()?.isCollapsed)return;
                const target=e.target as HTMLElement;
                const w=t.words.find(x=>String(x.start)===target.closest("[data-word]")?.getAttribute("data-word"));
                const id=target.closest("[data-link]")?.getAttribute("data-link");
                const link=groups[t.index].find(l=>l.id===id);
                if(link) return showLink(link,w?.entry?w:link);
                choose(w?.entry?w:t,!!w?.entry);
              }}>{t.words.map(w=><span data-word={w.start} key={w.start} className={word && word.start<w.end && word.end>w.start?"picked":""}>
                <MarkedText span={w} lines={lines} links={mode===grammarMode?groups[t.index]:[]} active={active}/>
              </span>)}</span>)}
          </div></Fragment>)}
        </div>
        <ReadSeal id={article.id} owner={trailUser?.id??"guest"}/><footer><button onClick={()=>classic(true)}>练习本篇阅读题 <Icon name="next"/></button></footer>
      </section>
      <aside ref={panel} className={sheet?"shown":""}>
        <div className="zd-top">
          <strong><Icon name="book"/>精读解析</strong>
          <button aria-label="上一句" disabled={!s.index} onClick={()=>jump(sentences[s.index-1])}><Icon name="back"/></button>
          <select aria-label="定位句子" value={s.index} onChange={e=>jump(sentences[+e.target.value])}>{sentences.map(t=><option key={t.index} value={t.index}>{num(t.index+1)} / {sentences.length}　{t.text.slice(0,15)}</option>)}</select>
          <button aria-label="下一句" disabled={s.index===sentences.length-1} onClick={()=>jump(sentences[s.index+1])}><Icon name="next"/></button>
          <button className="zd-close" aria-label="关闭解析" onClick={()=>setSheet(false)}><Icon name="close"/></button>
        </div>
        <div className="zd-tabs">
          <button aria-pressed={!tab} onClick={()=>{setTab(0);rail.current?.scrollTo(0,0)}}>句子解析</button>
          <button aria-pressed={tab===1} onClick={()=>{if(!result.word)choose(s.words.find(w=>w.entry)!); else {setTab(1);rail.current?.scrollTo(0,0)}}}>词语详解</button>
          {links.length>0 && <button aria-pressed={tab===2} onClick={()=>showLink(active??matching[0]??links[0],focus)}>重点语法</button>}
        </div>
        <div className="zd-scroll" ref={rail}>
          {active ? <GrammarPanel links={links} active={active} onPick={l=>showLink(l,focus)}/> : entry && word ? <>
            {original && word.text!==original.text && <small>选中「{original.text}」 · 已补全表达</small>}
            <h2 lang="ja">{word.text}</h2>
            <div className="zd-reading">{entry.reading} <em>{entry.pos}</em></div>
            <p className="zd-def">{entry.meaning}</p>
            {matching.map(l=><button className="zd-related" key={l.id} onClick={()=>showLink(l,word)}>关联 · {l.pattern}<Icon name="next"/></button>)}
            <h3>基本形式</h3><p lang="ja">{entry.lemma}</p>
            {entry.note && <><h3>用法与变化</h3><p>{entry.note}</p></>}
            {s.parts.some(x=>x.start>=word.start && x.end<=word.end) &&
              <div className="zd-tags">{s.parts.filter(x=>x.start>=word.start && x.end<=word.end).map(x=>
                <button key={x.text} onClick={()=>choose(x)}>{x.text} · {x.entry?.pos}</button>)}</div>}
            {related && <><h3>完整表达</h3><button className="zd-related" onClick={()=>choose(related)}>{related.text} · {related.entry?.meaning} <Icon name="next"/></button></>}
            {siblings.length>0 && <details><summary>本文其他用例（{siblings.length}）</summary>{siblings.map(({t,w})=><button className="zd-related" key={w.start} onClick={()=>{jump(t);choose(w)}}>第 {t.index+1} 句 · {w.text} <Icon name="next"/></button>)}</details>}
          </> : <>
            {selectedSentences.length>1 && <><small>选中 {selectedSentences.length} 句，点击编号查看单句</small>
              <div className="zd-tags">{selectedSentences.map(t=><button key={t.index} onClick={()=>jump(t)}>第 {t.index+1} 句</button>)}</div></>}
            <p className="zd-original" lang="ja">{s.text}</p>
            <h3>参考译文</h3><p>{s.zh}</p>
            <h3><Icon name="tree"/>句子结构</h3><p>{s.structure}</p>
          </>}
          {!active && <details key={s.index}><summary>本句词语</summary>
            <div className="zd-tags">{[...s.phrases,...s.words].filter(w=>w.entry).map(w=><button key={w.start+"-"+w.end} aria-pressed={word?.start===w.start && word.end===w.end} onClick={()=>choose(w)}>{w.text}</button>)}</div>
          </details>}
        </div>
        <div className="zd-actions">
          <CollectButton key={active?.id??selection.start+"-"+selection.end} label={active?"收藏语法":"收藏"} defaultBook={entry && !["语法","助词","助动词"].includes(entry.pos)?"vocab":"grammar"} draft={{title:active?.pattern??selection.text,body:note,source:env.sourceOf(selection)}} onSaved={env.onSaved}/>
          <button onClick={()=>ask(selection)}><Icon name="chat"/>问 AI</button>
        </div>
      </aside>
      {!sheet && <button className="zd-open" onClick={()=>setSheet(true)}><Icon name="book"/>第 {s.index+1} 句 · 精读解析</button>}
    </main>
  </div>;
}
