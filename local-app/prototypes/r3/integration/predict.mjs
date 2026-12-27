import { pathToFileURL } from 'node:url'
import { publicInputs } from './public-dev.mjs'
import { createPipeline } from './pipeline.mjs'

// Negative control. The literal selection is available but no identity registry is trusted.
export const control = {
  analyze({raw}) {
    return {status:'matched',candidates:[{
      lemma:raw.map(s => s.quote).join('…'), expanded:raw, markers:[], scope:raw, signals:['literal-only']
    }]}
  },
  bindUsage() { return {status:'unknown',basis:['no-registry-control']} }
}

export function predictAll(adapters) {
  const predict = createPipeline(adapters)
  return publicInputs().map(input => {
    try { return predict(input) }
    catch (err) {
      const {articleId,articleVersion} = input.snapshot
      return {articleId,articleVersion,raw:input.raw,status:'error',reasons:[String(err)],candidates:[]}
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2]
  if (!['control','live'].includes(mode)) throw Error('select control or live')
  const adapters = mode === 'control' ? control : {
    analyze:(await import('../reading/resolve.mjs')).analyze,
    bindUsage:(await import('../knowledge/registry.mjs')).bindUsage
  }
  console.log(JSON.stringify({mode, predictions:predictAll(adapters)}))
}
