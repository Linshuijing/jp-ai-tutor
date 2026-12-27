// Browser equivalent for the R2 modules' JSON-only contracts. No Date or Map inputs.
export function isDeepStrictEqual(a, b) {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b) || (Array.isArray(a) && a.length !== b.length)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && isDeepStrictEqual(a[k], b[k]))
  )
}
