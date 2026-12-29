// A marked excerpt must match exactly once inside its own sentence.
// Brackets are editorial markup only, never part of the article or its offsets.
export function compileLinks(model, source) {
  const groups = model.sentences.map(()=>[]);
  const ids = new Set();
  for (const block of source.trim().split(/\r?\n\r?\n/)) {
    const [header,marked,labels,rule,pitfall,priority,extra] = block.split(/\r?\n/);
    const [number,kind,pattern,meaning,overflow] = header.split("|");
    const index = Number(number)-1;
    const sentence = model.sentences[index];
    const fail = reason => { throw Error("第 "+number+" 句 "+pattern+"："+reason); };
    if (!sentence || !["呼应","范围","句法","修饰","比较"].includes(kind) ||
        ![pattern,meaning,marked,labels,rule,pitfall].every(x=>x?.trim()) ||
        overflow!==undefined || extra!==undefined) fail("关联字段不完整");
    const text = marked.replace(/[\[\]]/g,"");
    const at = sentence.text.indexOf(text);
    if (at<0 || sentence.text.lastIndexOf(text)!==at) fail("原文不符或定位不唯一");
    const start = sentence.start+at;
    const roles = labels.split("|");
    const matches = [...marked.matchAll(/\[([^\[\]]+)\]/g)];
    if (matches.length<2 || matches.length!==roles.length ||
        /[\[\]]/.test(marked.replace(/\[[^\[\]]+\]/g,""))) fail("关联标记与角色不匹配");
    const parts = matches.map((match,i)=>{
      const partStart = start+match.index-i*2;
      const end = partStart+match[1].length;
      if (!roles[i].trim() || model.full.slice(partStart,end)!==match[1]) fail("成分位置或角色有误");
      return {start:partStart,end,text:match[1],role:roles[i]};
    });
    const id = index+":"+parts.map(p=>p.start+"-"+p.end).join(",");
    if (ids.has(id)) fail("重复关联");
    ids.add(id);
    const link={id,index,kind,pattern,meaning,rule,pitfall,parts,start,end:start+text.length,text};
    if (priority!==undefined) {
      const [tag,name,gloss,positions,rest]=priority.split("|");
      const indices=positions?.split(",").map(Number) ?? [];
      if (tag!=="重点" || !name?.trim() || !gloss?.trim() || rest!==undefined ||
          !indices.length || indices.some((n,i)=>!Number.isInteger(n) || !parts[n-1] || n<=(indices[i-1]??0))) {
        fail("重点语法标记有误");
      }
      link.priority={name,gloss,marks:indices.map(n=>parts[n-1])};
    }
    groups[index].push(link);
  }
  return groups;
}

// Only explicit teaching points are interactive. Context stays in the
// explanation and the saved excerpt, without intercepting ordinary word taps.
export function readingHighlights(groups) {
  return groups.map(group=>group.flatMap(link=>{
    if (!link.priority) return [];
    const {name,gloss,marks}=link.priority;
    return [{...link,pattern:name,gloss,parts:marks}];
  }));
}

export function linksAt(links,start,end) {
  if (start>=end) return [];
  // Prefer the narrower anchor for nested structures. Keep the outer scope accessible.
  function score(link) {
    const contained = link.parts.find(p=>p.start<=start && end<=p.end);
    if (contained) return contained.end-contained.start;
    if (link.start<=start && end<=link.end && link.parts.filter(p=>p.start<end && start<p.end).length>=2)
      return link.end-link.start;
    return Infinity;
  }
  return links.filter(link=>Number.isFinite(score(link))).sort((a,b)=>score(a)-score(b) || (a.end-a.start)-(b.end-b.start));
}

export function linkNote(link) {
  return [link.gloss,link.meaning,link.text,...link.parts.map(p=>p.role+" · "+p.text),link.rule,"易错点 · "+link.pitfall].filter(Boolean).join("\n");
}
