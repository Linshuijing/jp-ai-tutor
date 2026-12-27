import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { validateSnapshot } from '../../r2/contracts/validate.mjs'

// No input path or split selector. Pin the public development corpus, allowing Git CRLF.
export function publicRows() {
  const data = readFileSync(new URL('../../../eval/dev-seven.jsonl',import.meta.url),'utf8').replaceAll('\r\n','\n')
  if (createHash('sha256').update(data).digest('hex') !==
      '8766746028486c204147e9dbff92132e2f3b12979c9a71f4dde1c532e1ed316b') throw Error('public fixture changed')
  const rows = data.trimEnd().split('\n').map(line => JSON.parse(line))
  if (rows.length !== 16 || new Set(rows.map(r => r.group)).size !== 7) throw Error('invalid dev manifest')
  for (const {split,snapshot} of rows) {
    validateSnapshot(snapshot)
    if (split !== 'dev' || !snapshot.rights.basis || !snapshot.rights.uses.includes('offline-eval'))
      throw Error('unauthorized fixture')
  }
  return rows
}

export function publicInputs() {
  return publicRows().map(({snapshot,raw}) => ({snapshot,raw}))
}
