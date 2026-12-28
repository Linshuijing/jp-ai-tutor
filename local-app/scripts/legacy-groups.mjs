// Import only static word and contrast fields. Never evaluate the page or copy study state.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const page = readFileSync(process.argv[2], 'utf8')
function data(name) {
  const line = page
    .split('const ' + name + ' = ')[1]
    ?.split('\n')[0]
    .trim()
    .replace(/;$/, '')
  return JSON.parse(line)
}
const words = data('WORDS'),
  groups = data('CONF').groups
const byId = new Map(words.map((w) => [w.id, w]))
const result = words.map((w) => ({
  title: w.word,
  reading: w.reading,
  category: w.category,
  origin: w.memo?.s,
  rule: w.memo?.r,
  groups: groups
    .filter((g) => g.m.some((m) => m.w === w.id))
    .map((g) => ({
      id: g.id,
      types: g.t,
      title: g.c,
      contrast: g.d,
      tip: g.s,
      members: g.m.map((m) => ({
        title: byId.get(m.w)?.word,
        reading: byId.get(m.w)?.reading,
        usage: m.u,
        pos: m.p,
        example: m.e,
      })),
    })),
}))
mkdirSync('.private', { recursive: true })
writeFileSync('.private/legacy-groups.json', JSON.stringify(result))
console.log(words.length, groups.length)
