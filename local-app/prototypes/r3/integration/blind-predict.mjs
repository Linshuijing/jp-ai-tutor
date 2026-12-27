import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { createPipeline } from './pipeline.mjs'

async function live() {
  const { analyze } = await import('../reading/resolve.mjs')
  const { bindUsage } = await import('../knowledge/registry.mjs')
  return { analyze, bindUsage }
}

function predictLine(line, predict) {
  let articleId = null
  try {
    const input = JSON.parse(line)
    const id = input?.snapshot?.articleId
    if (typeof id === 'string' && id.trim() && id.isWellFormed()) articleId = id
    if (!predict || !Object.hasOwn(input, 'snapshot') || !Object.hasOwn(input, 'raw') ||
        Object.keys(input).length !== 2) return { articleId, status:'error' }
    const { status, target, articleVersion, raw, expanded } = predict(input)
    if (status !== 'matched') return { articleId, status }
    return { articleId, status, target, anchor:{ articleId, articleVersion, raw, expanded } }
  } catch {
    return { articleId, status:'error' }
  }
}

// Process entry point. Reserve the original writer for protocol frames before
// loading adapters, including any diagnostics they emit during module evaluation.
export async function runCli(load = live) {
  const write = process.stdout.write.bind(process.stdout)
  // Keep diagnostics redirected through process exit, including late timers.
  process.stdout.write = process.stderr.write.bind(process.stderr)
  let predict
  try {
    predict = createPipeline(await load())
  } catch {
    process.stderr.write('Prediction adapters unavailable. Check frozen module paths.\n')
    process.exitCode = 1
  }
  const lines = createInterface({ input:process.stdin, crlfDelay:Infinity, terminal:false })
  let first = true
  for await (const line of lines) {
    const result = predictLine(first ? line.replace(/^\uFEFF/u,'') : line, predict)
    first = false
    if (!write(JSON.stringify(result) + '\n')) await once(process.stdout,'drain')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runCli()
