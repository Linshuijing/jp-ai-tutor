const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)]
const paths={
book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
shelf:'M4 4v16M8 4v16m4-14v14m3-16 5 15',
home:'m3 10 9-7 9 7v10H3Zm6 10v-7h6v7',
note:'M18 12v8H4V5h9m-3 9 1-4 8-8 3 3-8 8Z',
clock:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
quiz:'M6 4h13v16H5V4Zm3 6 2 2 4-4m-6 8h6',
right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',arrow:'M3 12h17m-6-6 6 6-6 6',
mark:'M5 3h14v18l-7-5-7 5Z',down:'m6 9 6 6 6-6',x:'m6 6 12 12M6 18 18 6',check:'m4 12 5 5L20 6',menu:'M3 6h18M3 12h18M3 18h18',
expand:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',shrink:'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5',
type:'M2 18 8 5l6 13M4 14h8m4-4q6-3 6 2v6m0-5q-8-1-5 4 2 2 5-1',panel:'M3 4h18v16H3ZM9 4v16',
file:'M5 3h9l5 5v13H5Zm9 0v6h5M9 13h6m-6 4h5',
plus:'M5 12h14m-7-7v14',minus:'M5 12h14',calendar:'M3 5h18v16H3ZM7 3v4m10-4v4M3 10h18',list:'M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1',up:'M5 19 19 5H6m13 0v13'}
const icon=(n,w=18)=>`<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[n]}"/></svg>`
const btn=(action,inside,cl='',label='',extra='')=>`<button data-act="${action}" class="${cl}" ${label?'aria-label="'+label+'" title="'+label+'"':''} ${extra}>${inside}</button>`
const ico=(a,i,l)=>btn(a,icon(i,19),'ico',l)
const names={A:'静かな書斎',B:'精密な余白',C:'文芸雑誌'},cn={A:'书房',B:'工作台',C:'杂志'}
const desc={A:'页边笺',B:'对齐线',C:'段落引线'},panes=['学习首页','日语精读','语法解析','字体与色彩']
const intro={A:['让文章像摊在桌上的书，窗景只在首页出现。页边的一小段松绿线指向上次读到的段落，点开语法时，批注边线指向原句。','适合连续阅读。宽屏能同时看到原文和短注，平板和手机改用底部面板。窄边注不适合放很长的解释。'],B:['把找文章、读原文、核对用法分配给三个位置。左栏定位篇目，中央段号维持阅读坐标，右栏按选择更新。','适合高频查词和跨篇比较。常驻索引会占用横向空间，专注模式可以收起它。'],C:['目录页用插画和标题建立篇目记忆。进入正文后，标题退到边栏。注解就写在原段下面，视线不必横跨屏幕。','适合逐段细读。展开注解时当前句不动，后文会向下移动。多次查词时，节奏比固定侧栏慢。']}
let [d,p]=location.hash.slice(1).split('/');if(!names[d])d='A';p=+p||0
let plain=location.search.includes('clean'),n=0,mode=1,size=0,focus=false,idx=2,sel='',toast,chosenFont='',lastEl=null
let saved=new Set(),finished=new Set(),section=0
const art=()=>texts[n], num=x=>String(x).padStart(2,'0')
const navs=['首页','精读','知识库','笔记','复习','练习'],icons=['home','book','shelf','note','clock','quiz']
const words=['見上げる','そうだ','残り','～ば～ほど','受付','～ことに','借りる','夕方'], senses=['抬头看','传闻','剩余部分','越……越……','接待处','令人……的是','借用','傍晚']
function logo(){return btn('home',`<svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true"><path d="M3 8q9-1 15 4 6-5 15-4v21q-9-1-15 3-6-4-15-3zM18 12v20" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M23 5 29 3v17l-3-1.7-3 3.7Z" fill="currentColor"/><path d="M7 14q4 0 7 2m-7 3q4 0 7 2" stroke="currentColor" stroke-width="1.5"/></svg><b lang="ja">知読</b><span>Chidoku</span>`,'logo','知読首页')}
function nav(){return `<nav aria-label="主导航">${navs.map((s,i)=>btn('nav'+i,(d==='B'?icon(icons[i]):'')+s+(d==='B'&&i===4?'<small>8</small>':''),i===(p?1:0)?'on':'')).join('')}</nav>`}
function head(){if(d==="C")return `<header>${logo()}<span class="date">12 月 29 日　周二</span><div class="indexnav">${btn("home","首页",p?"":"on")}${btn("nav1","精读",p?"on":"")}${btn("menu",icon("menu",17)+"目录","indexmenu")}</div></header>`;return `<header>${logo()}${nav()}<span class="date">${icon('calendar',16)}12 月 29 日　周二</span>${ico('menu','menu','导航')}</header>`}
function side(){return `<aside class="side">${logo()}${nav()}<div class="sidetitle">原创短文</div>${texts.map((a,i)=>btn('open'+i,icon('file',16)+'<span lang="ja">'+a.title+'</span>',i===n&&p?'on':'')).join('')}<div class="local">${icon('check',15)}本地预览</div></aside>`}
function preview(){const seg=(a,t,on)=>btn(a,t,on?'on':'','','aria-pressed="'+on+'"')
$('#preview').innerHTML=plain?'':`<div class="bar"><strong>知読　/　设计对照</strong><div>${Object.keys(names).map(x=>seg('theme'+x,x+' <span>'+cn[x]+'</span>',d===x)).join('')}</div><div>${['首页','精读','解析','样板'].map((x,i)=>seg('page'+i,x,p===i)).join('')}</div>${ico('hide','expand','隐藏对照栏，按数字 0 恢复')}</div>`}
const meta=()=>`<span class="meta">知読原创<i></i>${art().jp.join('').length} 字<i></i>全 4 段</span>`
const progress=()=>`<span class="progress" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`
const reading=()=>btn('open0','继续精读'+icon('arrow',19),'primary')
function resume(){return `<div class="resume"><div class="eyebrow">${icon('mark',16)}上次读到第 3 段</div><h1 lang="ja">雨の図書室</h1>${meta()}<p lang="ja">不思議なことに、読めば読むほど、<br>雨の音が遠くなる。</p><div class="inline">${reading()}${d==='B'?progress():''}</div></div>`}
const dates=['昨天','12 月 26 日','12 月 24 日']
function cover(i){return `<svg class="cover" viewBox="0 0 38 48" aria-hidden="true"><rect width="38" height="48" rx="2" fill="${['','#d3dcd8','#eadbc3','#d8dce4'][i]}"/><path d="M4 0v48" stroke="#000" opacity=".13"/><g transform="translate(2 0)" fill="none" stroke="${['','#496a61','#825d40','#465975'][i]}" stroke-width="1.2" stroke-linejoin="round">${['','<path d="M5 13h24v21H5zM5 26l7-6 7 7 4-4 6 6M5 30h24"/><circle cx="22" cy="18" r="2"/>','<path d="m7 18 19-9M5 18h24v15H5zM8 21h18M9 25v5m3-5v5m3-5v5"/><circle cx="23" cy="27" r="2.5"/>','<path d="M6 20q1 10 9 11v2h6v-2q8-3 8-11M6 20q10 3 23 0-12-3-23 0ZM10 27q6 2 16 0"/>'][i]}</g></svg>`}
function recent(){return `<section class="recent"><h2>最近阅读</h2>${texts.slice(1).map((a,i)=>btn('open'+(i+1),`${d==='A'?cover(i+1):d==='B'?icon('file'):'<em>'+num(i+2)+'</em>'}<span lang="ja">${a.title}</span><small>${a.cn}</small><time>${dates[i]}</time>${icon('right',15)}`,'row')).join('')}</section>`}
function review(){return `<section class="due"><h2>今日复习</h2><div class="count"><strong>8</strong> 项到期</div><div class="split"><span>词汇　5</span><span>语法　3</span></div>${btn('nav4','查看复习'+icon('arrow'),'reviewbtn')}</section>`}
function queue(){return `<div class="queue">${words.map((w,i)=>btn('q'+i,`<span lang="ja">${w}</span><small>${[1,3,5].includes(i)?'语法':'词汇'}</small>${icon('right',14)}`,'row')).join('')}</div>`}
function home(){
if(d==='B')return `${side()}<main class="work"><div class="workhead">${ico('menu','menu','导航')}学习首页<span>12 月 29 日　周二</span></div><div class="desk"><div><h2>继续学习</h2><div class="lead">${resume()}<div class="spine">${Array.from({length:4},(_,i)=>btn('jump'+i,`<b>${num(i+1)}</b><span lang="ja">${texts[0].jp[i].split('。')[0]}。</span>${i===2?icon('mark',16):''}`,i===2?'on':'')).join('')}</div></div>${recent()}</div><section class="tasks"><h2>今日复习 <small>8 项到期</small></h2><div class="split"><span>词汇　5</span><span>语法　3</span></div>${queue()}${btn('nav4','查看复习'+icon('arrow'),'reviewbtn')}</section></div></main>`
return `${head()}<main class="landing"><div class="lead">${resume()}<img class="art" alt="${d==='A'?'雨天图书室的窗边，书翻开在桌上':'窗外落雨，一位读者正在图书室读书'}" src="${d==='A'?'study':'journal'}.png"></div><div class="shelf">${recent()}${review()}</div></main>`}
const grammar='読めば読むほど'
const examples=[
['降りそうだった','ふりそうだった','～そうだ','看起来快要下雨了','这里根据眼前的天空推测即将发生的事。「降る」变成「降り」，接「そうだ」。'],
['続くそうだ','つづくそうだ','～そうだ','听说会持续','前面的「天気予報によると」说明消息来源。「続く」用普通形，表示转述。'],
[grammar,'よめば よむほど','～ば～ほど','越读，雨声就越远。','「読む」的假定形「読め」接「ば」，再用原形「読む」接「ほど」。前后重复同一个动词，表示两种变化相互关联。'],
['悪くない','わるくない','悪い','也不错','「悪い」去掉词尾「い」，接「くない」。这里用否定的形式表达肯定的评价。']]
const phrases=[['図書室','降りそうだった'],['によると','続くそうだ'],[grammar,'気がつくと'],['借りた','悪くない']]
function defs(i){return (art().notes?.[i]||'').split('|').map(x=>x.split(' ')).filter(a=>a[0])}
function choices(i){return n?defs(i).slice(0,3).map(a=>a[0]):phrases[i]}
function info(){if(!n&&sel===examples[idx][0])return examples[idx]
const t=defs(idx).find(x=>x[0]===sel)
return t?[t[0],t[1],t[3]&&t[3]!=='-'?t[3]:t[0],t[2],t[4]||'词汇']:[sel,'','','暂无该选区的本地注释','可以对照本段译文，或选择带下划线的表达。']}
function toolbar(){return `<div class="tools">${ico('menu','menu','导航')}${d==='B'?ico('home','left','返回首页'):''}${btn('pick',`<span>原创短文</span>${icon('down',15)}`,'pick')}<div class="modes">${['原文','精读','双语'].map((a,i)=>btn('mode'+i,a,i===mode?'on':'','','aria-pressed="'+(i===mode)+'"')).join('')}</div><div class="controls">${ico('type','type','文字设置')}${ico('focus',focus?'shrink':'expand',focus?'退出专注':'专注阅读')}</div></div>`}
function passage(line,i){
let html='',at=0,targets=choices(i)
if(idx===i&&sel)targets=[sel,...targets.filter(x=>!sel.includes(x)&&!x.includes(sel))]
while(at<line.length){
let w=targets.find(t=>line.startsWith(t,at))
if(!w||!mode){html+=line[at++];continue}
const marked=sel===w&&i===idx
html+=`<span tabindex="0" role="button" data-word="${w}" class="term ${marked?'active':''} ${w===grammar?'linked':''}">${marked&&w===grammar?'<span>読め<b>ば</b></span><span>読む<b>ほど</b></span>':w}</span>`
at+=w.length
}return html}
function note(){if(!sel)return ''
const [title,phon,form,meaning,body]=info(),full=title===grammar,yes=saved.has(title)
return `<aside class="note" aria-label="选区解析"><div class="notehead">${icon(full?'book':'mark',16)}${full?'语法解析':'划词释义'}<small>第 ${idx+1} 段</small>${ico('close','x','收起解析')}</div>
<div class="noteinner"><h3 lang="ja">${title}</h3><div class="kana" lang="ja">${phon}</div>
<strong>${meaning}</strong>
${full?'<div class="formula" lang="ja"><span>読め<b>ば</b><small lang="zh-CN">假定形 ＋ ば</small></span><i></i><span>読む<b>ほど</b><small lang="zh-CN">原形 ＋ ほど</small></span></div>':form?'<p>原形 / 表达　<span lang="ja">'+form+'</span></p>':''}
<p>${full?'前后都用「読む」，表示两种变化同步发生。这里的「远」指雨声在意识中渐渐淡去。':body}</p>
<details><summary>对照本段译文</summary><p>${art().zh[idx]}</p></details>
${form?btn('save',icon(yes?'check':'mark',17)+(yes?'已收藏':full?'收藏到语法':'收藏选区'),'save','','aria-pressed="'+yes+'"'):''}</div></aside>`}
function reader(){const a=art()
return `${d==='B'?side():head()}<main class="work reader">${toolbar()}<div class="spread">
<article><div class="headline">${d==='C'&&!n?'<img alt="" src="journal.png">':''}${meta()}<h1 lang="ja">${a.title}</h1><div class="zh">${a.cn}</div><div class="position">${progress()}第 ${idx+1} / 4 段</div></div>
<div class="paper">${a.jp.map((s,i)=>`<div id="p${i}" class="para ${i===idx?'here':''}" data-index="${i}">${btn('ex'+i,num(i+1),'number','第 '+(i+1)+' 段逐词标注')}<p class="original" lang="ja">${passage(s,i)}</p>${mode===2?'<p class="translation">'+a.zh[i]+'</p>':''}${d==='C'&&i===idx?note():''}</div>`).join('')}
<div class="end">${btn('finish',icon(finished.has(n)?'check':'book',17)+(finished.has(n)?'已读完':'标为读完'),'finish')}${btn('open'+((n+1)%4),'下一篇　<span lang="ja">'+texts[(n+1)%4].title+'</span>'+icon('right',15),'next')}</div></div></article>${d!=='C'?note():''}</div></main>`}
const palettes={A:['#F8F8F3','#22332B','#345F4C','#E2EDE5','#846037'],B:['#FCFCFB','#222831','#315A73','#E5EEF4','#6D511C'],C:['#F9F6EE','#192F45','#A23E26','#F3E3D9','#355F70']}
function specimen(){return `<main class="sample"><div class="titleline">${logo()}${btn('page2','试读原文'+icon('arrow'),'reviewbtn')}</div><div class="specgrid"><div><div class="eyebrow">方案 ${d}　/　${desc[d]}</div><h1 lang="ja">${names[d]}</h1><p>${intro[d][0]}</p><p>${intro[d][1]}</p></div><div class="types"><small>标题　/　${d==='B'?'Noto Sans JP':'Noto Serif JP'}　${d==='C'?36:d==='A'?34:28} px</small><h2 lang="ja">雨の図書室</h2><small>日文正文　/　${d==='B'?'Noto Sans JP':'Noto Serif JP'}　${innerWidth<=740?baseSize()-1:baseSize()} px　×　${innerWidth<=740?'1.95':d==='C'?'2.1':d==='A'?'2.0':'1.95'}</small><p lang="ja" class="original">不思議なことに、<span class="term active">読めば読むほど</span>、雨の音が遠くなる。</p><small>释义　/　系统中文黑体　16 px　×　1.75</small><p>奇妙的是，越读下去，雨声就越遥远。</p></div></div>
<div class="swatches">${palettes[d].map((v,i)=>`<div><div style="background:${v}"></div>${['纸面','正文','操作与定位','选区','语义区分'][i]}<small>${v}</small></div>`).join('')}</div><p class="hint">三版共用知読原创短文与示例记录。第 3 段为模拟续读位置，8 项复习为演示数据。本地预览不调用 AI，不写入正式学习记录。</p></main>`}
const baseSize=()=>d==='B'?19:d==='C'?21:20
function render(reset=false){
if(reset)scrollTo(0,0)
document.body.className=d+(focus?' focus':'')+(p===2?' annotated':'')+(p===0?' home':'')+(p===3?' specimen':'')+(plain?' clean':'')
document.body.style.setProperty('--sz',(baseSize()+size)+'px')
document.body.style.setProperty('--pos',((idx+1)*25)+'%')
document.body.style.setProperty('--jp',chosenFont|| (d==='B'?'var(--sansjp)':'var(--serif)'))
preview()
$('#app').innerHTML=p===0?home():p===3?specimen():reader()
if(p===2)place()
history.replaceState(null,'','#'+d+'/'+p)
document.title=cn[d]+' · '+panes[p]+' | 知読'
}
function place(){
const a=$('.active.term'),b=$('.note'),s=$('.spread')
if(!a||!b)return
if(d==='A'&&innerWidth>=1240){b.style.top=Math.max(8,Math.min(a.getBoundingClientRect().top-s.getBoundingClientRect().top-84,innerHeight-s.getBoundingClientRect().top-b.offsetHeight-24+scrollY))+'px'}
}
function showTerm(w,i){
lastEl={w,i};idx=i;sel=w;p=2;mode=mode||1
render();reveal()
}
function reveal(){
const target=$('.term.active')||$('.here .original');if(!target)return
let y=target.getBoundingClientRect(),b=$('.note'),limit=b&&getComputedStyle(b).position==='fixed'&&innerWidth<1240&&d!=='B'?b.getBoundingClientRect().top-24:innerHeight-74
if(b&&getComputedStyle(b).position==='fixed'&&b.offsetWidth>innerWidth*.8)limit=b.getBoundingClientRect().top-24
if(y.bottom>limit||y.top<(plain?16:66))scrollBy(0,y.top-(b&&getComputedStyle(b).position==='fixed'?limit*.68:limit*.4))
}
function say(msg){clearTimeout(toast);$('#live').textContent=msg;toast=setTimeout(()=>$('#live').textContent='',2300)}
function dialog(t,html){const m=$('#modal');m.innerHTML=`<div class="titleline"><h2 id="dlg">${t}</h2>${ico('dismiss','x','关闭')}</div>${html}`;if(!m.open)m.showModal()}
function showType(){dialog('阅读设置',`<div class="typepick">字号${btn('smaller',icon('minus'),'ico','减小字号',baseSize()+size<=17?'disabled':'')}<b>${baseSize()+size} px</b>${btn('larger',icon('plus'),'ico','增大字号',baseSize()+size>=29?'disabled':'')}</div><div class="typepick">日文字体${btn('serif','明朝体',document.body.style.getPropertyValue('--jp')==='var(--serif)'?'on':'')}${btn('sans','黑体',document.body.style.getPropertyValue('--jp')==='var(--sansjp)'?'on':'')}</div>`)}
function page(x){p=x;focus=false;sel='';mode=1;idx=2;n=0;if(x===2)sel=grammar;render(true);if(x===2)reveal()}
function action(a){
let k=+a.slice(-1),m=$('#modal')
if(m.open&&!['smaller','larger','serif','sans'].includes(a))m.close()
if(a==='dismiss')return
if(a.startsWith('theme')){d=a.slice(-1);chosenFont='';size=0;render(true);if(p===2)reveal();$('#preview [data-act='+a+']')?.focus({preventScroll:true});return}
if(a.startsWith('page')){page(k);$('#preview [data-act='+a+']')?.focus({preventScroll:true});return}
if(a==='nav0'||a==='home')return page(0)
if(a==='nav1'){if(p===1||p===2){return action('pick')}return page(1)}
if(a==='menu')return dialog('知読 · 目录',nav())
if(a==='pick')return dialog('原创短文',texts.map((t,i)=>btn('open'+i,`<span lang="ja">${t.title}</span><small>${t.cn}</small>`,'row')).join(''))
if(a==='nav4')return dialog('今日复习 · 8 项到期',queue())
if(/^q\d/.test(a))return dialog('复习预览',`<h3 lang="ja">${words[k]}</h3><details><summary>查看释义</summary><p>${senses[k]}</p></details>${btn('nav4','返回复习列表','reviewbtn')}`)
if(a.startsWith('nav'))return dialog(navs[k],'<p>当前为第一阶段视觉原型。此入口保留在导航中，暂未接入业务页面。</p>'+btn('page1','返回精读','reviewbtn'))
if(a==='type')return showType()
if(['smaller','larger','serif','sans'].includes(a)){if(a==='smaller'||a==='larger')size+=a==='smaller'?-1:1;else chosenFont=a==='serif'?'var(--serif)':'var(--sansjp)';render();showType();m.querySelector('[data-act="'+a+'"]').focus();return}
if(a.startsWith('ex')){section=k;return dialog('第 '+(k+1)+' 段 · 逐词标注','<p>'+art().zh[k]+'</p>'+defs(k).map((e,i)=>btn('def'+i,'<span lang="ja">'+e[0]+'</span><small lang="ja">'+e[1]+'</small><small>'+e[2]+'</small>','row')).join(''))}
if(a.startsWith('def'))return showTerm(defs(section)[+a.slice(3)][0],section)
if(a.startsWith('open')||a.startsWith('jump')){n=a.startsWith('jump')?0:k;idx=n?0:a.startsWith('jump')?k:2;sel='';p=1;render(true);reveal();return}
if(a==='save'){if(saved.has(sel))saved.delete(sel);else saved.add(sel);say(saved.has(sel)?'已收藏 · 本次预览有效':'已取消收藏');const b=$('.save');b.setAttribute('aria-pressed',saved.has(sel));b.innerHTML=icon(saved.has(sel)?'check':'mark',16)+(saved.has(sel)?'已收藏':sel===grammar?'收藏到语法':'收藏选区');return}
if(a==='finish'){if(finished.has(n))finished.delete(n);else finished.add(n);say(finished.has(n)?'已标为读完 · 仅本次预览':'已撤销读完标记')}
if(a==='hide'){plain=!plain;if(plain)say('按 0 恢复对照栏')}
if(a==='focus')focus=!focus
if(a==='close'||a.startsWith('mode')){sel='';p=1;if(a!=='close')mode=k}
render()
if(a==='close'){($$('.here .term').find(t=>t.dataset.word===lastEl?.w)||$('.here .term')||$('.here .number'))?.focus({preventScroll:true})}
else document.querySelector('[data-act="'+a+'"]')?.focus({preventScroll:true})
}
document.addEventListener('click',e=>{
let b=e.target.closest('[data-act]'),t=e.target.closest('[data-word]')
if(b)return action(b.dataset.act)
if(t&&getSelection().isCollapsed)showTerm(t.dataset.word,+t.closest('.para').dataset.index)
})
document.addEventListener('pointerup',e=>{
const o=e.target.closest('.original');if(!o||!mode)return
setTimeout(()=>{const s=getSelection(),w=s.toString().trim()
if(w&&o.contains(s.anchorNode)&&o.contains(s.focusNode)&&o.textContent.includes(w)){s.removeAllRanges();showTerm(w,+o.closest('.para').dataset.index)}},24)
})
document.addEventListener('keydown',e=>{
if($('#modal').open||e.ctrlKey||e.metaKey||e.altKey)return
if(e.key==='Escape'){if(sel)action('close');else if(focus)action('focus');else if(plain)action('hide')}
if(e.key==='0')action('hide')
if(['Enter',' '].includes(e.key)&&e.target.matches('.term')){e.preventDefault();e.target.click();$('.note button')?.focus({preventScroll:true})}
if('abc'.includes(e.key)&&e.key.length===1)action('theme'+e.key.toUpperCase())
})
window.addEventListener('resize',place)
page(p);document.fonts.ready.then(()=>{place();if(p===2)reveal()})
