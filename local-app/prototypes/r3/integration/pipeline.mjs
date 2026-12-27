import { createRegistry, validateAnchor, validateUsage } from '../../r2/contracts/validate.mjs'

function check(ok, reason) {
  if (!ok) throw new TypeError(reason)
}
function strings(values) {
  check(Array.isArray(values), 'expected string array')
  for (const value of values) check(typeof value === 'string' && value.trim(), 'invalid text')
  return values
}
function version(obj, ref) {
  for (const k of ['articleId','articleVersion']) {
    if (Object.hasOwn(obj,k)) check(obj[k] === ref[k], 'stale ' + k)
  }
}
function candidateOf(item, ref, snapshot, raw) {
  version(item, ref)
  const { lemma, expanded, markers, scope, signals } = item
  strings([lemma])
  strings(signals)
  validateAnchor({ ...ref, raw, expanded }, snapshot)
  validateAnchor({ ...ref, raw, expanded:scope }, snapshot)
  check(Array.isArray(markers), 'missing markers')
  if (markers.length) validateAnchor({ ...ref, raw:markers, expanded:markers }, snapshot)
  for (const x of [...markers,...expanded]) {
    check(scope.some(s => s.p === x.p && s.start <= x.start && s.end >= x.end), 'outside scope')
  }
  const candidate = { lemma, expanded:structuredClone(expanded), markers:structuredClone(markers), scope:structuredClone(scope), signals }
  for (const k of ['reading','pos','construction']) {
    if (item[k] !== undefined) {
      strings([item[k]])
      candidate[k] = item[k]
    }
  }
  return candidate
}

// One instance pins paragraph snapshots for the duration of a run.
// Only the top-level target is publishable; alternatives are trace data.
export function createPipeline({ analyze, bindUsage }) {
  check(typeof analyze === 'function' && typeof bindUsage === 'function', 'missing adapter')
  const registry = createRegistry()
  return input => {
    check(Object.keys(input).sort().join(',') === 'raw,snapshot', 'expected snapshot and raw only')
    const { snapshot, raw } = structuredClone(input)
    registry.register(snapshot)
    const { articleId, articleVersion } = snapshot
    const ref = { articleId, articleVersion }
    validateAnchor({ ...ref, raw, expanded:raw }, snapshot)
    const result = structuredClone(analyze(structuredClone({ snapshot, raw })))
    version(result,ref)
    const { status, candidates } = result
    check(['matched','ambiguous','refused'].includes(status) && Array.isArray(candidates), 'invalid analysis')
    check(status !== 'matched' || candidates.length, 'empty matched')
    const reasons = ['analysis:' + status, ...strings(result.reasons ?? [])]
    if (result.reason !== undefined) reasons.push(...strings([result.reason]))
    const trace = candidates.map((item,i) => {
      const candidate = candidateOf(item,ref,snapshot,raw)
      const binding = structuredClone(bindUsage(structuredClone({snapshot,raw,candidate})))
      version(binding,ref)
      check(['verified','pending','unknown'].includes(binding.status), 'invalid binding')
      strings(binding.basis)
      if (binding.status === 'verified') {
        validateUsage(binding.target)
        check(binding.basis.length, 'verified without basis')
      } else check(!Object.hasOwn(binding,'target'), 'unverified target')
      reasons.push(i + ':' + binding.status, ...binding.basis)
      return { ...candidate, binding }
    })
    const out = { ...ref, raw, reasons, candidates:trace }
    if (status === 'refused') return { ...out, status:'refused' }
    if (trace.length > 1) reasons.push('competing-candidates')
    if (status === 'ambiguous' || trace.length > 1) return { ...out, status:'ambiguous' }
    const { binding, expanded, markers, scope } = trace[0]
    if (binding.status !== 'verified')
      return { ...out, status:binding.status === 'pending' ? 'ambiguous' : 'refused' }
    return { ...out, status:'matched', target:binding.target, expanded, markers, scope }
  }
}
