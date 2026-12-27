// Scope: reviewed lemma classes in the N2 sample only.
export function inflect(t:string,pos:string):Record<string,string>{
 const b=t.slice(0,-1)
 if(pos==='形二')return {'修饰名词':t==='同じ'?t:t+'な','连用':t+'に','普通体':t+'だ','否定':t+'ではない','过去':t+'だった','过去否定':t+'ではなかった','条件':t+'なら'}
 if(pos==='形容词'&&t.endsWith('い')){
 const s=t==='いい'?'よ':b
 return {'连用':s+'く','连接':s+'くて','过去':s+'かった','否定':s+'くない','过去否定':s+'くなかった','条件':s+'ければ'}
 }
 if(pos!=='动词')return {}
 const forms=(a:string,m:string,c:string,p:string,h:string)=>({'辞书形':t,'ます形':m,'て形':c,'た形':p,'ない形':a,'ば形':h,'过去否定':a.slice(0,-1)+'かった','礼貌过去':m.slice(0,-1)+'した','礼貌否定':m.slice(0,-1)+'せん','礼貌过去否定':m.slice(0,-1)+'せんでした'})
 if(t==='くる')return forms('こない','きます','きて','きた','くれば')
 if(t.endsWith('する')){
 let s=t.slice(0,-2)
 return forms(s+'しない',s+'します',s+'して',s+'した',s+'すれば')
 }
 if('生きる 迎える 比べる いる 成し遂げる 見つける できる あわせる 書き続ける 訪れる 考える 生まれる 感じる 求める 生じる ありえる 怒らせる 切れる 加える 見る 食べる なり得る 抑える 伝える 出掛ける とらえる 束ねる 覚える 育てる あり得る 湧き出る 応える そろえる 言える 増える 借りる 与える'.split(' ').includes(t))
 return forms(b+'ない',b+'ます',b+'て',b+'た',b+'れば')
 const i='うくぐすつぬぶむる'.indexOf(t.slice(-1))
 if(i<0)return {}
 const te=b+(['いく','行く'].includes(t)?'って':['って','いて','いで','して','って','んで','んで','んで','って'][i])
 return forms(t==='ある'?'ない':b+'わかがさたなばまら'[i]+'ない',b+(t.endsWith('くださる')?'い':'いきぎしちにびみり'[i])+'ます',te,te.slice(0,-1)+(te.endsWith('で')?'だ':'た'),b+'えけげせてねべめれ'[i]+'ば')
}


