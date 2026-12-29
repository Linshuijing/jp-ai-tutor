// Offsets always refer to the exam text, including the two LF between paragraphs.
const uses = {
  去向:"动作的目的地", 所在:"所在的位置", 对象:"动作或感受指向的对象", 方向:"朝向",
  时间:"动作发生的时间", 范围:"限定讨论的范围", 比较:"比较的基准", 到达:"到达的地点",
  目标:"嵌入的目标", 委托:"接受委托的人", 依赖:"所依靠的对象", 中顿:"判断助动词だ的连接形式",
  场所:"事情发生的场所或环境", 手段:"凭借的工具或手段", 状态:"处于这种情形", 独立:"表示亲自做",
  引用:"引出想法的内容", 并列:"连接并列的名词", 先后:"在……之后", 主动:"从自身出发",
  起点:"离开的起点", 原因:"因为……", 感叹:"与なんと呼应，表示感叹", 推测:"大概……吧",
  铺垫:"承接背景，引出下文", 主语:"定语从句中标记主语，相当于が"
};

export function compileReader(paragraphs, source, terms) {
  const dict = new Map();
  let pos = "";
  for (const line of terms.trim().split(/\r?\n/)) {
    if (line.startsWith("#")) { pos = line.slice(1); continue; }
    const [forms, reading, meaning, base, ...note] = line.split(" ");
    const [text,...parts] = forms.split("/");
    const lemma = base || text;
    if (!pos || !reading || !meaning || dict.has(text)) throw Error("词条格式或重复：" + line);
    dict.set(text,{text, reading, meaning, lemma, pos, parts, note:note.join(" ")});
  }
  for (const {text,parts} of dict.values()) {
    for (const part of parts) {
      if (!dict.has(part) || !text.includes(part) || part===text || text.indexOf(part)!==text.lastIndexOf(part))
        throw Error("内部形式缺失或有歧义：" + text + "/" + part);
    }
  }
  const full = paragraphs.join("\n\n");
  let offset = 0, p = 0;
  const sentences = source.trim().split(/\r?\n\r?\n/).map((block, index) => {
    const [zh, structure, line, extra] = block.split(/\r?\n/);
    if (!zh || !structure || !line || extra != null) throw Error("句子格式错误 " + (index+1));
    if (full.startsWith("\n\n",offset)) { offset += 2; p++; }
    const start = offset;
    const chunks = line.split("|").map(pair => {
      const [jp, gloss] = pair.split(":");
      if (!gloss) throw Error("缺少语块说明 " + jp);
      const base = offset;
      const words = jp.split(" ").map(token => {
        const [raw, use] = token.split("@");
        const text = raw.replaceAll("_"," ");
        const entry = dict.get(text);
        if (!text || (!entry && !/^(?:[、。「」（）]|——| = )$/.test(text)) || (use && !uses[use])) throw Error("缺失词条或用法：" + token);
        if (!full.startsWith(text,offset)) throw Error("原文不符 " + offset + " " + text);
        const start = offset;
        offset += text.length;
        return {text,start,end:offset,entry:use ? {...entry,meaning:uses[use],pos:use==="中顿"?"助动词":entry.pos} : entry};
      });
      return {words,gloss,start:base,end:offset,text:full.slice(base,offset)};
    });
    const text = full.slice(start,offset);
    if (!/^[^。]+。$/.test(text)) throw Error("句界错误 " + text);
    const words = chunks.flatMap(c=>c.words);
    // Only bind a multiword expression at attested word boundaries.
    const phrases = [];
    for (let i=0;i<words.length;i++) {
      for (let j=i+1;j<words.length && words[j].end-words[i].start<=32;j++) {
        const entry = dict.get(full.slice(words[i].start,words[j].end));
        if (entry && ["固定搭配","语法"].includes(entry.pos))
          phrases.push({text:entry.text,start:words[i].start,end:words[j].end,entry});
      }
    }
    const parts = words.flatMap(w=>(w.entry?.parts ?? []).map(form=>{
      const start = w.start+w.text.indexOf(form);
      let entry = dict.get(form);
      if (form==="ない") entry={...entry,pos:"助动词",lemma:"ない",meaning:"表示否定"};
      if (form==="と") entry={...entry,meaning:"一……就……，提示反复出现的结果"};
      return {start,end:start+form.length,text:form,entry};
    }));
    return {zh,structure,chunks,text,start,end:offset,index,p,words,phrases,parts};
  });
  if (offset!==full.length) throw Error("标注不完整");
  return {sentences,dict,full};
}

export function inspectRange(model,start,end) {
  const {sentences} = model;
  if(start<0 || end>model.full.length || end<=start) return null;
  const hit = x=>x.start < end && x.end > start;
  const sentence = sentences.find(hit);
  if (!sentence) return null;
  const words = sentence.words.filter(w=>w.entry && hit(w));
  const phrase = sentence.phrases.find(w=>w.start<=start && w.end>=end);
  const exact = words.find(w=>w.start===start && w.end===end);
  const part = sentence.parts.find(w=>w.start===start && w.end===end);
  const word = end>sentence.end ? null : exact ?? part ?? phrase ?? (words.length===1 ? words[0] : null);
  const related = part ? words[0] : phrase && phrase!==word ? phrase : null;
  return {sentence,word,related};
}
