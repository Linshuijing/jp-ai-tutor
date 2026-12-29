// Match in normalized text only. Never use normalized indexes for the article.
const flat = s => s.normalize("NFKC").replace(/[\s《》]/g, "");
const marker = /\(注(\d{0,2})\)/g;

export function sourceRestorer(scan, markdown, changes) {
  const pages = Object.entries(scan.pages).map(([page,text]) => [page,flat(text)]);
  const old = flat(markdown || "");
  const labels = new Map();
  for (const [page,text] of pages) {
    for (const m of text.matchAll(marker)) {
      const at = m.index + m[0].length;
      const anchor = text.slice(at, at + 8);
      if (anchor.length < 8) continue;
      const prefix = text.slice(Math.max(0,m.index-5), m.index);
      const candidates = labels.get(anchor) || [];
      candidates.push({page, prefix, label:"（注"+m[1]+"）", raw:m[0]});
      labels.set(anchor, candidates);
    }
  }
  function restore(line,number) {
    if (line.startsWith("|")) return line;
    let result = line;
    const normalized = flat(line);
    if (normalized.length < 8) return line;
    const inserts = [];
    for (let j=0;j<=normalized.length-8;j++) {
      const key = normalized.slice(j,j+8);
      const matches = labels.get(key);
      if (!matches) continue;
      const before = normalized.slice(0,j);
      if (/\(注\d*\)$/.test(before)) continue;
      const definition = !j && /^[^:]{1,28}:/.test(normalized);
      const candidates = matches.filter(m=>definition || (m.prefix.length===5 && before.endsWith(m.prefix)));
      if (candidates.length!==1) continue;
      const m = candidates[0];
      // Never create a second marker for the same annotation within a paragraph.
      if (normalized.includes(m.raw) || inserts.some(x=>x.label===m.label)) continue;
      let at = j;
      if (normalized !== line) {
        at = 0;
        while (at<line.length && flat(line.slice(0,at)).length<j) at++;
        while (line[at]==="》" || /\s/.test(line[at]||"")) at++;
      }
      if (flat(line.slice(at)).startsWith(key)) inserts.push({...m, at});
    }
    for (const m of inserts.reverse()) {
      result = result.slice(0,m.at)+m.label+result.slice(m.at);
      changes.push({number, page:+m.page, before:line.slice(m.at,m.at+12),
        after:m.label+line.slice(m.at,m.at+12),reason:"scan: omitted note marker"});
    }
    return result;
  }
  // Collapse a duplicated kana run only when both underlying sources support the change.
  function dedupe(line, number) {
    return line.replace(/([ぁ-ん]{1,5})\1/g,(before,after,offset)=>{
      const left = flat(line.slice(0,offset)).slice(-5);
      const right = flat(line.slice(offset+before.length)).slice(0,5);
      if(left.length+right.length<7) return before;
      const context=left+after+right;
      const page=pages.find(([,s])=>s.includes(context));
      if (!page || !old.includes(context) || pages.some(([,s])=>s.includes(left+before+right))) return before;
      changes.push({number, page:+page[0], before:left+before+right, after:context,
        reason:"scan + markdown: duplicated kana"});
      return after;
    });
  }
  return {restore, dedupe};
}
