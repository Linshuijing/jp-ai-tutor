const day=86400000
export function retention(attempts,now,days){
 const a=attempts.filter(x=>x.at<=now).sort((x,y)=>x.at-y.at)
 const last=a.at(-1),tail=a.slice(-3)
 const dates=new Set(a.map(x=>new Date(x.at).toDateString())).size
 const span=last?Math.floor((last.at-a[0].at)/day):0
 const rank=!last?4:last.grade<3||tail.filter(x=>!x.correct).length>=2?0:
  last.due<=now?1:dates>=3&&span>=7&&tail.every(x=>x.grade>=3)?3:2
 function ratio(offset){
  const list=a.filter(x=>x.at>now-(offset+1)*days*day&&x.at<=now-offset*days*day)
  return list.length?list.filter(x=>x.grade>=3).length+'/'+list.length:'—'
 }
 return {total:a.length,dates,span,rank,label:['需巩固','待验证','积累中','稳定','未练习'][rank],recent:ratio(0),previous:ratio(1)}
}
