// Offline routing replay, not a language benchmark. Only read this tree's existing sample.
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { pathToFileURL } from "node:url"
import { strict as assert } from "node:assert"
import { resolveSelection } from "./resolver.mjs"

const kinds = {词汇:"word",语法:"grammar",搭配:"phrase",活用:"form"}
// Mirror StudyWorkspace.key. Preserve the original progress key, never promote a
// shared dictionary "standard" ID to a verified usage.
function progressKey(n,nodes) {
  const related = n.related?.length === 1 ? nodes[n.related[0]] : undefined
  return n.progressId ?? "n2:" + (related?.title === n.title ? n.related[0] : n.id)
}
function loadSample() {
  const file = readFileSync(new URL("../../../src/n2/sample.json",import.meta.url))
  const {materials,nodes} = JSON.parse(file)
  const hash = createHash("sha256").update(file).digest("hex")
  const rows = []
  for (const [k,sentences] of Object.entries(materials)) {
    // This snapshot has one contiguous paragraph per material. Reject drift instead of guessing offsets.
    const text = sentences.map(s=>s.text).join("")
    const ref = {articleId:"n2-"+k,articleVersion:"sha256:"+hash}
    const snapshot = {...ref,paragraphs:[text],materialFamilyId:"n2-"+k,rights:{uses:[],basis:null}}
    const segment = ({start,end}) => ({p:0,start,end,quote:text.slice(start,end)})
    let offset = 0
    for (const [i,s] of sentences.entries()) {
      assert.equal(s.p,0)
      assert.equal(s.start,offset)
      assert.equal(segment(s).quote,s.text)
      offset = s.end
      const key = k+"/S"+(i+1)
      const sentence = {kind:"sentence",label:key,occurrenceId:key,scope:[segment(s)]}
      const items = Object.values(nodes).flatMap(n => n.refs.filter(r=>r.k===k && r.i===i).map(r=>{
        assert(r.start >= s.start && r.end <= s.end && r.end > r.start)
        return {
          occurrenceId:[key,n.id,r.start,r.end].join("/"),label:n.title,kind:kinds[n.kind],
          scope:[segment(r)],
          legacyAlias:{namespace:"n2-progress",legacyKey:progressKey(n,nodes),
            mappingVersion:1,state:"pending",candidates:[]}
        }
      }))
      rows.push({key,snapshot,ref,segment,items,sentence,data:{...ref,occurrences:[sentence,...items]}})
    }
    assert.equal(offset,text.length)
  }
  return {hash,rows}
}

// Reproduce StudyWorkspace.select, including the stable order of tied references.
function old(items,x) {
  const exact = ([a]) => Number(a.start===x.start && a.end===x.end)
  const width = ([a]) => a.end-a.start
  return items.filter(({scope:[a]})=>a.start<x.end && a.end>x.start)
    .sort((a,b)=>exact(b.scope)-exact(a.scope)||width(a.scope)-width(b.scope))[0]
}

export function replay() {
  const {hash,rows} = loadSample()
  const counts = {}, failures = []
  let reverseChanges = 0, shortMark
  function run(name,kind,left=0,right=0) {
    const count = {total:0,old:0,original80:0,grammar80:0,grammar60:0}
    for (const row of rows) {
      const targets = row.data.occurrences.filter(x=>x.kind===kind)
      for (const target of targets) {
        const [span] = target.scope
        if (span.end-span.start <= left+right) continue
        const x = row.segment({start:span.start+left,end:span.end-right})
        count.total++
        const before = old(row.items,x)
        if (before === target) count.old++
        if (name==="word" && old([...row.items].reverse(),x)!==before) reverseChanges++
        const report = {name,occurrenceId:target.occurrenceId,old:before?.label}
        for (const [key,mode,threshold] of [
          ["original80","original",.8],["grammar80","grammar",.8],["grammar60","grammar",.6]
        ]) {
          const result = resolveSelection(row.snapshot,row.data,{...row.ref,raw:[x],mode,threshold})
          assert(!["invalid","stale"].includes(result.status))
          if (result.primary?.occurrenceId===target.occurrenceId) count[key]++
          else report[key] = result.primary?.label ?? result.status
          if (name==="word" && row.key==="69B/S1" && x.quote==="そうだ" && key==="grammar80") {
            shortMark = {label:result.primary?.label,kind:result.primary?.kind,
              legacyKey:result.primary?.legacyAlias.legacyKey,
              grammarReason:result.candidates.find(c=>c.kind==="grammar")?.reason}
          }
        }
        if (report.original80 || report.grammar80 || report.grammar60) failures.push(report)
      }
    }
    counts[name] = count
  }
  run("sentence","sentence")
  run("word","word")
  run("wordLeft","word",1)
  run("phrase","phrase")
  run("grammar","grammar")
  run("left","grammar",1)
  run("right","grammar",0,1)
  run("both","grammar",1,1)
  return {hash,counts,reverseChanges,shortMark,failures}
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {hash,counts,reverseChanges,shortMark,failures} = replay()
  console.log("N2 annotated reference recovery only, SHA-256",hash)
  console.table(counts)
  console.log({reverseChanges,shortMark})
  if (process.argv.includes("--failures")) console.log(JSON.stringify(failures,null,2))
}
