import test from 'node:test'
import assert from 'node:assert/strict'
import { project, parse, groupRows, prompt, differences, solReview } from '../scripts/lexical-batches.mjs'
const card = {
  title: '湧き出る',
  id: 'private-ID',
  kind: '词汇',
  reads: ['わきでる'],
  pos: ['动词'],
  senses: ['private-gloss'],
  refs: ['private-quote'],
}
const rows = groupRows([{ card, classes: ['动词'] }], new Map())
test('prompt projects three fields without local keys or glosses', () => {
  assert.deepEqual(project(card), ['湧き出る', ['わきでる'], ['动词']])
  assert.doesNotMatch(prompt(rows), /private-/)
  for (const t of ['a\nb', 'a|b', 'https://host']) assert.throws(() => project({ ...card, title: t }))
})
test('only exact triples share a batch row, keep both local IDs', () => {
  const list = groupRows(
    [card, { ...card, id: 'two' }, { ...card, id: 'three', reads: [] }].map((card) => ({
      card,
      classes: [],
    })),
    new Map(),
  )
  assert.equal(list.length, 2)
  assert.deepEqual(list[0].ids, ['private-ID', 'two'])
})
test('order, duplicate, missing and malformed IDs and codes', () => {
  for (const s of ['', '1|动|-\n1|动|-', '2|动|-', '1|X|-', '1|名|-|多'])
    assert.throws(() => parse(s, rows))
  assert.equal(parse('2|名|-\n1|动|-', [...rows, ...rows])[0].labels[0], '动')
})
test('compound composition agreement does not hide conjugation error', () => {
  const [a, b] = ['五', '一'].map((c) => parse('1|动' + c + '自复|湧く+湧き+出る', rows)[0])
  assert.deepEqual(differences(a, b), ['活用'])
  assert.ok(solReview(rows[0], a, b))
  assert.equal(parse('1|动一自复|湧く+湧い+出る', rows)[0].parts, null)
})
