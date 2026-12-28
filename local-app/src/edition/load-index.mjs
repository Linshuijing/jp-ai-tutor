import { core, indexCards } from './catalog.mjs'
let loading
export function loadIndex() {
  if (!import.meta.env.DEV || location.host !== '127.0.0.1:4195') return Promise.resolve(core)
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
