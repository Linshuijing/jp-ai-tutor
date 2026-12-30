import { archive } from './jlpt.mjs'
import { library, questionPages } from './lookup.mjs'
import { checkTokens } from './sentence-structure.mjs'

// The private build provides only the six allowlisted originals and their questions.
// Keep the exam archive separate so original examples never appear as exam evidence.
const bundled = typeof __CHIDOKU_PERSONAL_LINES__ === 'undefined' ? null : __CHIDOKU_PERSONAL_LINES__
export const fullEdition = typeof __CHIDOKU_FULL_CORPUS__ !== 'undefined' && __CHIDOKU_FULL_CORPUS__
export const personalEdition = !!bundled && !fullEdition
export const exampleLabel = personalEdition ? '篇内' : '真题'
export const examples = personalEdition ? new Map() : archive
if (bundled && !fullEdition) {
  for (const page of [...library, ...questionPages]) {
    const { articleId, articleVersion } = page.snapshot
    const rows = bundled[articleId]
    if (rows && rows.articleVersion === articleVersion) examples.set(articleId, { ...page, personal: true })
  }
}

export function personalLine(snapshot, p) {
  const { articleId, articleVersion } = snapshot
  const item = bundled?.[articleId]
  const tokens = item?.rows[p]
  if (
    item?.articleVersion !== articleVersion ||
    !checkTokens({ articleId, articleVersion, p, tokens }, snapshot, p)
  )
    return null
  return tokens
}
