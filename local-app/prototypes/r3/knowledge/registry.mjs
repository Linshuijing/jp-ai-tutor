import { validateAnchor } from '../../r2/contracts/validate.mjs'
import { registry } from './catalog.mjs'
import { hits } from './evidence.mjs'
export { registry, legacyCrosswalk } from './catalog.mjs'

const byId = new Map(registry.map(u => [u.target.usageId, u]))
const names = new Map([
  ['ある','aru'], ['である','aru'], ['たことがある','aru'], ['ことがある','aru'],
  ['中','naka'], ['かける','kakeru'], ['掛ける','kakeru'], ['欠ける','kakeru'],
  ['そうだ','souda'], ['ようになる','youni'], ['ようにする','youni'],
  ['風邪を引く','cold'], ['風邪をひく','cold'], ['引く','cold'],
  ['てしまう','shimau'], ['でしまう','shimau'], ['しまう','shimau'],
  ['ば…ほど','ratio'], ['ばほど','ratio'],
])
const normalized = s => s.normalize('NFKC').replace(/[〜~\s]/gu,'').replace(/\.{2,}/gu,'…')
const kana = s => normalized(s).replace(/[ァ-ヶ]/gu,c => String.fromCharCode(c.charCodeAt(0)-96))
const pending = reason => ({ status: 'pending', basis: [reason] })
const unknown = reason => ({ status: 'unknown', basis: [reason] })
const senseHints = [
  [/伝聞|传闻|hearsay/iu,['D1']], [/様態|样态|appearance/iu,['D2']],
  [/たことがある|経験|经验|experience/iu,['A4']], [/連体詞|连体词|indefinite/iu,['A2']],
  [/存在|existence/iu,['A1']], [/^である$|copula/iu,['A3']],
  [/未完|動作の途中|incomplete/iu,['C6']], [/能力|ability/iu,['E1']],
  [/ようにする|deliberate/iu,['E3']], [/ようになる/iu,['E1','E2']],
  [/電話|电话|telephone/iu,['C2']], [/眼鏡|眼镜|glasses/iu,['C4']],
  [/時間をかける|花费|spend/iu,['C3']], [/掛ける/iu,['C1','C2','C3','C4']],
  [/悬挂|^hang$/iu,['C1']], [/欠ける/iu,['C5','C7']],
  [/風邪を[ひ引]く/u,['F1']], [/^完了$|^completion$/iu,['F3']], [/遺憾|遗憾|regret/iu,['F2']],
]
const validString = s => typeof s === 'string' && s.trim() && s.isWellFormed()
const inside = (s, outer) => outer.some(x => x.p === s.p && x.start <= s.start && x.end >= s.end)
const overlap = (s, t) => s.start < t.end && s.end > t.start

function validateInput(snapshot, raw, c) {
  if (!validString(c?.lemma) || !Array.isArray(c.signals) || !c.signals.every(validString) ||
      ['reading','pos','construction'].some(k => c[k] !== undefined && !validString(c[k])))
    throw Error('candidate')
  // Optional provenance pins from upstream may reject a stale request. When
  // absent, only content and range validation are possible with this API.
  for (const key of ['articleId','articleVersion'])
    if (key in c && c[key] !== snapshot[key]) throw Error('stale candidate')
  const anchor = (raw,expanded) => validateAnchor({
    articleId: snapshot.articleId, articleVersion: snapshot.articleVersion, raw, expanded,
  }, snapshot)
  anchor(raw, c.expanded)
  anchor(c.scope, c.scope)
  if (!Array.isArray(c.markers)) throw Error('markers')
  if (c.markers.length) anchor(c.markers, c.markers)
  if (![...c.expanded,...c.markers].every(s => inside(s,c.scope))) throw Error('scope')
}

function compatibleReading(u, lemma, value) {
  if (!value) return true
  const r = kana(value)
  if (r === kana(u.reading)) return true
  if (u.target.usageId === 'A4') return ['ある','ことがある'].includes(r)
  if (u.target.usageId === 'A3') return r === 'ある' && lemma === 'ある'
  if (u.target.usageId === 'F1') return r === 'ひく'
  if (u.target.usageId === 'G1') return ['ばほど','ば…ほど'].includes(r)
  if (lemma === 'しまう' || lemma === 'でしまう') return r === lemma
  return false
}

// Metadata can veto contradictory evidence but cannot establish a sense.
function compatible(u, lemma, c) {
  const id = u.target.usageId
  if (!compatibleReading(u,lemma,c.reading)) return false
  const aliases = {
    'ある': ['A1','A2','A3','A4'], 'かける': ['C1','C2','C3','C4','C5','C6','C7'],
    'ことがある': ['A4'], '引く': ['F1'], '風邪をひく': ['F1'],
    'でしまう': ['F2','F3'], 'しまう': ['F2','F3'], 'ばほど': ['G1'],
  }
  if (u.lemma !== lemma && !aliases[lemma]?.includes(id)) return false
  const pos = c.pos || ''
  if (/^(自動詞|自动词|intransitive)$/iu.test(pos) && !['A1','C5','C7'].includes(id)) return false
  if (/^(他動詞|他动词|transitive)$/iu.test(pos) && !['C1','C2','C3','C4','F1'].includes(id)) return false
  if (/^(連体詞|连体词|determiner|adnominal)$/iu.test(pos) && id !== 'A2') return false
  if (/^(動詞|动词|verb)$/iu.test(pos) && /^(A2|B.|D.|G1)$/u.test(id)) return false
  if (/^(接尾詞|接尾辞|接尾词|suffix)$/iu.test(pos) && !['B2','B3','C6'].includes(id)) return false
  if (/^(名詞|名词|noun)$/iu.test(pos) && id !== 'B1') return false
  if (/^(形容詞|形容词|adjective|副詞|副词|adverb)$/iu.test(pos)) return false
  const label = normalized(c.construction || '')
  const declaredFamily = names.get(label)
  if (declaredFamily && declaredFamily !== names.get(lemma)) return false
  return senseHints.every(([re,allowed]) => !re.test(label) || allowed.includes(id))
}

// Restore the dictionary form immediately after ば and compare it against
// the inflected stem on the left. Non-corresponding conditional clauses fail.
function ratio(text, c) {
  const marks = c.markers.length ? c.markers : c.expanded
  if (c.expanded.length !== 2 || marks.length !== 2 || marks[0].quote !== 'ば' || marks[1].quote !== 'ほど' ||
      !marks.every((m,i) => m.start === c.expanded[i].start && m.end === c.expanded[i].end)) return
  const [ba,hodo] = marks
  const head = text.slice(0,ba.start)
  const base = text.slice(ba.end,hodo.start)
  if (!/^[ぁ-ゖァ-ヺー一-龯々]{1,20}$/u.test(base)) return
  const last = base.at(-1)
  const i = 'うくぐすつぬぶむる'.indexOf(last)
  const stem = base.slice(0,-1)
  if (!stem) return
  const conditional = last === 'い' ? stem+'けれ' :
    i >= 0 ? stem+'えけげせてねべめれ'[i] : ''
  if (!conditional || !head.endsWith(conditional)) return
  const start = ba.start-conditional.length
  if (!inside({p:ba.p,start,end:hodo.end}, c.scope)) return
  return ['G1','ば与ほど分段，前项假定形与后项原形对应']
}

function identify(text, raw, c, family) {
  if (family === 'ratio') return ratio(text,c)
  const matches = []
  for (const hit of hits(text,family)) {
    if (!c.expanded.some(s => overlap(s,hit))) continue
    if (!raw.every(s => overlap(s,hit))) continue
    if (family === 'naka' && c.expanded.some(s => !overlap(s,hit))) continue
    if (c.markers.length && !c.markers.some(s => overlap(s,hit))) continue
    matches.push(hit)
  }
  if (matches.length !== 1) return
  const {id,reason} = matches[0]
  return [id,reason]
}

export function bindUsage(input) {
  const {snapshot,raw,candidate:c} = input ?? {}
  try { validateInput(snapshot,raw,c) }
  catch { return unknown('候选或原文范围无效，需重新解析') }
  if (['articleId','articleVersion'].some(k => k in input && input[k] !== snapshot[k]))
    return unknown('请求版本与快照不同')
  const lemma = normalized(c.lemma)
  const family = names.get(lemma)
  if (!family) return unknown('规范名未登记')
  const p = c.expanded[0].p
  if (![...raw,...c.expanded,...c.markers,...c.scope].every(s => s.p === p))
    return pending('跨段语义未核验')
  const text = snapshot.paragraphs[p]
  if ((family === 'cold' || family === 'shimau') && raw.length === 1 &&
      raw[0].quote === 'て' && /風邪を[ひ引]い$/u.test(text.slice(0,raw[0].start)) &&
      text.slice(raw[0].end).startsWith('しま'))
    return pending('共享て同时连接搭配和补助表达')
  const fact = identify(text,raw,c,family)
  if (!fact) return pending('缺少唯一的原文搭配、词形或接续证据')
  const u = byId.get(fact[0])
  if (!compatible(u,lemma,c)) return pending('原文与候选的规范名、读音、词性或接续冲突')
  return {status:'verified', target:{...u.target}, basis:[fact[1],u.reading,u.source]}
}

export { toEvaluationTarget, evaluationMappingVersion, evaluationCrosswalk } from './evaluation-target.mjs'
