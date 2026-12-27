import { empty, rebuild, transition } from './study.mjs'

// The read, conflict check and write share one IDB transaction, including across tabs.
let opening
function db() {
  return (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('chidoku-r4-local-v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('learning')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
  }).catch((e) => {
    opening = null
    throw e
  }))
}

export async function transact(action) {
  const database = await db()
  return new Promise((resolve, reject) => {
    const tx = database.transaction('learning', action ? 'readwrite' : 'readonly')
    const store = tx.objectStore('learning')
    const read = store.get('edition')
    let result
    read.onsuccess = () => {
      try {
        const current = read.result ?? empty()
        rebuild(current)
        result = action ? transition(current, action) : current
        if (action && result !== current) store.put(result, 'edition')
      } catch (err) {
        tx.abort()
        reject(err)
      }
    }
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error ?? Error('本机写入失败'))
  })
}
