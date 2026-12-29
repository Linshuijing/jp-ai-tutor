import json,pathlib,sqlite3
root=pathlib.Path(__file__).resolve().parents[2]
src=root/'local-data/n2-demo'
page=(src/'knowledge.html').read_text(encoding='utf8')
get=lambda tag:json.JSONDecoder().raw_decode(page.split(tag,1)[1])[0]
nodes,edges=get('const [N,E]=')
m,q=get('const [M,Q]=')
db=sqlite3.connect((src/'standard-v1.sqlite3').as_uri()+'?mode=ro',uri=True)
for id,n in nodes.items():
 for r in n['refs']:
  s=m[r['k']]['sentences'][r['i']]
  assert s['start']<=r['start']<r['end']<=s['end']
 if n['kind']=='词汇':
  row=db.execute('select fields from cards where key=?',('w:'+n['title'],)).fetchone()
  if row:
   c=json.loads(row[0]);n['standard']=c['uid'];n['gloss']=c['senses'][:1]
   if not n['reading'] and len(c['reads'])==1:n['reading']=c['reads'][0]
assert len(nodes)==725
(root/'local-app/src/n2/sample.json').write_text(json.dumps(dict(nodes=nodes,edges=edges,materials={k:v['sentences'] for k,v in m.items()},questions=q),ensure_ascii=False),encoding='utf8')
