import {Ascent,ReadSeal} from './fuji/Journey'
import {account as trailUser} from './account/store'
import type {StudyPage} from './studyRoutes'
import Exam,{Practice,Insert} from './n2/Exam'
import {Network,Mastery} from './n2/Insights'
import {useMemo} from 'react'
import Context from './n2/Context';
import { useEffect, useState } from "react";
import { collect,listNotes,subscribeNotebook,type Note } from "./lib/notebook";
import { loadProgress,saveProgress } from "./jlpt/progress";
import { recordAttempt,latest } from "./jlpt/review.mjs";
import { inflect } from "./n2/forms";
import data from "./n2/sample.json" with { type: "json" };
import "./n2/study.css";

type Ref={k:string;i:number;start:number;end:number;meaning:string;note:string};
type Node={progressId?:string;id:string;title:string;kind:string;pos:string;reading:string;refs:Ref[];desc?:string;standard?:string;gloss?:string[];related?:string[];warning?:string;origin?:string;examples?:string[]};
type Sentence={text:string;zh:string;structure:string;start:number;words:{text:string;start:number;end:number}[]};
const nodes:Record<string,Node>=data.nodes, all=Object.values(nodes);
const materials:Record<string,Sentence[]>=data.materials;
const keys=Object.keys(materials).sort();
const key=(n:Node)=>n.progressId??'n2:'+(n.related?.length===1&&nodes[n.related[0]]?.title===n.title?n.related[0]:n.id);
const sentence=(r:Ref)=>materials[r.k][r.i];
const source=(r:Ref)=>'N2 · '+r.k+' · S'+(r.i+1)+'　'+sentence(r).text;
const dueText=(due?:number)=>due?new Date(due).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'新卡';
function Example({r}:{r:Ref}){
 const s=sentence(r),a=r.start-s.start,b=r.end-s.start;
 return <p lang="ja">{s.text.slice(0,a)}<mark>{s.text.slice(a,b)}</mark>{s.text.slice(b)}</p>
}
const tabs={n2:'精读',mock:'考试',library:'知识库',network:'关联图',cards:'笔记',review:'复习',reading:'AI 阅读',mastery:'掌握度'} as const
export default function StudyWorkspace({page,navigate,showNote}:{page:keyof typeof tabs;navigate:(id:StudyPage)=>void;showNote:(n:Note)=>void}){
 const tab=tabs[page]
 const [k,setK]=useState('58'),[q,setQ]=useState(''),[kind,setKind]=useState('全部');
 const [size,resize]=useState(()=>Number(localStorage.getItem('n2.font'))||20)
 const [font,setFont]=useState(()=>localStorage.getItem('n2.face')||'明朝')
 const [space,setSpace]=useState(()=>localStorage.getItem('n2.space')||'2')
 const [dictionary,load]=useState<Node[]>([])
 const [problem,warn]=useState('')
 const [limit,more]=useState(60)
 const [focus,focusOn]=useState(false)
 const [node,setNode]=useState(all.find(n=>n.title==='お得')!),[ref,setRef]=useState<Ref|undefined>(node.refs[0]);
 const [notes,setNotes]=useState<Note[]>([]),[progress,setProgress]=useState(loadProgress);
 const [message,msg]=useState(''),[busy,setBusy]=useState(false),[answer,reveal]=useState(false);
 const [now,tick]=useState(Date.now),[dual,setDual]=useState(false);
 useEffect(()=>{
  let live=true;
  const refresh=()=>listNotes().then(ns=>{if(live)setNotes(ns)}).catch(()=>msg('笔记读取失败'));
  refresh();const off=subscribeNotebook(refresh);
  const timer=setInterval(()=>{if(!answer)tick(Date.now())},15000);
  return ()=>{live=false;off();clearInterval(timer)}
 },[answer]);
 const noteKey=(n:Note)=>/^n2:(?:[a-f0-9]{16}|[a-f0-9]{20})$/.test(n.key??'')?n.key!:'personal/'+n.id
 const book=new Map(notes.map(n=>[noteKey(n),n]));
 const need=tab==='知识库'||tab==='AI 阅读'||notes.some(n=>/^n2:[a-f0-9]{20}$/.test(n.key??''))
 useEffect(()=>{
  if(!need||dictionary.length||problem)return
  const c=new AbortController()
  fetch('/api/study-dictionary',{signal:c.signal}).then(r=>{if(!r.ok)throw Error();return r.json()}).then((rows:Node[])=>load(rows.map(n=>({...n,refs:(n.related||[]).flatMap(id=>nodes[id]?.refs??[])})))).catch(()=>{if(!c.signal.aborted)warn('完整词典暂不可用，仍可查询样本。')})
  return ()=>c.abort()
 },[need,dictionary,problem])
 useEffect(()=>more(60),[kind,q,tab])
 useEffect(()=>{
  focusOn(false);setKind('全部');setQ('');reveal(false);tick(Date.now());msg('')
 },[tab])
 const catalog=useMemo(()=>[...all,...dictionary],[dictionary])
 const collected=catalog.filter(n=>book.has(key(n))&&key(n)==='n2:'+n.id)
 const known=new Set(collected.map(key))
 const saved:Node[]=[...collected,...notes.filter(n=>!known.has(noteKey(n))&&n.body.trim()&&n.title.trim()).map(n=>({
  id:'note/'+n.id,progressId:noteKey(n),title:n.title,kind:n.book==='vocab'?'词汇':n.book==='collocation'?'搭配':'语法',reading:'',pos:'个人笔记',refs:[]
 }))]
 const showSaved=(n:Node)=>{if(n.progressId)showNote(book.get(n.progressId)!);else{open(n);navigate('cards')}}
 const due=(n:Node)=>latest(progress[key(n)])?.due;
 const queue=saved.filter(n=>(due(n)??0)<=now).sort((a,b)=>(due(a)??now)-(due(b)??now));
 const current=queue[0];
 const example=(n:Node)=>n.refs.find(r=>book.get(key(n))?.body.includes(source(r)))??n.refs[0];
 function open(n:Node,r=example(n),locate=false){
  setNode(n);setRef(r);msg('');
  if(locate&&r){setK(r.k);navigate('n2');requestAnimationFrame(()=>document.getElementById('n2s'+r.i)?.scrollIntoView({block:'center'}))}
 }
 async function add(n:Node,r?:Ref){
  if(busy)return;
  setBusy(true);
  try{
   const word=n.kind==='词汇';
   const result=await collect({title:n.title,key:key(n),book:word?'vocab':n.kind==='搭配'?'collocation':'grammar',kind:word?'word':'grammar',source:null,
    body:[n.reading+' '+n.pos,n.desc,n.gloss?.join('；'),n.warning&&'待核 · '+n.warning,r&&source(r),r&&'本句：'+r.meaning,r?.note].filter(Boolean).join('\n')});
   msg(result.created?'已收藏，已加入今日复习':'已更新原笔记，复习进度保留');
  }catch{msg('保存失败，请检查本地存储')}finally{setBusy(false)}
 }
 function rate(grade:number){
  if(!current||!answer)return;
  try{
   const at=Date.now(),before=loadProgress(),id=key(current);
   const after=recordAttempt(before,id,'自评',grade,at,'flash');
   saveProgress(before,after);setProgress(after);tick(at);reveal(false);
   msg(current.title+' · 下次复习 '+dueText(latest(after[id])?.due));
  }catch{msg('复习记录保存失败，请重试')}
 }
 const refs=all.flatMap(n=>n.refs.filter(r=>r.k===k).map(r=>({n,r})));
 function select(i:number,a:number,b:number){
  const hit=refs.filter(x=>x.r.i===i&&x.r.start<b&&x.r.end>a).sort((x,y)=>Number(y.r.start===a&&y.r.end===b)-Number(x.r.start===a&&x.r.end===b)||(x.r.end-x.r.start)-(y.r.end-y.r.start))[0];
  if(hit){open(hit.n,hit.r);focusOn(false)}
 }
 const query=q.trim().normalize('NFKC')
 const listing=useMemo(()=>{
  if(!['知识库','笔记'].includes(tab))return []
  const matches=catalog.filter(n=>(tab!=='笔记'||book.has(key(n))&&key(n)==='n2:'+n.id)&&(kind==='全部'||kind===n.kind)&&(!query||
   [n.title,n.reading,...(n.origin?[]:Object.values(inflect(n.title,n.pos))),...n.refs.map(r=>r.meaning),...(n.gloss??[]),book.get(key(n))?.body].some(v=>v?.normalize('NFKC').includes(query))))
  if(query)matches.sort((a,b)=>Number(b.title===query)-Number(a.title===query)||Number(b.title.startsWith(query))-Number(a.title.startsWith(query)))
  return matches
 },[catalog,kind,query,notes,tab])
 const viewCard=(id:string)=>{if(id.startsWith('note/')){const note=notes.find(n=>'note/'+n.id===id);if(note)showNote(note);return}open(nodes[id]??catalog.find(n=>n.id===id)!);navigate('library');setQ('');setKind('全部')}
 function fromExam(k:string,i:number,a:number,b:number){
  setK(k);navigate('n2');focusOn(false);setDual(true)
  const s=materials[k][i]
  const hits=all.flatMap(n=>n.refs.filter(r=>r.k===k&&r.i===i&&r.start<s.start+b&&r.end>s.start+a).map(r=>({n,r})))
  const hit=hits.find(x=>x.r.start===s.start+a&&x.r.end===s.start+b)??hits.find(x=>x.n.kind==='语法')??hits[0]
  if(hit)open(hit.n,hit.r);else setRef(undefined)
  requestAnimationFrame(()=>document.getElementById('n2s'+i)?.scrollIntoView({block:'center'}))
 }
 const note=book.get(key(node));
 const linked=data.edges.filter(([a,b])=>a===node.id||b===node.id);
 const quizRef=current&&example(current);
 return <div className={"n2study"+(focus&&tab==="精读"?" focused":"")} style={{["--jp-size" as string]:size+"px",["--jp-space" as string]:space,["--jp-face" as string]:font==="明朝"?"var(--serif-jp)":"var(--sans)"}}>
 <div role="status">{message}</div>
  {tab==='考试'?<Exam read={fromExam}/>:tab==='关联图'?<Network initial={node.id} open={viewCard}/>:tab==='掌握度'?<Mastery points={saved} progress={progress} open={viewCard}/>:tab==='AI 阅读'?!dictionary.length&&!problem?<section>准备复习词表…</section>:<Context pool={catalog.filter(n=>key(n)==='n2:'+n.id&&n.title.length<=60&&(n.refs.length||n.origin)&&['词汇','语法','搭配'].includes(n.kind)).map(n=>{
 const r=example(n),s=r&&sentence(r)
 return {id:n.id,title:n.title,form:s?s.text.slice(r.start-s.start,r.end-s.start):n.title,saved:book.has(key(n)),at:latest(progress[key(n)])?.at??0}
 }).sort((a,b)=>Number(b.saved)-Number(a.saved)||b.at-a.at)}
 record={attempts=>{
   const before=loadProgress(),at=Date.now();
   const after=attempts.reduce((p,a)=>recordAttempt(p,'n2:'+a.id,'语境阅读',a.ok?3:1,at,'choice'),before);
   saveProgress(before,after);setProgress(after);tick(at);
 }}
 lookup={viewCard}
 />:tab==='复习'?<section className="n2quiz">
 <Ascent waiting={queue.length} hasCards={saved.length>0} late={queue.filter(n=>!!due(n)&&due(n)!<now).length}/>
 <button onClick={()=>navigate('reading')}>用最近复习的知识点生成阅读 →</button>
 {current?<><small>FSRS · 待复习 {queue.length}　{current.kind}</small><h2>{current.title}</h2>
 {quizRef&&<Example r={quizRef}/>}
 {!answer?<button onClick={()=>reveal(true)}>显示答案</button>:<>
 <h3>{current.reading}　{current.pos}</h3><p>{current.desc||current.gloss?.[0]}</p>
 {quizRef&&<><p>本句含义　{quizRef.meaning}</p><p>{quizRef.note}</p><p>{sentence(quizRef).zh}</p></>}
 <p className="n2body">{book.get(key(current))?.body}</p>
 {['忘了','困难','记得','简单'].map((v,i)=><button key={v} onClick={()=>rate(i+1)}>{v}</button>)}</>}</>:<h2>{saved.length?'当前复习已完成':'收藏知识卡片或添加笔记后，即可开始复习'}</h2>}
 {!saved.length&&<><button onClick={()=>navigate('library')}>浏览知识库</button><button onClick={()=>navigate('notes')}>打开笔记</button></>}
 {saved.length>0&&<h3>复习计划 · {saved.length} 项</h3>}{saved.slice().sort((a,b)=>(due(a)??0)-(due(b)??0)).map(n=><button key={n.id} onClick={()=>showSaved(n)}>{n.title} · {dueText(due(n))}</button>)}
 </section>:<div className="n2grid"><section>
 {tab==='精读'?<>
 <div className="readingScale"><select aria-label="材料" value={k} onChange={e=>{const v=e.target.value;setK(v);const n=all.find(n=>n.refs.some(r=>r.k===v&&r.i===0))!;open(n,n.refs.find(r=>r.k===v))}}>{keys.map(v=><option key={v} value={v}>{v}　{({'55':'运动与规则','56':'公司通知','57':'眼前的目标','58':'咖啡店明信片','59':'日记','60':'个性','63':'口语与书面语','66':'旅行的变化','69A':'图书馆 A','69B':'图书馆 B','71':'设计与感动','74':'酒店自助餐'} as Record<string,string>)[v]}</option>)}</select>
 <button onClick={()=>setDual(!dual)}>{dual?'只看原文':'双语对照'}</button>
 {[-2,2].map(d=><button key={d} aria-label={d<0?'减小字号':'增大字号'} disabled={size+d<16||size+d>28} onClick={()=>{resize(size+d);localStorage.setItem('n2.font',String(size+d))}}>{d<0?'字−':'字＋'}</button>)}
 <select aria-label="正文字体" value={font} onChange={e=>{setFont(e.target.value);localStorage.setItem('n2.face',e.target.value)}}><option>明朝</option><option>黑体</option></select>
 <select aria-label="行距" value={space} onChange={e=>{setSpace(e.target.value);localStorage.setItem('n2.space',e.target.value)}}><option value="1.65">紧凑</option><option value="2">标准</option><option value="2.5">宽松</option></select>
 <button aria-pressed={focus} onClick={()=>focusOn(!focus)}>{focus?'退出专注':'专注阅读'}</button></div>
 <p><small>点击或划选词语查卡，句下可查看语法和搭配。</small></p>
 {materials[k].map((s,i)=><div id={'n2s'+i} key={k+i}>
 <Insert k={k} i={i}/><p className="n2jp" lang="ja" onMouseUp={e=>{
 const sel=getSelection();if(!sel||sel.isCollapsed)return;
 const range=sel.getRangeAt(0);if(!e.currentTarget.contains(range.commonAncestorContainer))return;
 const pre=range.cloneRange();pre.selectNodeContents(e.currentTarget);pre.setEnd(range.startContainer,range.startOffset);
 const start=s.start+pre.toString().length;select(i,start,start+range.toString().length)
 }}>{s.words.map(w=><span key={w.start} className={ref?.k===k&&ref.start<w.end&&ref.end>w.start?'n2hit':''} onClick={()=>{if(getSelection()?.isCollapsed)select(i,w.start,w.end)}}>{w.text}</span>)}</p>
 {refs.filter(x=>x.r.i===i&&x.n.kind!=='词汇').map(({n,r})=><button key={n.id+r.start} onClick={()=>{open(n,r);focusOn(false)}}>{n.title}</button>)}
 {dual&&<p>{s.zh}</p>}</div>)}<ReadSeal id={"n2-"+k} owner={trailUser?.id??"guest"}/><Practice key={k} k={k}/></>:<>
 {tab==='笔记'&&!collected.length&&<p>还没有收藏知识卡。<button onClick={()=>navigate('library')}>去知识库查词</button></p>}
 <input aria-label="查词形、读音、释义或笔记" placeholder="查词形、读音、释义或笔记" value={q} onChange={e=>setQ(e.target.value)}/>
 <select aria-label="类型" value={kind} onChange={e=>setKind(e.target.value)}>{['全部','词汇','语法','搭配','活用'].map(v=><option key={v}>{v}</option>)}</select>
 <p>{listing.length} 项 · {tab==='笔记'?'收藏卡片':dictionary.length?'精读卡 725 ＋ 词典 '+dictionary.length:problem||'加载完整词典…'}{problem&&<button onClick={()=>warn('')}>重试</button>}</p>
 {listing.slice(0,limit).map(n=><button className={'n2entry '+(node===n?'chosen':'')} key={n.id} onClick={()=>open(n)}>{n.title}　{n.reading}　{n.kind}　{n.origin?"词典":"精读"}　{book.has(key(n))?'✓ '+dueText(due(n)):''}</button>)}{listing.length>limit&&<button onClick={()=>more(limit+60)}>再显示 60 项</button>}</>}
 </section>{tab==='笔记'&&!note?<section className="n2card"><h2>收藏卡片</h2><p>选择一张卡片查看释义、例句和复习时间。</p></section>:<section className="n2card" key={node.id}><small>{node.kind}　{node.pos}　{node.reading}</small><h2>{node.title}</h2>
  {node.origin&&<small>{node.origin}　{node.warning&&'待核 · '+node.warning}</small>}
 {node.gloss?.map((v,i)=><p key={i}>{node.origin?'':'词典候选　'}{v}</p>)}
 {node.origin&&!node.gloss?.length&&<p>暂无独立释义，请参考本句含义。</p>}
 {node.examples?.map((v,i)=><blockquote key={i}>{v}</blockquote>)}
 {node.related?.map(id=><button key={id} onClick={()=>open(nodes[id])}>同形精读卡 · {nodes[id].title}</button>)}{node.desc}
 {ref&&<><Example r={ref}/><p>本句含义　{ref.meaning}</p>{ref.note}<p>{sentence(ref).zh}</p><small>{sentence(ref).structure}</small></>}
 <p><button disabled={busy||!!note&&(!ref||note.body.includes(source(ref)))} className="chosen" onClick={()=>add(node,ref)}>{!note?'收藏并加入复习':ref&&!note.body.includes(source(ref))?'追加这条例句':'✓ 已收藏'}</button>
 {note&&<button onClick={()=>{navigate('review');tick(Date.now());reveal(false)}}>复习 · {dueText(due(node))}</button>}</p>
 {note&&<details><summary>查看笔记</summary><button onClick={()=>showNote(note)}>在笔记中打开</button><p className="n2body">{note.body}</p></details>}
 {Object.entries(node.origin?{}:inflect(node.title,node.pos)).map(([a,v])=><div key={a}><small>{a}　</small>{v}</div>)}
 {linked.map(([a,b,t,why])=>{const n=nodes[a===node.id?b:a];return <div key={a+b}><button onClick={()=>open(n)}>{t} · {n.title}</button><small>{why}</small></div>})}
 {linked.length>0&&<button onClick={()=>navigate('network')}>查看关联图</button>}
 {node.refs.length>0&&<h3>回到原文</h3>}{node.refs.map(r=><button key={r.k+r.start} onClick={()=>open(node,r,true)}>{r.k} · S{r.i+1}</button>)}
 </section>}</div>}</div>
}



