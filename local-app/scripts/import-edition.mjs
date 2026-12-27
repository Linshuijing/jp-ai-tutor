import { readFile, writeFile, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { compilePacks } from '../src/edition/packs.mjs'
import { library } from '../src/edition/lookup.mjs'
import { registry } from '../prototypes/r3/knowledge/registry.mjs'

const path = new URL('../src/edition/packs.json', import.meta.url)
const current = await readFile(path, 'utf8')
const packs = JSON.parse(current)
const args = process.argv.slice(2)
const append = args[0] === '--append'
if (append) args.shift()
if (append && !args.length) throw Error('请指定待导入 JSON 文件')
for (const filename of args) {
  const batch = JSON.parse((await readFile(filename, 'utf8')).replace(/^\uFEFF/, ''))
  if (!Array.isArray(batch) || !batch.length) throw Error('材料应为非空数组')
  for (const pack of batch) {
    if (pack.entries.some((u) => u.modelUse !== undefined))
      throw Error('新导入词条仅限本机，不能随包授予模型权限')
    for (const r of [...pack.annotations.map((a) => a.range), ...pack.questions.map((q) => q.evidence)]) {
      if (r.start === undefined && r.end === undefined) {
        const line = pack.snapshot.paragraphs[r.p]
        const start = line.indexOf(r.quote)
        if (start === -1 || line.lastIndexOf(r.quote) !== start)
          throw Error('引文缺失或不唯一，请明确标注起止坐标')
        Object.assign(r, { start, end: start + r.quote.length })
      }
    }
    packs.push(pack)
  }
}
const { books, additions } = compilePacks(
  packs,
  library.filter((a) => !a.marks),
  registry,
)
if (append) {
  if (current !== (await readFile(path, 'utf8'))) throw Error('材料已变动，请重新检查')
  const tmp = new URL('packs-' + randomUUID() + '.tmp', path)
  await writeFile(tmp, JSON.stringify(packs, null, 2) + '\n', { flag: 'wx' })
  await rename(tmp, path)
}
console.log(
  append ? '已追加' : '仅校验',
  books.length,
  '篇',
  additions.length,
  '个新增用法',
  books.reduce((n, b) => n + b.marks.length, 0),
  '处标注',
  books.reduce((n, b) => n + b.questions.length, 0),
  '道题',
)
