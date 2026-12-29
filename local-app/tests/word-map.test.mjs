import test from 'node:test'
import assert from 'node:assert/strict'
import { core, groupHeads } from '../src/edition/catalog.mjs'
import { neighborhood } from '../src/edition/neighbors.mjs'
import { noteParts, mentions } from '../src/edition/note-routing.mjs'

test('关联词不重复、不自连，最多展示二十个邻居', () => {
  const links = neighborhood(core)
  const cards = groupHeads(core.map((x) => x.card)).flat()
  const card = cards.find((x) => x.links?.length && links(x).length)
  assert(card)
  const edges = links(card)
  assert(edges.length > 0)
  assert(edges.every((x) => x.card.id !== card.id))
  assert.equal(new Set(edges.map((x) => x.card.title)).size, edges.length)
  assert(edges.length <= 20)
})

test('笔记保留日语双向链接与周围文本', () => {
  assert.deepEqual(noteParts('复习 [[お得]]，比较 [[そうだ]]。'), [
    { text: '复习 ' }, { term: 'お得' }, { text: '，比较 ' }, { term: 'そうだ' }, { text: '。' },
  ])
  assert.equal(noteParts('没有链接').length, 1)
  assert.deepEqual(mentions([{ id: 'n1', title: '折扣', text: '看看 [[お得]]' }], 'お得').map(x => x.id), ['n1'])
})
