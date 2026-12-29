import { DatabaseSync } from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {existsSync} from 'node:fs'

// Keep raw sources and editorial decisions outside the web root.
const path=fileURLToPath(new URL('../../local-data/n2-demo/standard-v1.sqlite3',import.meta.url))
let dictionary
export function loadDictionary(){
 if(dictionary)return dictionary
 if(!existsSync(path))return null
 const db=new DatabaseSync(path,{readOnly:true})
 try{
  dictionary=db.prepare('SELECT fields,sources FROM cards ORDER BY rowid').all().map(row=>{
   const c=JSON.parse(row.fields),src=JSON.parse(row.sources)
   const word=c.kind==='词汇'
   const gloss=word?(c.senses.length?c.senses:src.filter(x=>x[0]===2).map(x=>x[3])):src.map(x=>[x[1],x[2],x[3]].filter(Boolean).join('　'))
   return {id:c.uid,title:c.title,kind:c.kind,reading:c.reads?.join(' / ')||'',pos:c.pos?.join(' / ')||'',gloss,
    related:c.refs,warning:c.reason,examples:c.examples.slice(0,3).map(x=>Array.isArray(x)?x.join('　'):x),
    origin:[...new Set(src.map(x=>['项目词库','日中整合词库','OpenJLPT','JLPT Grammar Cards','OpenJLPT'][word?x[0]:x[6]]))].join(' · ')||'精读样本'}
  })
  return dictionary
 }finally{db.close()}
}
