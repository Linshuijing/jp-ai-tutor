import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {buildSync} from "esbuild";
import {fileURLToPath} from "node:url";
import {demo,trials} from "./lessons.mjs";
import {parseAnswer} from "./parse.mjs";
import {makePrompt} from "./prompt.mjs";

const path=name=>new URL(name,import.meta.url);
const dir=path("../../../docs/reader-kit/");
const read=name=>readFileSync(new URL(name,dir),"utf8").replace(/\r\n/g,"\n").trim();
const save=(name,text)=>writeFileSync(new URL(name,dir),text+"\n");
const rules=read("给AI的标注标准.txt"),example=read("示范答案.txt");
const sample=parseAnswer(demo.text,example);
mkdirSync(new URL("试标任务/",dir),{recursive:true});
for(const [i,t] of trials.entries()){
  save("试标任务/0"+(i+1)+"-"+t.title+".txt",makePrompt(rules,example,t));
}
save("示范原文.txt",demo.text);
const bundle=buildSync({
  entryPoints:[fileURLToPath(path("ui.mjs"))],bundle:true,write:false,format:"iife",
  charset:"utf8",define:{KIT:JSON.stringify({rules,example,demo,trials})}
}).outputFiles[0].text;
const html=readFileSync(path("page.html"),"utf8").replace("/*BUNDLE*/",()=>bundle.replace(/<\/script/gi,"<\\/script"));
save("知読标注工作台.html",html);
console.log("离线工作台与 "+trials.length+" 份任务已生成，示范 "+sample.wordCount+" 处词语。");
