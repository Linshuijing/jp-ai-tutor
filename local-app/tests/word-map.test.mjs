import test from 'node:test'
import assert from 'node:assert/strict'
import { core, groupHeads } from '../src/edition/catalog.mjs'
import { neighborhood } from '../src/edition/neighbors.mjs'
import { noteParts, mentions } from '../src/edition/note-routing.mjs'

test('???????????????????????', () => {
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

test('????????????????????????', () => {
  assert.deepEqual(noteParts('?? [[??]]??? [[???]]?'), [
    { text: '?? ' },
    { term: '??' },
    { text: '??? ' },
    { term: '???' },
    { text: '?' },
  ])
  assert.equal(noteParts('????').length, 1)
  assert.deepEqual(
    mentions([{ id: 'n1', title: '??', text: '?? [[??]]' }], '??').map((x) => x.id),
    ['n1'],
  )
})
