import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual as same } from 'node:util'
import { scoreMatching } from '../../../eval/score.mjs'
import { validateAnchor } from '../../r2/contracts/validate.mjs'
import { publicRows } from './public-dev.mjs'

export function score({mode,predictions}) {
  const rows = publicRows()
  if (!Array.isArray(predictions) || predictions.length !== rows.length) throw Error('manifest length')
  const trace = []
  function project(useMarkers) {
    return rows.map(({caseId,snapshot,raw},i) => {
      const p = predictions[i]
      const {articleId,articleVersion,status} = p
      if (articleId !== snapshot.articleId || articleVersion !== snapshot.articleVersion || !same(raw,p.raw))
        throw Error('prediction order or version mismatch')
      if (!useMarkers) trace.push({caseId,status,reasons:p.reasons})
      if (status !== 'matched') {
        if ('target' in p) throw Error('hidden binding')
        return {caseId,status}
      }
      const expanded = useMarkers && p.markers.length ? p.markers : p.expanded
      const anchor = {articleId,articleVersion,raw,expanded}
      // A marker may be remote from the click. Incompatible projections count as errors.
      try { validateAnchor(anchor,snapshot) }
      catch (err) {
        if (!useMarkers) throw err
        trace[i].markerError = String(err)
        return {caseId,status:'error'}
      }
      return {caseId,status,target:p.target,anchor}
    })
  }
  const primary = scoreMatching(rows,project(false))
  const markerCompatibility = scoreMatching(rows,project(true))
  return {mode,primary,markerCompatibility,trace}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(score(JSON.parse(readFileSync(0,'utf8'))),null,2))
}
