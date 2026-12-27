import { validateAnchor } from "../../r2/contracts/validate.mjs"
import { lexical } from "./words.mjs"
import { constructions } from "./grammar.mjs"

const refused = () => ({status:"refused",candidates:[]})
const overlaps = (a,b) => a.start < b.end && b.start < a.end

// The input contains only a snapshot and selected source text. Never use material
// IDs, exercise labels, expected answers, or caller-supplied linguistic features.
export function analyze(input) {
  const {snapshot,raw} = input ?? {}
  const ref = {articleId:snapshot?.articleId,articleVersion:snapshot?.articleVersion}
  try {
    validateAnchor({...ref,raw,expanded:raw},snapshot)
  } catch {
    return refused()
  }
  // None of these seven constructions continues across a paragraph or sentence.
  const p = raw[0].p
  if (raw.some(x=>x.p!==p)) return refused()
  const paragraph = snapshot.paragraphs[p]
  const first = raw[0].start, last = raw.at(-1).end
  const boundary = /[。！？!?]/u
  if (boundary.test(paragraph.slice(first,last-1))) return refused()
  let start=first, end=last
  while (start && !boundary.test(paragraph[start-1])) start--
  if (boundary.test(paragraph[end-1])) end--
  else while (end<paragraph.length && !boundary.test(paragraph[end])) end++
  const text = paragraph.slice(start,end)
  const span = (a,b) => ({p,start:start+a,end:start+b,quote:text.slice(a,b)})
  const candidates = []
  function add({lemma,reading,pos,construction,range,marks=[],scope=range,trigger,signal,split=false}) {
    // A supporting noun can complete a verb selection without owning noun-only taps.
    if (trigger && !raw.some(x=>overlaps(x,span(...trigger)))) return
    const markers = marks.map(([a,b])=>span(a,b))
    const expanded = split ? markers.map(x=>({...x})) : [span(...range)]
    if (!raw.every(x=>expanded.some(y=>overlaps(x,y)))) return
    const c = {lemma,pos,expanded,markers,scope:[span(...scope)],signals:[signal]}
    if (reading) c.reading=reading
    if (construction) c.construction=construction
    candidates.push(c)
  }
  lexical(text,add)
  constructions(text,add)
  if (!candidates.length) return refused()
  // 引いて includes a boundary て, but is wholly covered only by the collocation.
  // Just て is genuinely shared and must keep both analyses.
  const full = candidates.filter(c=>raw.every(x=>c.expanded.some(y=>
    y.start<=x.start && x.end<=y.end)))
  const visible = full.length ? full : candidates
  visible.sort((a,b)=>a.expanded[0].start-b.expanded[0].start)
  return {status:visible.length===1 ? "matched" : "ambiguous",candidates:visible}
}
