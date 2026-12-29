import {useState} from 'react'
import type {Progress} from '../jlpt/review.mjs'
export {default as Network} from './Network'
import {retention} from './retention.mjs'

type Point={progressId?:string;id:string;title:string;kind:string}
export function Mastery({points,progress,open}:{points:Point[];progress:Progress;open:(id:string)=>void}){
 const [filter,change]=useState('全部')
 const [days,period]=useState(30)
 const now=Date.now()
 const rows=points.map(n=>({n,...retention(progress[n.progressId??'n2:'+n.id]?.attempts??[],now,days)})).sort((a,b)=>a.rank-b.rank||b.total-a.total)
 const visible=rows.filter(x=>filter==='全部'||x.label===filter)
 return <section className="mastery"><h2>长期掌握度</h2>
 <p>按收藏的知识点统计。至少跨 7 天、练习 3 天且最近三次都顺利，才计为稳定。到期后需要再验证。</p>
 <div>{['全部','需巩固','待验证','积累中','稳定','未练习'].map(v=><button key={v} className={v===filter?'chosen':''} onClick={()=>change(v)}>{v} {rows.filter(x=>v==='全部'||v===x.label).length}</button>)}</div>
 <p><select aria-label="趋势窗口" value={days} onChange={e=>period(+e.target.value)}>{[7,30,90].map(v=><option key={v} value={v}>近 {v} 天</option>)}</select>　对比前一等长时段，显示顺利次数 / 练习次数。自评「困难」不算顺利。</p>
 {!visible.length&&<p>这里还没有记录。收藏知识卡并参与复习后可查看变化。</p>}
 {visible.map(({n,label,total,recent,previous,span,dates})=><div className="masterRow" key={n.id}><button onClick={()=>open(n.id)}>{n.title}</button><div><b>{label}</b>　累计 {total} 次 · {dates} 天有练习 · 跨度 {span} 天<br/>上期 {previous}　→　本期 {recent}</div></div>)}</section>
}
