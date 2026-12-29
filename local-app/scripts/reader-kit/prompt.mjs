import {splitArticle} from "./parse.mjs";
export function makePrompt(rules,example,lesson,first=1,last=Infinity){
  const rows=splitArticle(lesson.text).sentences;
  const stop=Math.min(rows.length,last);
  if(!Number.isInteger(first)||first<1||first>stop) throw Error("请检查句号编号。");
  return [rules.trim(),"【格式示例，仅参考，不要输出】",example.trim(),
    "【本次原文】"+lesson.title+"　只输出 S"+first+" 至 S"+stop+"，不要重新编号。",
    ...rows.map(s=>"S"+(s.index+1)+(s.index+1<first||s.index+1>stop?"（只读上下文）":"")+"　"+s.text),
    "请只交付以上指定范围的标注。"].join("\n");
}
