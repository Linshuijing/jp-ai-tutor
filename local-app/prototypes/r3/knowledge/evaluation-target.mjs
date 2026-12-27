// Semantic identity only. This module never reads examples, model outputs,
// scores or the evaluation files. The public vocabulary is pinned at v1.
import { validateUsage } from '../../r2/contracts/validate.mjs'
import { registry } from './catalog.mjs'

export const evaluationMappingVersion = 1

// Internal entry, internal usage, public entry, public usage, equivalence or veto.
// Each row pins *both* usage versions to 1. A future catalog version does not
// automatically inherit a decision from its predecessor.
const rows = [
  ['aru.v','A1','aru','aru.exist','存在、有的动词义，与限定词分开'],
  ['aru.det','A2',null,null,'某个属于连体词，不能借用存在义'],
  ['dearu.cop','A3',null,null,'判断表达与存在、经验均不同'],
  ['ta-koto-ga-aru.g','A4','koto-aru','koto-aru.experience','动词过去形式接ことがある，明确表示经验'],
  ['naka.n','B1','naka','naka.inside','名词なか表示内部、之中'],
  ['juu.suf','B2',null,null,'全范围或截止期限不同于活动正在进行'],
  ['chuu.suf','B3','chuu','chuu.during','ちゅう接活动名词表示进行期间'],
  ['kakeru.v','C1',null,null,'悬挂没有独立公开目标'],
  ['kakeru.v','C2','kakeru','kakeru.phone','電話をかける的通话义'],
  ['kakeru.v','C3',null,null,'花费与通话和佩戴不同'],
  ['kakeru.v','C4','kakeru','kakeru.wear','かける的眼镜等佩戴义'],
  ['kakeru.lack','C5',null,null,'抽象属性不足没有等价目标'],
  ['kakeru.aux','C6',null,null,'动作未完成与普通动词义不同'],
  ['kakeru.lack','C7',null,null,'器物缺损没有等价目标'],
  ['souda.g','D1','sou','sou.hearsay','普通形接そうだ表示传闻'],
  ['souda.g','D2','sou','sou.appearance','连用形或词干接そう表示样态'],
  ['youninaru.g','E1',null,null,'能力变化只是泛指变化的一种，公开 change 未单列能力'],
  ['youninaru.g','E2',null,null,'习惯或状态变化排除了单列的能力义，无法确认与 change 的边界相同'],
  ['younisuru.g','E3',null,null,'主动设法做到还包括一次性努力，范围比 habit 更宽'],
  ['kaze.hiku','F1','kaze-hiku','kaze-hiku.catch','風邪を引く整体表示患感冒'],
  ['teshimau.g','F2',null,null,'非预期结果未必有遗憾，不能全部映为 regret'],
  ['teshimau.g','F3',null,null,'动作完成不能继承遗憾义'],
  ['bahodo.g','G1','ba-hodo','ba-hodo.degree','ば与ほど构成关联程度变化'],
]

const key = t => JSON.stringify([t.entryId,t.usageId,t.usageVersion])
const known = new Set(registry.map(r => key(r.target)))
const destination = new Set()
const byIdentity = new Map()
export const evaluationCrosswalk = Object.freeze(rows.map(([entryId,usageId,publicEntry,publicUsage,reason]) => {
  const source = Object.freeze({entryId,usageId,usageVersion:1})
  const target = publicEntry === null ? null :
    Object.freeze({entryId:publicEntry,usageId:publicUsage,usageVersion:1})
  if (!known.has(key(source)) || byIdentity.has(key(source))) throw Error('Invalid source identity')
  if (target && destination.has(key(target))) throw Error('Ambiguous evaluation identity')
  if (target) destination.add(key(target))
  byIdentity.set(key(source),target)
  return Object.freeze({source,target,reason})
}))

export function toEvaluationTarget(target) {
  try { validateUsage(target) } catch { return null }
  const mapped = byIdentity.get(key(target))
  return mapped ? {...mapped} : null
}
