import { core, indexCards } from './catalog.mjs'
export const localLibrary = import.meta.env.DEV && ['127.0.0.1:4195', '127.0.0.1:4196'].includes(location.host)
let loading
export function loadIndex() {
  if (!localLibrary) return Promise.resolve(core)
  return (loading ??= fetch('/api/local-lexicon', { headers: { 'X-Chidoku': 'library' } })
    .then((r) => {
      if (!r.ok) throw Error()
      return r.json()
    })
    .then((rows) => core.concat(indexCards(rows)))
    .catch((e) => {
      loading = null
      throw e
    }))
}
