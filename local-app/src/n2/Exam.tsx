import {Fragment,useState,useEffect,useRef} from 'react'
import {studyStore} from '../account/store'
import data from './sample.json' with { type: 'json' }

const questions=data.questions
const groups=[...new Set(questions.map(q=>q.group))]
const materials:Record<string,{text:string}[]>=data.materials
const store='jp203.n2exam.v1'
type Mark={k:string;i:number;a:number;b:number}
type Paper={start:number;end?:number;group:number;answers:Record<number,number>;flags:number[];marks:Mark[]}
const fresh=():Paper=>({start:0,group:55,answers:{},flags:[],marks:[]})
const same=(m:Mark,n:Mark)=>m.k===n.k&&m.i===n.i&&m.a===n.a&&m.b===n.b
export function Insert({k,i}:{k:string;i:number}){
 if(k==='56'&&i===1)return <blockquote>平成２８年１月１２日　社員各位　／　総務課長<h3>暖房使用についてのお願い</h3></blockquote>
 if(k!=='74'||i!==2)return null
 return <div className="hotel"><h3>ベルン（洋食）</h3><table><thead><tr><th>時間・制限</th><th>平日</th><th>土日・祝日</th></tr></thead><tbody>
 {[['ランチ 11:30～14:00 · 90分','3,300 / 3,000 / 1,700','4,000 / 3,700 / 2,000'],['デザート 15:00～17:00 · 60分','2,500 / 2,200 / 1,500','3,000 / 2,700 / 1,800'],['夕食 18:00～21:00 · 2時間','5,500 / 5,000 / 2,000','6,000 / 5,500 / 2,500'],['みよし（和食）ランチ 11:00～16:00 · 2時間','営業なし','4,500 / 4,200 / 2,200']].map(row=><tr key={row[0]}>{row.map(x=><td key={x}>{x}</td>)}</tr>)}</tbody></table>
 料金（円）｜おとな（中学生～64歳）／シニア（65歳以上）／こども（4歳～小学生）<h3>“窓際特別テーブル”のご案内</h3></div>
}
export function Practice({k}:{k:string}){
 const [choices,pick]=useState<Record<number,number>>({})
 return <details><summary>随文练习 · 选择后立即批改</summary>
 {questions.filter(q=>q.group===parseInt(k)).map(q=><div key={q.n}><h3>{q.n}　{q.stem}</h3>{q.options.map((v,j)=><button key={j} className={'n2entry '+(!choices[q.n]?'':q.answer===j+1?'correct':choices[q.n]===j+1?'wrong':'')} onClick={()=>pick({...choices,[q.n]:j+1})}>{j+1}. {v}</button>)}{choices[q.n]&&(choices[q.n]===q.answer?'回答正确':'参考答案 '+q.answer)}</div>)}</details>
}
export default function Exam({read}:{read:(k:string,i:number,a:number,b:number)=>void}){
 const [p,set]=useState<Paper>(()=>JSON.parse(studyStore.getItem(store)||'null')??fresh())
 const [confirming,confirmSubmit]=useState(false)
 const [now,tick]=useState(Date.now),[error,fail]=useState('')
 const panel=useRef<HTMLDivElement>(null)
 const done=!!p.end,qs=questions.filter(q=>q.group===p.group),keys=p.group===69?['69A','69B']:[String(p.group)]
 const count=Object.keys(p.answers).length,score=questions.filter(q=>p.answers[q.n]===q.answer).length
 useEffect(()=>{
  try{studyStore.setItem(store,JSON.stringify(p));fail('')}catch{fail('未保存，请勿刷新')}
  if(p.end||!p.start)return
  const t=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(t)
 },[p])
 useEffect(()=>{panel.current?.querySelectorAll('section').forEach(el=>el.scrollTop=0)},[p.group])
 if(!p.start)return <section className="n2quiz"><small>日本語能力試験 · N2</small><h2>阅读模拟考试</h2><p>官方练习册第二集 · 12 篇材料 · 21 道题</p><p>点击开始后计时，离开页面也会继续计时。作答自动保存，可从答题卡跳转。划选原文或标记整句，交卷后查看对错并回到精读。</p><button className="chosen" onClick={()=>{tick(Date.now());set({...fresh(),start:Date.now()})}}>开始答题</button></section>
 const seconds=Math.max(0,Math.floor(((p.end||now)-p.start)/1000))
 const go=(group:number)=>set({...p,group})
 function mark(m:Mark){
  if(done||m.a>=m.b)return
  set({...p,marks:p.marks.some(x=>same(x,m))?p.marks.filter(x=>!same(x,m)):[...p.marks,m]})
 }
 return <><div className="paperBar"><b>{done?'考后复盘 · 答对 '+score+'/21':'N2 阅读 · 已答 '+count+'/21'}</b>
 <span>用时 {Math.floor(seconds/60)} 分 {seconds%60} 秒</span>
 {done?<button onClick={()=>{if(confirm('清除本次答卷与标记，重新开始？')){tick(Date.now());set(fresh());confirmSubmit(false)}}}>重新考试</button>:
 confirming?<div role="alert">还有 {21-count} 题未答。<button onClick={()=>confirmSubmit(false)}>返回检查</button><button className="chosen" onClick={()=>{set({...p,end:Date.now()});confirmSubmit(false)}}>确认交卷</button></div>:<button className="chosen" onClick={()=>confirmSubmit(true)}>交卷</button>}{error}</div>
 <div className="sheet">{questions.map(q=><button key={q.n} aria-label={'第'+q.n+'题'+(p.flags.includes(q.n)?' 已标记':'')} aria-current={q.group===p.group?'step':undefined}
 className={done?p.answers[q.n]===q.answer?'correct':'wrong':p.answers[q.n]?'chosen':''}
 onClick={()=>{go(q.group);requestAnimationFrame(()=>document.getElementById('question'+q.n)?.scrollIntoView({block:'nearest'}))}}>{q.n}{p.flags.includes(q.n)?'★':''}</button>)}</div>
 <div className="n2grid" ref={panel}><section>
 <small>{done?'点击标记回到精读，查看词义与语法。':'划选要复习的文字，或点句末的＋标记整句。交卷后可查词。'}</small>
 {keys.map(k=><div key={k}>{keys.length>1&&<h3>文章 {k.slice(-1)}</h3>}
 {materials[k].map(({text},i)=>{
 const marks=p.marks.filter(x=>x.k===k&&x.i===i)
 const cuts=[...new Set([0,text.length,...marks.flatMap(m=>[m.a,m.b])])].sort((a,b)=>a-b)
 return <Fragment key={i}><Insert k={k} i={i}/><p className="n2jp" lang="ja"><span onPointerUp={e=>{
 const el=e.currentTarget
 const sel=getSelection()
 if(!sel?.rangeCount||sel.isCollapsed)return
 const range=sel.getRangeAt(0)
 if(!el.contains(range.commonAncestorContainer))return
 const pre=range.cloneRange();pre.selectNodeContents(el);pre.setEnd(range.startContainer,range.startOffset)
 const a=pre.toString().length,b=a+range.toString().length
 if(done)read(k,i,a,b);else mark({k,i,a,b})
 sel.removeAllRanges()
 }}>{cuts.slice(1).map((b,j)=>marks.some(m=>m.a<=cuts[j]&&m.b>=b)?<mark key={b}>{text.slice(cuts[j],b)}</mark>:text.slice(cuts[j],b))}</span>
 <button aria-label={(done?'精读':'标记')+'第'+(i+1)+'句'} onClick={()=>done?read(k,i,0,text.length):mark({k,i,a:0,b:text.length})}>{done?'精读':marks.some(m=>m.a===0&&m.b===text.length)?'−':'＋'}</button></p></Fragment>
 })}</div>)}</section>
 <section>{qs.map(q=><div id={'question'+q.n} key={q.n}>
 <small>{q.n}　{q.type}</small>{!done&&<button aria-pressed={p.flags.includes(q.n)} onClick={()=>set({...p,flags:p.flags.includes(q.n)?p.flags.filter(n=>n!==q.n):[...p.flags,q.n]})}>{p.flags.includes(q.n)?'★ 取消标记':'☆ 存疑'}</button>}
 <h3 lang="ja">{q.stem}</h3>{q.options.map((v,i)=><button key={i} disabled={done} aria-pressed={p.answers[q.n]===i+1} className={'n2entry '+(done&&q.answer===i+1?'correct':p.answers[q.n]===i+1?done?'wrong':'chosen':'')} onClick={()=>set({...p,answers:{...p.answers,[q.n]:i+1}})}>{i+1}.　{v}</button>)}
 {done&&<p>你的答案 {p.answers[q.n]||'未答'}　参考答案 {q.answer}</p>}<hr/></div>)}
 {groups.map((g,i)=>Math.abs(i-groups.indexOf(p.group))===1&&<button key={g} onClick={()=>go(g)}>{g<p.group?'上一篇':'下一篇'}</button>)}
 <h3>全卷标记 · {p.marks.length}</h3>
 {p.marks.map((m,j)=><div key={j}><button onClick={()=>done?read(m.k,m.i,m.a,m.b):go(parseInt(m.k))}>{m.k} · {materials[m.k][m.i].text.slice(m.a,m.b)}</button>{!done&&<button onClick={()=>mark(m)}>移除</button>}</div>)}
 </section></div></>
}
