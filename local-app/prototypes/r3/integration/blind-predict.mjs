import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { validateUsage } from '../../r2/contracts/validate.mjs'
import { createPipeline } from './pipeline.mjs'

async function live() {
  const { analyze } = await import('../reading/resolve.mjs')
  const { bindUsage, toEvaluationTarget } = await import('../knowledge/registry.mjs')
  return { analyze, bindUsage, toEvaluationTarget }
}

function predictLine(line, predict, convert) {
  let articleId = null
  try {
    const input = JSON.parse(line)
    const id = input?.snapshot?.articleId
    if (typeof id === 'string' && id.trim() && id.isWellFormed()) articleId = id
    if (!predict || !Object.hasOwn(input, 'snapshot') || !Object.hasOwn(input, 'raw') ||
        Object.keys(input).length !== 2) return { articleId, status:'error' }
    const { status, target, articleVersion, raw, expanded } = predict(input)
    if (status !== 'matched') return { articleId, status }
    // A frozen adapter sees just the internal identity. No line metadata or candidate list.
    const projected = convert ? validateUsage(structuredClone(convert(Object.freeze({ ...target })))) : target
    return { articleId, status, target:projected, anchor:{ articleId, articleVersion, raw, expanded } }
  } catch {
    return { articleId, status:'error' }
  }
}

// Process entry point. Reserve the original writer for protocol frames before
// loading adapters, including any diagnostics they emit during module evaluation.
export async function runCli(load = live, { evaluation = false } = {}) {
  const write = process.stdout.write.bind(process.stdout)
  // Keep diagnostics redirected through process exit, including late timers.
  process.stdout.write = process.stderr.write.bind(process.stderr)
  let predict, convert
  try {
    const adapters = await load()
    if (evaluation) {
      convert = adapters.toEvaluationTarget
      if (typeof convert !== 'function') throw Error('missing fixed converter')
    }
    predict = createPipeline(adapters)
  } catch {
    process.stderr.write('Prediction adapters unavailable. Check frozen module paths.\n')
    process.exitCode = 1
  }
  const lines = createInterface({ input:process.stdin, crlfDelay:Infinity, terminal:false })
  let first = true
  for await (const line of lines) {
    const result = predictLine(first ? line.replace(/^\uFEFF/u,'') : line, predict, convert)
    first = false
    if (!write(JSON.stringify(result) + '\n')) await once(process.stdout,'drain')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length && (args.length !== 1 || args[0] !== '--evaluation-target')) {
    throw Error('Usage: node blind-predict.mjs [--evaluation-target]')
  }
  await runCli(live, { evaluation: args.length === 1 })
}
