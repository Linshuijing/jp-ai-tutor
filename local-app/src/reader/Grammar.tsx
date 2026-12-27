import { Fragment } from "react";
import type { GrammarLink } from "../../shared/grammar-links.mjs";
import type { Span } from "../../shared/reader.mjs";

// The selected anchors are disjoint. Intersections with word and underline
// boundaries are rendered as fragments; no separators enter the source text.
export function MarkedText({span, links, active, lines=[]}:{
  span:Span; links:GrammarLink[]; active?:GrammarLink; lines?:Span[];
}) {
  const overlaps=(p:Span)=>p.end>span.start && p.start<span.end;
  const anchors=links.flatMap(link=>link.parts.filter(overlaps)
    .map(part=>({link,part})));
  const under=lines.filter(overlaps);
  if (!anchors.length && !under.length) return <>{span.text}</>;
  const cuts=new Set([span.start,span.end]);
  for(const p of [...under,...anchors.map(a=>a.part)]) {
    cuts.add(Math.max(p.start,span.start));
    cuts.add(Math.min(p.end,span.end));
  }
  const boundaries=[...cuts].sort((a,b)=>a-b);
  return <>{boundaries.slice(1).map((end,j)=>{
    const start=boundaries[j];
    const here=anchors.filter(a=>a.part.start<=start && a.part.end>=end);
    const anchor=here.find(a=>a.link===active)??here[0];
    const text=span.text.slice(start-span.start,end-span.start);
    const content=under.some(p=>p.start<=start && p.end>=end)
      ? <u className="orig-underline">{text}</u> : text;
    if (!anchor) return <Fragment key={start}>{content}</Fragment>;
    const isActive=active===anchor.link;
    return <span key={start} data-link={anchor.link.id}
      className={isActive?"zd-anchor selected":"zd-anchor"}
      title={anchor.link.pattern}>{content}</span>;
  })}</>;
}

export function GrammarPanel({links,active,onPick}:{
  links:GrammarLink[]; active:GrammarLink; onPick:(link:GrammarLink)=>void;
}) {
  return <section className="zd-grammar" key={active.id}>
    <h2 lang="ja">{active.pattern}</h2>
    <p className="zd-gloss">{active.gloss}</p>
    <div className="zd-excerpt" lang="ja"><MarkedText span={active} links={[active]} active={active}/></div>
    <p>{active.meaning}</p>
    <details><summary>用法与易错点</summary><p>{active.rule}</p><p>{active.pitfall}</p></details>
    {links.filter(l=>l!==active).map(l=><button className="zd-related" key={l.id} onClick={()=>onPick(l)}>
      {l.pattern===active.pattern ? "看本句另一处用法" : "本句还有 "+l.pattern} <span>→</span>
    </button>)}
  </section>;
}
