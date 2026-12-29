import {useMotion} from "../fuji/Journey"
import {useState} from "react"
import {account,profile,errorText} from "./store"

export function defaultTarget(){
 return account?.target || localStorage.getItem("study.guest.target") || "N2"
}

export function Settings({postgraduate,change}:{postgraduate:boolean;change:(target:string)=>void}){
 const motion=useMotion()
 const [target,choose]=useState(()=>postgraduate?"203":defaultTarget()==="203"?"N2":defaultTarget())
 const [busy,wait]=useState(false)
 const [error,fail]=useState("")
 async function save(){
  wait(true)
  try{
   if(account) await profile(account.nickname,target)
   else localStorage.setItem("study.guest.target",target)
   change(target)
  }catch(e){fail(errorText(e));wait(false)}
 }
 return <section className="preferences">
  <h1>设置</h1><h2>学习方向</h2>
  <p>选择默认首页和学习材料。知识库、笔记和复习在两个方向都可以使用。</p>
  <label>备考目标<select value={target} disabled={busy} onChange={e=>choose(e.target.value)}>
   {["N1","N2","N3","N4","N5","203"].map(v=><option value={v} key={v}>{v==="203"?"考研日语 203":"JLPT "+v}</option>)}
  </select></label>
  <p>{account?"设置随账号保存。":"游客设置保存在本浏览器。"}切换方向会保留学习记录。</p>
  <label>页面动效<input type="checkbox" checked={!motion.still} disabled={motion.reduce} onChange={motion.toggle}/>{motion.reduce?"跟随系统":"仅本机"}</label>
  <button disabled={busy} onClick={save}>{busy?"保存中…":"保存并返回首页"}</button>
  {error&&<p role="alert">{error}</p>}
 </section>
}

