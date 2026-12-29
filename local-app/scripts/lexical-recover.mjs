// Offline only. Retain the provider reply and never replace an accepted batch.
import { readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { parse, hash, models, prompt } from './lexical-batches.mjs'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

export function canonical(text, rows) {
  const lines = text.trim().split(/\r?\n/)
  assert.equal(lines.length, rows.length)
  const normalized = lines
    .map((line) => {
      const fields = line.split('|')
      while (fields.length > 3 && fields.at(-1) === '') fields.pop()
      assert.equal(fields.length, 3)
      fields[1] = fields[1]
        .replace(/[·・]/g, '')
        .replace(/時/g, '时')
        .replace(/ナ形/g, 'ナ')
        .replace(/イ形|形イ/g, '形')
        .replace(/組/g, '组')
        .replace(/^接续词?$/, '连')
        .replace(/动3/g, '动三')
        .replace(/^名自他3$/, '名动自他三')
      return fields.join('|')
    })
    .join('\n')
  return { normalized, items: parse(normalized, rows) }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2]
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
  const { rows, version } = read(join(dir, 'manifest.json'))
  assert.equal(hash(rows), version)
  for (const [name, id] of read(join(dir, 'summary.json')).invalid) {
    if (name === 'sol') continue
    assert(['qwen', 'ds'].includes(name) && /^\d{4}$/.test(id))
    const file = join(dir, name, id + '.json')
    if (existsSync(file)) continue
    const batch = rows.slice(Number(id) * 50, Number(id) * 50 + 50),
      selection = batch.map((_, i) => i)
    const model = models[name],
      digest = hash([model, prompt(batch), selection])
    assert.equal(read(file + '.bad').digest, digest)
    const raw = readFileSync(file + '.txt', 'utf8')
    let result
    try {
      result = canonical(raw, batch)
    } catch {
      console.log(name, id, '保留待审')
      continue
    }
    console.log(name, id, '仅格式修正', result.items.length)
    if (process.argv[3] !== '--apply') continue
    writeFileSync(file + '.before-normalization', raw, { flag: 'wx' })
    writeFileSync(file + '.normalized', result.normalized, { flag: 'wx' })
    renameSync(file + '.normalized', file + '.txt')
    writeFileSync(
      file + '.recovered',
      JSON.stringify({ model, digest, selection, items: result.items, normalizedFrom: hash(raw) }),
      { flag: 'wx' },
    )
    renameSync(file + '.recovered', file)
  }
}
