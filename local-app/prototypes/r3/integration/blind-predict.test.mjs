import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

const entry = new URL('./blind-predict.mjs', import.meta.url)
const target = { entryId:'mock-entry', usageId:'mock-reading', usageVersion:1 }
const paragraph = '🪁飛べば飛ぶほど遠くなる。'
function span(quote) {
  const start = paragraph.indexOf(quote)
  return { p:0, start, end:start + quote.length, quote }
}
function fixture(quote = 'ば飛ぶほど') {
  return {
    snapshot:{ articleId:'kite', articleVersion:'v1', paragraphs:[paragraph],
      materialFamilyId:'synthetic-kite', rights:{ uses:[], basis:null } },
    raw:[span(quote)]
  }
}

// Run real stdin/stdout in a fresh process. No fixture path, real module or scorer.
async function inject() {
  console.log('mock initialization')
  setTimeout(() => console.log('late mock log'), 10)
  return {
    analyze({ raw }) {
      process.stdout.write('mock diagnostic\n')
      const quote = raw[0].quote
      if (quote === '遠く') throw Error('synthetic failure')
      if (quote === 'なる') return {status:'refused',candidates:[],reason:'private reason'}
      const marks = ['ば','ほど'].map(span)
      const c = { lemma:'ば…ほど', expanded:marks, markers:marks,
        scope:[span('飛べば飛ぶほど')], signals:['private signal'] }
      return {status:'matched',candidates:quote === 'ほど' ? [c,c] : [c]}
    },
    bindUsage({raw}) {
      if (raw[0].quote === 'ば') return {status:'pending',basis:['private review']}
      return {status:'verified',target,basis:['synthetic basis']}
    }
  }
}
function execute(input, missing = false, converter, evaluation = false) {
  const source = [
    'import { runCli } from ' + JSON.stringify(entry.href),
    'const target = ' + JSON.stringify(target),
    'const paragraph = ' + JSON.stringify(paragraph),
    span.toString(), inject.toString(),
    missing ? 'await runCli(async () => { throw Error() })' :
      'await runCli(async () => ({...await inject(),toEvaluationTarget:' + converter + '}),{evaluation:' + evaluation + '})'
  ].join('\n')
  const child = spawnSync(process.execPath,['--input-type=module','-e',source],
    {input,encoding:'utf8',timeout:10000})
  assert.equal(child.status,missing ? 1 : 0,child.stderr)
  if (!missing) assert.match(child.stderr,/mock initialization/)
  if (!input) return child.stdout
  assert.ok(child.stdout.endsWith('\n'))
  return child.stdout.slice(0,-1).split('\n').map(s => JSON.parse(s))
}
const frame = (status,articleId='kite') => ({articleId,status})
const matched = { ...frame('matched'), target, anchor:{
  articleId:'kite', articleVersion:'v1', raw:fixture().raw, expanded:[span('ば'),span('ほど')]
} }

test('UTF-8 BOM, CRLF, partial last line, isolated logs and exact projection', () => {
  const lines = ['ば飛ぶほど','ほど','ば','なる','遠く','ば飛ぶほど'].map(q=>JSON.stringify(fixture(q)))
  assert.deepEqual(execute('\uFEFF'+lines.join('\r\n')),[
    matched,frame('ambiguous'),frame('ambiguous'),frame('refused'),frame('error'),matched
  ])
})

test('invalid JSON, blank, missing ID, extra keys and invalid spans retain one frame each', () => {
  const x = fixture()
  const lines = ['{','','null','[]','{}',JSON.stringify({...x,unexpected:true}),
    JSON.stringify({snapshot:x.snapshot}),JSON.stringify({...x,raw:[span('missing')]}),
    JSON.stringify({...x,raw:[{p:0,start:0,end:1,quote:paragraph[0]}]}),JSON.stringify(x)]
  assert.deepEqual(execute(lines.join('\n')+'\n'),[
    ...Array(5).fill(frame('error',null)),...Array(4).fill(frame('error')),matched
  ])
})

test('same run pins version and continues after conflicting paragraph', () => {
  const x = fixture()
  x.snapshot.paragraphs[0] += '風。'
  assert.deepEqual(execute([fixture(),x,fixture()].map(v=>JSON.stringify(v)).join('\n')),
    [matched,frame('error'),matched])
})

test('empty stream emits nothing; missing adapters fail closed without losing rows', () => {
  assert.equal(execute(''),'')
  assert.deepEqual(execute(JSON.stringify(fixture())+'\n{\n',true),[frame('error'),frame('error',null)])
})

test('long stream preserves order under pipe backpressure', () => {
  const lines = Array.from({length:1200},(_,i)=>JSON.stringify(fixture(i%2 ? 'なる':'ば飛ぶほど')))
  const result = execute(lines.join('\n'))
  assert.equal(result.length,lines.length)
  result.forEach((row,i)=>assert.deepEqual(row,i%2 ? frame('refused') : matched))
})

test('fixed namespace conversion is opt-in, target-only and preserves anchors and statuses', () => {
  const input = [fixture(),fixture('ば'),fixture('なる'),fixture()].map(x=>JSON.stringify(x)).join('\n')
  function convert(t) {
    if (arguments.length !== 1 || !Object.isFrozen(t) ||
        Object.keys(t).sort().join(',') !== 'entryId,usageId,usageVersion') throw Error('unexpected context')
    return { ...t, usageId:'external.mock' }
  }
  const mapped = {...matched,target:{...target,usageId:'external.mock'}}
  assert.deepEqual(execute(input,false,convert),[matched,frame('ambiguous'),frame('refused'),matched])
  assert.deepEqual(execute(input,false,convert,true),[mapped,frame('ambiguous'),frame('refused'),mapped])
})

test('missing mapping or invalid converted identity cannot silently fall back to internal IDs', () => {
  const input = [fixture(),fixture('なる')].map(x=>JSON.stringify(x)).join('\n')
  for (const fn of [() => null, t => ({...t,extra:'noise'}), () => {throw Error('unmapped')}]) {
    assert.deepEqual(execute(input,false,fn,true),[frame('error'),frame('refused')])
  }
})
