from pathlib import Path
root=Path(__file__).resolve().parents[2]/'local-data/n2-demo'
theme="""<style id="study-theme">
body{background:#f4f6f3;color:#183931;--g:#154f45;font:15px/1.7 "Microsoft YaHei",sans-serif}
aside{background:#123e37;overflow:auto}aside h1:before{content:"読";background:#e9bc89;color:#183931;display:inline-grid;place-items:center;width:36px;height:39px;margin-right:9px;font:600 23px serif;border-radius:5px;transform:rotate(-5deg)}
aside h1 small{display:none}aside .active{background:#eef3e6;color:#153f36;font-weight:700}aside button:hover{background:#26544b;color:white}
main>header{padding-bottom:16px;margin-bottom:22px;border-bottom:1px solid #cddad1}
main h1,h2,aside h1{font-family:"Source Han Serif SC",SimSun,serif}
main h1{font-size:30px}section,article,.cards button{border-radius:14px;box-shadow:none;border:1px solid #dbe5df}
article{background:#fbfcf8}button,input,select{min-height:40px}button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #b46828;outline-offset:2px}
@media(min-width:1051px){aside{width:208px;padding:26px 16px}main{margin-left:208px}}
@media(max-width:760px){aside button{font-size:13px}main h1{font-size:24px}input{min-width:0;max-width:100%}}
</style>"""
for name in ('admin-template.html','admin.html'):
 p=root/name
 s=p.read_text(encoding='utf8')
 if '<style id="study-theme">' in s:s=s.split('<style id="study-theme">')[0]+s.split('<style id="study-theme">')[1].split('</style>',1)[1]
 p.write_text(s.replace('<aside id="nav">',theme+'<aside id="nav">',1),encoding='utf8')

