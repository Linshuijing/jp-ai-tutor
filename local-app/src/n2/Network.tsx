import {useEffect,useRef,useState} from 'react'
import data from './sample.json' with { type: 'json' }
import './network.css'

type Point={title:string;kind:string;reading:string;desc?:string;refs:{meaning:string}[]}
type Position=[number,number]
const nodes:Record<string,Point>=data.nodes
const edges=data.edges
const ids=[...new Set(edges.flatMap(([a,b])=>[a,b]))]
const colors:Record<string,string>={词汇:'#78ebcf',活用:'#ffca79',语法:'#b9b1ff'}
const links=(id:string)=>edges.filter(([a,b])=>a===id||b===id)
const neighbor=(id:string,[a,b]:string[])=>a===id?b:a
const W=1050,H=520
// The two large inflection families use open arcs. Keep the smaller chains
// in separate lanes so crossing an edge never implies a new relationship.
const layout:Record<string,Position>={
 '形二 · 连体形':[169,194],'形二 · 连用形':[440,194],
 '～ようになる':[93,423],'～ようにする':[232,456],
 '～そうだ（传闻）':[453,424],'～らしい':[351,364],'～そうだ（样态）':[565,466],
 '～ておかなくてはならない':[855,63],'～ておく':[730,108],'～なくてはならない':[951,145],
 '～ばよかった':[965,368],'～ば':[907,287],'～ても':[727,431],'たとえ～ても':[867,468],
 '动词 · て形':[698,204],'～てくる':[613,132],'～てしまえば':[820,191],
 '～ております':[614,284],'～ていけば':[697,325],'动词 · ば形':[818,339]
}
const wide:Record<string,Position>={}
for(const id of ids){
 const title=nodes[id].title
 if(layout[title])wide[id]=layout[title]
}
for(const hub of ids.filter(id=>nodes[id].title.startsWith('形二 ·'))){
 const [x,y]=wide[hub]
 const family=links(hub).map(e=>neighbor(hub,e)).filter(i=>nodes[i].kind==='词汇')
 family.forEach((id,i)=>{
  const angle=(x<300?0.56:Math.PI+0.58)+i*(Math.PI*2-1.16)/(family.length-1)
  const radius=116+(i%3)*10
  wide[id]=[x+Math.cos(angle)*radius,y+Math.sin(angle)*radius]
 })
}
ids.filter(id=>!wide[id]).forEach((id,i)=>{wide[id]=[80+i%7*140,H+60+Math.floor(i/7)*70]})
const stars=Array.from({length:225},(_,i)=>({x:(i*349.3+i*i*7.3)%W,y:(i*91.1+i*i*3.2)%H,r:.45+i%5*.16}))
// In portrait, put the verb cluster below the adjectives.
const portrait:Record<string,Position>=Object.fromEntries(ids.map(id=>{
 const [x,y]=wide[id]
 if(x>=600)return [id,[x-505,y+475]]
 if(x===565)return [id,[512,y-5]]
 return [id,[x+12,y]]
}))
const overview={x:W/2,y:H/2,z:1}
const clamp=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,x))
export default function Network({initial,open}:{initial:string;open:(id:string)=>void}){
 const [id,setId]=useState(ids.includes(initial)?initial:ids[0])
 const [hover,highlight]=useState(''),[filter,change]=useState(''),[local,focus]=useState(false)
 const [query,search]=useState(''),[expanded,expand]=useState(false)
 const svg=useRef<SVGSVGElement>(null)
 const [camera,move]=useState(overview)
 const [ratio,resize]=useState(2)
 const drag=useRef<{x:number;y:number;start:typeof camera;moved:boolean}|null>(null)
 const matches=ids.filter(i=>[nodes[i].title,nodes[i].reading].some(t=>t?.normalize('NFKC').includes(query.trim().normalize('NFKC'))))
 const active=hover||id,related=links(active).filter(e=>!filter||e[2]===filter)
 const near=new Set([active,...related.map(e=>neighbor(active,e))])
 const selected=links(id).filter(e=>!filter||e[2]===filter)
 const visible=edges.filter(e=>(!filter||filter===e[2])&&(!local||e[0]===id||e[1]===id))
 const shown=new Set(visible.flatMap(([a,b])=>[a,b]))
 const point=nodes[id]
 const narrow=ratio<1.15
 const positions=narrow?portrait:wide
 const full=narrow?{x:301,y:490,z:1}:overview
 const unit=narrow?Math.max(615,1000*ratio):Math.max(W+8,H*ratio)
 const width=unit/camera.z,height=width/ratio
 const allowScroll=narrow&&!expanded&&camera.z<=1
 function frame(i:string,close:boolean,kind:string){
  const subset=close?[i,...links(i).filter(e=>!kind||e[2]===kind).map(e=>neighbor(i,e))]:
    ids.filter(j=>!kind||links(j).some(e=>e[2]===kind))
  const xs=subset.map(j=>positions[j][0]),ys=subset.map(j=>positions[j][1])
  const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y
  if(!close&&!kind&&Math.max(...ys)<(narrow?980:H))return full
  return {x:x+w/2,y:y+h/2+8,z:clamp(Math.min(unit/(w+205),unit/ratio/(h+120)),.35,2.3)}
 }
 function select(i:string,close=local,kind=filter){
  if(!links(i).some(e=>!kind||kind===e[2]))kind=''
  setId(i);highlight('');change(kind);focus(close);search('')
  if(close||kind!==filter||close!==local)move(frame(i,close,kind))
 }
 function reset(){focus(false);change('');search('');move(full)}
 function zoom(by:number){move(c=>({...c,z:clamp(c.z*by,.38,4)}))}
 useEffect(()=>{
  const el=svg.current!
  const obs=new ResizeObserver(()=>resize(el.clientWidth/Math.max(1,el.clientHeight)))
  obs.observe(el)
  function wheel(e:WheelEvent){
   if(!e.ctrlKey&&!expanded)return
   e.preventDefault()
   const box=el.getBoundingClientRect()
   const dx=(e.clientX-box.left)/box.width-.5,dy=(e.clientY-box.top)/box.height-.5
   move(c=>{
    const z=clamp(c.z*Math.exp(-e.deltaY*.002),.38,4),delta=unit*(1/c.z-1/z)
    return {z,x:c.x+dx*delta,y:c.y+dy*delta/ratio}
   })
  }
  function escape(e:KeyboardEvent){if(e.key==='Escape'){expand(false);search('')}}
  el.addEventListener('wheel',wheel,{passive:false});window.addEventListener('keydown',escape)
  return ()=>{obs.disconnect();el.removeEventListener('wheel',wheel);window.removeEventListener('keydown',escape)}
 },[expanded,ratio,unit])
 useEffect(()=>{move(frame(id,local,filter))},[ratio])

 return <div className={'atlas'+(expanded?' enlarged':'')}>
 <div className="atlasBar">
  <div className="atlasSearch"><input aria-label="搜索图中节点" placeholder="搜索词汇、语法或读音" value={query} onChange={e=>search(e.target.value)}
   onKeyDown={e=>{if(e.key==='Enter'&&matches.length)select(matches[0],true,'')}}/>
   {query&&<div className="matchList">{!matches.length?'图中暂无此项':matches.map(i=><button key={i} onClick={()=>select(i,true,'')}>{nodes[i].title}</button>)}</div>}
  </div>
  <select aria-label="关系类型" value={filter} onChange={e=>{const t=e.target.value;select(!t||links(id).some(l=>l[2]===t)?id:edges.find(l=>l[2]===t)?.[0]??id,false,t)}}>
   <option value="">全部关系</option>{[...new Set(edges.map(e=>e[2]))].map(t=><option key={t}>{t}</option>)}
  </select>
  <button aria-pressed={local} onClick={()=>select(id,!local,filter)}>{local?'返回全图':'只看相邻'}</button>
  <button onClick={()=>expand(!expanded)}>{expanded?'退出大图':'放大画布'}</button>
 </div>
 <div className="sky">
 <div className="atlasKey">{Object.entries(colors).map(([k,c])=><span key={k}><i style={{background:c,boxShadow:'0 0 8px '+c}}/>{k}</span>)}<span>{shown.size} 个节点 · {visible.length} 条关系</span></div>
 <svg ref={svg} style={{touchAction:allowScroll?"pan-y":"none"}} tabIndex={0} aria-label="日语知识关联图，可拖动平移，方向键移动，加减键缩放" viewBox={[camera.x-width/2,camera.y-height/2,width,height].join(' ')}
 onKeyDown={e=>{
  if(e.key==='+'||e.key==='=')zoom(1.22)
  if(e.key==='-')zoom(.82)
  if(e.key==='0')reset()
  if(e.key.startsWith('Arrow')){e.preventDefault();move(c=>({...c,x:c.x+(e.key==='ArrowLeft'?-45:e.key==='ArrowRight'?45:0)/c.z,y:c.y+(e.key==='ArrowUp'?-45:e.key==='ArrowDown'?45:0)/c.z}))}
 }}
 onPointerDown={e=>{drag.current={x:e.clientX,y:e.clientY,start:camera,moved:false}}}
 onPointerMove={e=>{
  const d=drag.current;if(!d||!e.buttons)return
  const dx=e.clientX-d.x,dy=e.clientY-d.y
  if(Math.hypot(dx,dy)<5&&!d.moved)return
  if(e.pointerType==="touch"&&allowScroll&&Math.abs(dy)>Math.abs(dx))return
  d.moved=true;e.currentTarget.setPointerCapture(e.pointerId);highlight('')
  const scale=width/e.currentTarget.clientWidth
  move({...d.start,x:d.start.x-dx*scale,y:d.start.y-dy*scale})
 }}
 onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}>
 <defs>
  {Object.entries(colors).map(([kind,c])=><radialGradient id={'light'+kind} key={kind}><stop stopColor={c} stopOpacity=".38"/><stop offset="1" stopColor={c} stopOpacity="0"/></radialGradient>)}
 </defs>
 {stars.map((s,i)=><circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#a6d8e7" opacity={.14+i%6*.055}/>)}
 {ids.filter(i=>shown.has(i)&&nodes[i].kind==='活用').map(i=><g key={i} transform={'translate('+positions[i].join(' ')+')'} fill="none" stroke="#ffe1a5" strokeOpacity=".13">
 <circle r="52"/><circle r="84" strokeDasharray="2 6"/><circle r="115" strokeOpacity=".07"/></g>)}
 {visible.map(([a,b,t])=>{
 const [x,y]=positions[a],[u,v]=positions[b],on=active===a||active===b
 const d='M'+x+','+y+' Q'+((x+u)/2+(v-y)*.11)+','+((y+v)/2-(u-x)*.11)+' '+u+','+v
 const color=on?'#ffda91':t==='活用'?'#70d7c1':t==='对比'?'#ffcc83':'#b6aeff'
 return <g key={a+b}><path d={d} fill="none" stroke={color} strokeWidth={on?2.4:1.35} opacity={on?1:hover ? .17 : .58} strokeDasharray={['易混','对比','辨析'].includes(t)?'5 4':undefined}/>
 {on&&<path className="flow" d={d} fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeDasharray="2 40"/>}</g>
 })}
 {ids.filter(i=>shown.has(i)).sort((a,b)=>Number(a===active)-Number(b===active)).map(i=>{
 const n=nodes[i],c=colors[n.kind],hub=n.kind==='活用',picked=i===id,r=hub?19:picked?10:5+Math.min(4,links(i).length)
 const [x,y]=positions[i]
 const showLabel=camera.z>=.8||hub||near.has(i)
 const title=n.title.replace('形二 · ','').replace('动词 · ','')
 return <g key={i} role="button" aria-label={n.title} aria-pressed={picked} tabIndex={0} transform={'translate('+x+' '+y+')'} className="starNode" opacity={hover&&!near.has(i) ? .36 : 1}
 onPointerEnter={e=>{if(e.pointerType==="mouse"&&!drag.current)highlight(i)}} onPointerLeave={()=>highlight('')}
 onFocus={()=>highlight(i)} onBlur={()=>highlight('')}
 onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(i)}}}
 onClick={()=>select(i)} onDoubleClick={()=>select(i,true)}>
 <title>{n.title} · {links(i).length} 条关联</title>
 <circle r={r*3.1} fill={'url(#light'+n.kind+')'} pointerEvents="none"/>
 <circle r={Math.max(18,r+4)} fill="transparent"/>
 {(picked||i===hover)&&<circle className="halo" r={r+7} fill="none" stroke={c} strokeWidth="1.6"/>}
 <circle r={r} stroke={c} strokeWidth="1.6" fill={hub?'#473827':c}/>
 {hub?<text y="6" fontWeight="bold" fontSize="19" fill={c}>{title==='连体形'?'な':title==='连用形'?'に':title[0]}</text>:<circle r="2.6" fill="white"/>}
 {showLabel&&<text className="starName" y={r+21} fontSize={hub||picked?18:narrow?17:15} fontWeight={hub||picked?700:450} fill={picked||hub?c:'#e1edf1'}>{title}</text>}
 </g>
 })}
 </svg>
 <div className="atlasFoot"><span>拖动平移 · 双击聚焦</span><button aria-label="缩小" onClick={()=>zoom(.8)}>−</button><button onClick={reset} title="还原全图">{Math.round(camera.z*100)}%</button><button aria-label="放大" onClick={()=>zoom(1.25)}>＋</button></div>
 </div>
 <div className="atlasInfo"><div><small>{point.kind}　{point.reading}</small><h2>{point.title}</h2>
 <p>{point.desc||point.refs[0]?.meaning}</p><button className="chosen" onClick={()=>open(id)}>查看知识卡 ↗</button></div>
 <div><b>直接关联 · {selected.length}</b>
 {selected.map(e=>{const n=neighbor(id,e);return <div className="linkedPoint" key={n}><button onClick={()=>select(n,true)}>{nodes[n].title}</button><small>{e[2]}</small><p>{e[3]}</p></div>})}</div></div>
 </div>
}
