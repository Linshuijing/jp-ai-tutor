import packs from './packs.json' with { type:'json' }
import {compilePacks,annotatedHit} from './packs.mjs'
import { createPipeline } from '../../prototypes/r3/integration/pipeline.mjs'
import { analyze } from '../../prototypes/r3/reading/resolve.mjs'
import { bindUsage, registry } from '../../prototypes/r3/knowledge/registry.mjs'
import { validateAnchor } from '../../prototypes/r2/contracts/validate.mjs'
import { articles } from './articles.mjs'
import sample from '../n2/sample.json' with { type: 'json' }

const names = ['运动与规则','公司通知','眼前的目标','咖啡店明信片','日记','个性','口语与书面语','旅行的变化','图书馆 A','图书馆 B','设计与感动','酒店自助餐']
export const library = [...articles,...Object.keys(sample.materials).sort().map((key,i)=>{
  const rows = sample.materials[key]
  return { title:'N2 · '+key, zh:names[i], rows, translations:rows.map(s=>s.zh),
    snapshot:{articleId:'n2-'+key,articleVersion:'sample-1',materialFamilyId:'n2-'+key.replace(/[AB]$/,''),
      paragraphs:rows.map(s=>s.text),rights:{uses:[],basis:null}} }
})]
const {books, additions} = compilePacks(packs,library,registry)
library.push(...books)
export const book = id => library.find(a=>a.snapshot.articleId===id)
export const entries = [...registry,...additions]
export const usage = id => entries.find(u => u.target.usageId===id)
export const family = id => id[0]
export const groups = { A:'ある',B:'中',C:'かける',D:'そうだ',E:'ように',F:'搭配与补助',G:'ば…ほど',H:'篇章词汇' }
export const ref = a => ({articleId:a.articleId,articleVersion:a.articleVersion,raw:a.raw,expanded:a.expanded})
export const newResolver = () => createPipeline({analyze,bindUsage})
const resolve = newResolver()
export function inspect(article,p,start,end) {
  const snapshot = article.snapshot
  const raw = [{p,start,end,quote:snapshot.paragraphs[p].slice(start,end)}]
  const mark = annotatedHit(article,raw[0])
  if(mark) return mark
  const result = resolve({snapshot,raw})
  // Imported words are local context notes only. Never derive a target from a title.
  const line = article.rows?.[p]
  if (result.status==='refused' && !result.candidates.length && line) {
    const words = line.words.filter(w=>w.entry && w.start-line.start<end && w.end-line.start>start)
    if (words.length===1) {
      const w=words[0]
      const expanded=[{p,start:w.start-line.start,end:w.end-line.start,quote:w.text}]
      validateAnchor(ref({...result,expanded}),snapshot)
      const {text,lemma,pos,reading}=w.entry
      // The imported reading describes the surface, not necessarily the headword.
      const headReading=text===lemma?reading:
        pos==='形容动词' && text===lemma+'な' && reading?.endsWith('な')?reading.slice(0,-1):null
      return {...result,expanded,gloss:w.entry,headReading}
    }
  }
  return result
}
export function confirm(anchor) {
  const a=book(anchor.articleId)
  if (!a || anchor.raw.length!==1) throw Error('来源不可用')
  validateAnchor(ref(anchor),a.snapshot)
  const {p,start,end}=anchor.raw[0]
  return inspect(a,p,start,end)
}

export function context(result) {
  const {p,start,end}=result.raw[0], text=book(result.articleId).snapshot.paragraphs[p]
  const before=text.slice(0,start).search(/[^。！？]*$/u)
  const tail=text.slice(end).search(/[。！？]/u)
  return {text:text.slice(before,tail<0?undefined:end+tail+1),offset:before}
}

// Discover clickable spans from the actual resolver. Never consult exercise labels.
const byArticle=new Map()
export function hints(article) {
  if (byArticle.has(article)) return byArticle.get(article)
  const hits=new Map()
  article.snapshot.paragraphs.forEach((t,p)=>{
    let i=0
    for (const ch of t) {
      if (!/[\s。、！？「」]/u.test(ch)) {
        const result=inspect(article,p,i,i+ch.length)
        if(result.status==='matched'){
          const key=JSON.stringify([result.target.usageId,result.expanded])
          if (!hits.has(key)) hits.set(key,result)
        }
      }
      i+=ch.length
    }
  })
  const list=[...hits.values()]
  byArticle.set(article,list)
  return list
}
export const examples = [...articles,...books].flatMap(hints)
export function example(id) {
  return examples.find(x=>x.target.usageId===id)
}
export const anchorKey = a => JSON.stringify([a.articleId,a.articleVersion,a.expanded.map(x=>[x.p,x.start,x.end])])
