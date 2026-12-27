import {useState,useEffect} from 'react'
import {account,studyStore} from '../account/store'
import demo from './example.json'
type Target={id:string;title:string;form:string;at:number;saved:boolean}
type Lesson=typeof demo & {verified?:boolean}
type Grade={feedback:string;items:{ok:boolean;reason:string}[]}
type Session={created?:number;lesson:Lesson;ids:string[];demo:boolean;answers:Record<number,number>;done:boolean;translation:string;grade?:Grade;recorded?:boolean}
const demoTitles=['お得','割引','購入する','～ようになる']
async function ask(payload:object){
 const response=await fetch('/api/context-reading',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(250000)})
 const x=await response.json()
 if(!response.ok)throw new Error(x.error?.message||'服务暂不可用')
 return x
}
export default function Context({pool,record,lookup}:{pool:Target[];record:(attempts:{id:string;ok:boolean}[])=>void;lookup:(id:string)=>void}){
 const storage='n2.reading.1.'+(account?.id??'guest')
 const key='jp203.reading.v1'
 const [initial]=useState(()=>{
  const raw=studyStore.getItem(key)
  if(raw)return JSON.parse(raw)
  const current=JSON.parse(localStorage.getItem(storage)||'null')
  const archive=JSON.parse(localStorage.getItem(storage+'.history')||'[]')
  return {current,archive}
 })
 const [s,set]=useState<Session|null>(initial.current??null)
 const [archive,setArchive]=useState<Session[]>(initial.archive??[])
 useEffect(()=>{
  if(!studyStore.getItem(key)&&(initial.current||initial.archive?.length))studyStore.setItem(key,JSON.stringify(initial))
 },[initial])
 const [history,showHistory]=useState(false)
 const [ids,select]=useState<string[]|null>(null),[topic,change]=useState('日常生活'),[search,find]=useState('')
 const [busy,wait]=useState(''),[error,fail]=useState(''),[mode,switchMode]=useState('阅读题')
 const samples=demoTitles.map(t=>pool.find(p=>p.title===t)!.id)
 const chosen=ids??(pool.some(p=>p.saved)?pool.filter((p,i)=>p.saved&&pool.findIndex(v=>v.saved&&v.title===p.title)===i).slice(0,4).map(p=>p.id):samples)
 const index=new Map(pool.map(p=>[p.id,p]))
 const get=(id:string)=>index.get(id)??{id,title:'词典未加载',saved:false,form:''}
 const targets=(list:string[])=>list.map(get).map(({title,form})=>({title,form}))
 function save(value:Session|null){
  const next=!value&&s?[s,...archive.filter(x=>x.created!==s.created)].slice(0,40):
   value?archive.map(a=>a.created===value.created?value:a):archive
  try{
   studyStore.setItem(key,JSON.stringify({current:value,archive:next}))
   setArchive(next);set(value)
  }catch{fail('无法保存练习，请检查存储空间')}
 }
 async function run(action:string){
  wait(action);fail('')
  try{
   if(action==='批改'&&s){
    const grade=await ask({action:'translate',targets:targets(s.ids),text:s.lesson.text,answer:s.translation})
    save({...s,grade})
   }else{
    const sample=action==='示例'
    const lesson=sample?demo:await ask({topic,targets:targets(chosen)})
    save({created:Date.now(),lesson,ids:sample?samples:chosen,demo:sample,answers:{},done:false,translation:''})
   }
  }catch(e){fail(e instanceof Error?e.message:'请检查本地服务')}finally{wait('')}
 }
 const notice=<p role="status">{busy?'AI 正在'+busy+'，请稍候…':error}</p>
 if(!s&&history){
  const scored=archive.filter(a=>a.done)
  const points=new Map<string,{total:number;ok:number}>()
  for(const a of scored) a.ids.forEach((id,i)=>{
   const stat=points.get(id)??{total:0,ok:0};stat.total++;if(a.answers[i]===a.lesson.items[i].answer)stat.ok++;points.set(id,stat)
  })
  return <section className="n2quiz"><button onClick={()=>showHistory(false)}>返回选词</button><h2>阅读履历</h2>
  <p>最近 {archive.length} 篇 · 已答题 {scored.length} 篇 · {account?'随账户同步':'保存在本浏览器'}</p>
  {scored.length>0&&<><h3>正确率变化 · 从早到晚</h3><div className="trend">{scored.slice(0,12).reverse().map((a,i)=>{
   const pct=Math.round(100*a.lesson.items.filter((v,j)=>v.answer===a.answers[j]).length/a.ids.length)
   return <div key={i} title={a.lesson.title}>{pct}%<i style={{height:4+pct*.65}}/></div>})}</div>
  <h3>需要巩固</h3>{[...points].filter(([,v])=>v.ok<v.total).map(([id,v])=><button key={id} disabled={!index.has(id)} onClick={()=>lookup(id)}>{get(id)?.title}　{v.ok}/{v.total}</button>)}
  {!Array.from(points.values()).some(v=>v.ok<v.total)&&'已答题目全部正确'}</>}
  {archive.map((a,i)=><details key={i}><summary>{a.created?new Date(a.created).toLocaleDateString():''}　{a.lesson.title} · {a.done?'已答题':a.grade?'已翻译':'未完成'}</summary>
  <p className="n2body" lang="ja">{a.lesson.text}</p>{a.done&&a.lesson.items.map((v,j)=>a.answers[j]===v.answer?null:<div key={j}><b>{v.stem}</b><p>你的选择　{v.options[a.answers[j]]}<br/>参考答案　{v.options[v.answer]}</p>{v.reason}</div>)}
  {a.translation&&<p>{a.translation}</p>}{a.grade&&<p>{a.grade.feedback}</p>}
  <button onClick={()=>{select(a.ids);showHistory(false)}}>用这组目标再练</button>
  <button onClick={()=>{save(a);showHistory(false)}}>重新打开</button></details>)}</section>
 }
 if(!s)return <section className="n2quiz">
 <button className="archiveBtn" onClick={()=>showHistory(true)}>阅读履历 · {archive.length}</button><small>语境复习</small><h2>用最近学过的词读一篇新文章</h2>
 <p>{pool.some(p=>p.saved)?'优先选择最近复习的笔记，可自由替换。':'还没有可用笔记，已预选一组购物主题的词汇和语法。'}</p>
 {chosen.map(id=><button className="chosen" key={id} onClick={()=>select(chosen.filter(v=>v!==id))}>{get(id).title} ×</button>)}
 <p><input placeholder="查找其他词汇或语法" value={search} onChange={e=>find(e.target.value)}/></p>
 {pool.filter(p=>!chosen.includes(p.id)&&p.title.includes(search)).slice(0,12).map(p=><button key={p.id} disabled={chosen.length>=5||chosen.some(id=>get(id).title===p.title)} onClick={()=>select([...chosen,p.id])}>＋ {p.title}{p.saved?' · 笔记':''}</button>)}
 <hr/><label>主题 <input value={topic} maxLength={40} onChange={e=>change(e.target.value)}/></label>
 <p><button className="chosen" disabled={!!busy||!chosen.length||chosen.some(id=>!index.has(id))||!topic.trim()} onClick={()=>run('生成')}>AI 生成阅读 · {chosen.length} 项</button>
 <button disabled={!!busy} onClick={()=>run('示例')}>体验固定示例</button></p>
 <small>生成时仅发送主题与选中词形。翻译批改会发送短文、目标和译文。可回看最近 40 篇。{account?'练习和译文随账户同步。':'游客记录只保存在本浏览器。'}</small>{notice}</section>
 const l=s.lesson,score=l.items.filter((v,i)=>v.answer===s.answers[i]).length
 return <div className="n2grid"><section>
 <small>{s.demo?'固定示例':l.verified?'AI 原创 · 已二次审题':'AI 原创'} · N2　{l.text.length} 字</small><h2>{l.title}</h2>
 <p className="n2jp n2body">{l.text}</p>
 {(s.done||s.grade)&&<details><summary>参考译文</summary>{l.zh}</details>}
 <hr/><button disabled={!!busy} onClick={()=>{if(confirm('归档当前练习并重新选词？已写入的复习记录会保留。')){select(s.ids);fail('');save(null);switchMode('阅读题')}}}>归档并重新选词</button>
 </section><section>{['阅读题','全文翻译'].map(v=><button key={v} disabled={!!busy} className={mode===v?'chosen':''} onClick={()=>switchMode(v)}>{v}</button>)}{notice}
 {mode==='阅读题'?<>
 {s.done&&<h3>答对 {score} / {l.items.length} · AI 参考判定</h3>}
 {l.items.map((v,i)=><div key={i}><h3>{i+1}. {v.stem}</h3>
 {v.options.map((o,j)=><button key={j} disabled={s.done} aria-pressed={s.answers[i]===j} className={'n2entry '+(s.done?(j===v.answer?'correct':s.answers[i]===j?'wrong':''):s.answers[i]===j?'chosen':'')} onClick={()=>save({...s,answers:{...s.answers,[i]:j}})}>{s.done&&j===v.answer?'✓ ':s.done&&s.answers[i]===j?'× ':''}{j+1}　{o}</button>)}
 {s.done&&<div><b>{s.answers[i]===v.answer?'正确':'需巩固'} · {get(s.ids[i]).title}</b><p>「{v.quote}」</p>{v.reason}<p><button disabled={!index.has(s.ids[i])} onClick={()=>lookup(s.ids[i])}>回看知识卡</button></p></div>}<hr/></div>)}
 {!s.done?<button className="chosen" disabled={Object.keys(s.answers).length!==l.items.length} onClick={()=>save({...s,done:true})}>提交阅读题 · {Object.keys(s.answers).length}/{l.items.length}</button>:<>
 <small>只记录已收藏的目标。答错按忘了，答对按记得。翻译建议不自动改动排期。</small>
 <p><button disabled={s.recorded||!s.ids.some(id=>get(id).saved)} onClick={()=>{try{record(s.ids.flatMap((id,i)=>get(id).saved?[{id,ok:s.answers[i]===l.items[i].answer}]:[]));save({...s,recorded:true})}catch{fail('复习进度保存失败')}}}>{s.recorded?'已更新复习计划':'更新已收藏目标的 FSRS 计划'}</button></p></>}
 </>:<>
 <textarea style={{width:'100%',padding:12,font:'inherit'}} rows={10} maxLength={2400} placeholder="用中文翻译左侧文章…" value={s.translation} disabled={!!busy} onChange={e=>save({...s,translation:e.target.value,grade:undefined})}/>
 <button className="chosen" disabled={!!busy||!s.translation.trim()} onClick={()=>run('批改')}>AI 批改翻译</button>
 {s.grade&&<><p>{s.grade.feedback}</p>{s.grade.items.map((v,i)=><p key={i}><b>{get(s.ids[i]).title} · {v.ok?'表达准确':'需检查'}</b><br/>{v.reason}</p>)}</>}
 </>}</section></div>
}

