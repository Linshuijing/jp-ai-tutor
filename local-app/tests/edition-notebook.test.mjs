import test from 'node:test'
import assert from 'node:assert/strict'
import { book, example, entries, library } from '../src/edition/lookup.mjs'
import { readingSelection } from '../src/edition/reading-guide.mjs'
import { core, contextNote, textCards, nearby, indexCards } from '../src/edition/catalog.mjs'
import {
  fieldsOf,
  fromCard,
  fromSelection,
  listNotes,
  searchNotes,
  grammarMatches,
  blank,
  validateFields,
} from '../src/edition/notebook.mjs'
import { transition, empty, plan } from '../src/edition/study.mjs'
import { exportBackup, readBackup, mergeBackup } from '../src/edition/backup.mjs'

const add = (data, item) => transition(data, { type: 'collect', item, id: item.id })
const edit = (data, n, patch) =>
  transition(data, { type: 'editNote', previous: n, id: n.id, fields: { ...fieldsOf(n), ...patch } })
const save = (data, id) => transition(data, { type: 'save', result: example(id) })
const remove = (data, n) => transition(data, { type: 'discard', id: n.id, previous: n })
const roundtrip = async (d) => (await readBackup(await exportBackup(d))).data
test('the dictionary contains no teaching exercise identities or curated demonstration section', () => {
  assert.equal(core.length, textCards.length)
  assert.ok(core.every((x) => !entries.some((u) => u.target.usageId === x.card.id)))
  assert.deepEqual(new Set(core.map((x) => x.card.kind)), new Set(['词汇', '语法', '活用', '搭配']))
})
test('classify all annotated passages, dictionary entries, and old usage identities', () => {
  for (const card of textCards) {
    validateFields(fieldsOf(fromCard(card)))
    for (const { anchor } of card.refs) {
      const a = book(anchor.articleId),
        s = anchor.raw[0]
      const hit = nearby(a, s.p, s.start, s.end).find(
        (x) => x.card === card && x.span.start === s.start && x.span.end === s.end,
      )
      assert.equal(fromSelection(contextNote(hit)).id, fromCard(card).id)
    }
  }
  for (const a of library)
    for (const [p, t] of a.snapshot.paragraphs.entries()) {
      assert.equal(fromSelection(readingSelection(a, p, 0, t.length)).category, '句子')
    }
  for (const u of entries) validateFields(fieldsOf(fromSelection(example(u.target.usageId))))
  const n = fromSelection(readingSelection(book('n2-58'), 2, 20, 23))
  assert.deepEqual([n.title, n.category, n.pos], ['お得', '单词', '形容动词'])
  assert.equal(fromSelection(example('H2')).pos, '接续词')
  assert.equal(fromSelection(example('F1')).category, '词组')
  assert.equal(fromSelection(example('A4')).category, '语法')
  assert.equal(fromSelection(example('C2')).title, '電話をかける')
})
test('add another occurrence, preserve manual changes, filter notes and reject stale edits', async () => {
  const c = textCards.find((c) => c.title === '写真' && c.refs.length > 1)
  const item = fromCard(c)
  let d = add(empty(), item)
  d = edit(d, listNotes(d)[0], { text: '照片的用法', pos: '名词' })
  for (const r of [...c.refs, c.refs[0]]) d = add(d, { ...item, sources: [r.anchor] })
  const [n] = listNotes(d)
  assert.equal(n.sources.length, c.refs.length)
  assert.equal(n.text, '照片的用法')
  assert.equal(searchNotes([n], '照片', '单词', '名词').length, 1)
  assert.equal(searchNotes([n], '', '单词', '副词').length, 0)
  assert.throws(() => remove(d, item), /其他窗口/)
  assert.deepEqual(await roundtrip(d), d)
  assert.equal(listNotes(remove(d, n)).length, 0)
  assert.deepEqual(plan(d, 0).queue, [])
})
test('legacy clips and active notes stay editable and keep original FSRS history', async () => {
  let d = save(empty(), 'D1')
  const hit = readingSelection(book('rain'), 0, 0, book('rain').snapshot.paragraphs[0].length)
  d = transition(d, { type: 'clip', result: hit })
  d = transition(d, {
    type: 'rate',
    id: 'D1',
    attempt: 'a',
    revision: 0,
    at: 100000,
    grade: 3,
    phase: 'grade',
  })
  const before = plan(d, 100000).cards[0].due
  const old = await roundtrip(d)
  const [n, clip] = listNotes(old)
  d = edit(old, n, { text: '消息来源', link: 'db:grammar', title: 'そうだ（传闻）' })
  d = edit(d, clip, { text: '原句批注' })
  assert.equal(d.clips.length, 0)
  assert.equal(listNotes(d).length, 2)
  assert.deepEqual(d.rows, old.rows)
  assert.equal(plan(d, 100000).cards[0].due, before)
  assert.deepEqual(await roundtrip(d), d)
  const merged = mergeBackup(empty(), d, empty())
  assert.deepEqual(listNotes(merged), listNotes(d))
  assert.equal(mergeBackup(merged, d, merged), merged)
  const paused = remove(
    d,
    listNotes(d).find((x) => x.id === n.id),
  )
  assert.equal(plan(paused, 100000).cards.length, 0)
  assert.equal(listNotes(save(paused, 'D1')).find((x) => x.id === n.id).text, '消息来源')
})
test('free notes and unmapped selections remain separate and never bind by identical title', async () => {
  const item = { ...blank, id: 'manual:abc', title: 'ある', category: '待整理', sources: [] }
  const d = add(save(save(empty(), 'A1'), 'A2'), item)
  assert.equal(listNotes(d).length, 3)
  assert.equal(d.favorites.length, 2)
  const next = edit(d, item, { category: '单词', pos: '连体词' })
  assert.throws(() => mergeBackup(d, next, d), /不同的笔记/)
  assert.throws(() => edit(d, item, { category: 'other' }))
  assert.deepEqual(await roundtrip(next), next)
  const unknown = fromSelection(readingSelection(book('rain'), 0, 0, 4))
  assert.equal(unknown.category, '待整理')
  assert.equal(unknown.title, '駅の裏に')
})
test('grammar lookup keeps hearsay and appearance separate and recognizes discontinuous forms', () => {
  const index = indexCards(
    ['そうだ（传闻）', 'そうだ（样态）', '〜ば〜ほど'].map((title, i) => ({
      title,
      id: 'db:' + i,
      kind: '语法',
    })),
  )
  for (const [i, id] of ['D1', 'D2', 'G1'].entries())
    assert.deepEqual(
      grammarMatches(index, fromSelection(example(id))).map((c) => c.id),
      ['db:' + i],
    )
})

import { extractImages, checkImages, modelResult } from '../scripts/edition-vision.mjs'
test('image drafts only use editable note fields and a single atomic import keeps separate meanings', async () => {
  const image =
    'data:image/jpeg;base64,' +
    Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(50), Buffer.from([255, 217])]).toString(
      'base64',
    )
  const body = { action: 'images', instruction: '', images: [image] }
  const { notes, skipped } = await extractImages(body, async (_, parts) => {
    assert.equal(parts[1].image_url.url, image)
    return {
      notes: [
        { title: 'ある', category: '单词', pos: '动词', meaning: '存在', id: 'usage:A1', link: 'db:x' },
        { title: 'ある', category: '单词', pos: '连体词', meaning: '某个' },
        { title: 'ようになる', category: '语法' },
        { title: '？', category: '未知' },
        null,
      ],
    }
  })
  assert.equal(skipped, 1)
  assert.equal(notes[3].category, '待整理')
  const items = notes.map((n, i) => ({ ...n, id: 'manual:' + i }))
  const data = transition(empty(), { type: 'importNotes', items })
  assert.equal(data.notebook.length, 4)
  assert.equal(data.notebook[0].link, '')
  assert.equal(data.rows.length + data.favorites.length, 0)
  assert.deepEqual((await readBackup(await exportBackup(data))).data, data)
  assert.throws(
    () =>
      transition(data, {
        type: 'importNotes',
        items: [
          { ...items[0], id: 'manual:new', title: '猫' },
          { ...items[1], id: 'manual:duplicate' },
        ],
      }),
    /重复/,
  )
  assert.equal(data.notebook.length, 4)
  for (const images of [[], [image.slice(0, -8)], ['http://example.invalid'], Array(5).fill(image)])
    assert.throws(() => checkImages({ ...body, images }))
  assert.deepEqual(modelResult('```json\n{"notes":[]}\n```', true), { notes: [] })
})

import { groupNotes, senseOptions, readingNote } from '../src/edition/notebook.mjs'
test('sense notes retain identity across reordered glosses, group for display and preserve backup', async () => {
  const c = {
    id: 'db:case',
    title: '中',
    kind: '词汇',
    pos: ['名词'],
    reads: ['なか', 'ちゅう'],
    senses: ['里面', '期间', '里面'],
  }
  const [a, b] = senseOptions(c)
  assert.notEqual(a.id, b.id)
  assert.equal(senseOptions({ ...c, senses: ['期间', '里面'] })[1].id, a.id)
  assert.equal(a.reading, '')
  const d = add(add(empty(), a), b)
  assert.equal(groupNotes(listNotes(d)).length, 1)
  assert.equal(listNotes(d).length, 2)
  assert.equal(plan(d, 0).cards.length, 0)
  assert.deepEqual((await readBackup(await exportBackup(d))).data, d)
})
test('actual contextual glosses reuse their own dictionary sense and keep sources', () => {
  let n = 0
  for (const card of textCards) {
    const choices = senseOptions(card)
    for (const ref of card.refs) {
      const a = ref.anchor,
        s = a.raw[0]
      const item = readingNote(contextNote({ card, ref, span: s }))
      assert.deepEqual(item.sources, [a])
      if (choices.length > 1 && ref.meaning) {
        const match = choices.find((x) => x.meaning === ref.meaning.trim())
        if (match) {
          assert.equal(item.id, match.id)
          n++
        }
      }
    }
  }
  assert.ok(n > 0)
})

import { overlay } from '../scripts/approved-senses.mjs'
test('approved aliases combine dictionary and article sources without losing different senses', async () => {
  const base = { kind: '词汇', title: 'お得', id: 'db:d7ce49a4ce5ac38874db' }
  const [n] = senseOptions(overlay(base))
  const note = readingNote(readingSelection(book('n2-58'), 2, 20, 23))
  assert.equal(n.id, note.id)
  const data = add(add(empty(), n), note)
  assert.equal(listNotes(data).length, 1)
  assert.equal(listNotes(data)[0].sources.length, 1)
  const options = senseOptions(overlay({ ...base, title: 'ある', id: 'db:3e73d866c969c91eefd2' }))
  assert.deepEqual(
    options.map((n) => n.pos),
    ['动词', '连体词'],
  )
  assert.notEqual(options[0].id, options[1].id)
  assert.equal(overlay({ ...base, title: '異なる' }).meanings, undefined)
  assert.deepEqual((await readBackup(await exportBackup(data))).data, data)
})

import { noteIndex, suggestNote, fillNote, linkedNotes } from '../src/edition/note-routing.mjs'
test('notes can inherit a word class without assuming a meaning or binding homographs', () => {
  const rows = [
    { id: 'db:1', title: 'ある', kind: '词汇', pos: ['动词'], reads: ['ある'], senses: ['存在'] },
    { id: 'db:2', title: 'ある', kind: '词汇', pos: ['连体词'], reads: ['ある'], senses: ['某个'] },
  ]
  const index = noteIndex(rows.map((card) => ({ card })))
  const n = { ...blank, title: 'ある', meaning: '原笔记' }
  assert.equal(suggestNote(index, n).pos, '')
  assert.deepEqual(fillNote(index, n), n)
  const one = noteIndex([{ card: rows[0] }])
  assert.deepEqual(fillNote(one, n), { ...n, pos: '动词' })
  assert.equal(fillNote(one, { ...n, pos: '自定义' }).pos, '自定义')
  assert.deepEqual(linkedNotes([{ ...n, id: 'manual:a' }], rows[0]), [])
  const linked = { ...n, id: 'manual:a', link: 'db:2' }
  assert.deepEqual(linkedNotes([linked], rows[1]), [linked])
  assert.deepEqual(linkedNotes([linked], rows[0]), [])
})
test('phrases, grammar and sentences stay whole and explicit categories survive suggestions', () => {
  for (const [kind, category] of [
    ['搭配', '词组'],
    ['语法', '语法'],
  ]) {
    const card = { id: 'db:x', title: '風邪を引く', kind, reads: [], pos: [] }
    const index = noteIndex([{ card }])
    const n = { ...blank, title: card.title, category: '待整理' }
    assert.equal(fillNote(index, n).category, category)
    assert.equal(fillNote(index, { ...n, category: '句子' }).category, '句子')
  }
  assert.equal(fillNote(new Map(), { ...blank, title: '雪が降る。', category: '待整理' }).category, '句子')
})

test('missing labels do not contradict an attested word class; actual conflicts stay undecided', () => {
  const draft = { ...blank, title: '図書室' }
  const lookup = (positions) =>
    noteIndex(positions.map((pos, i) => ({ card: { id: 'db:' + i, kind: '词汇', title: draft.title, pos } })))
  assert.equal(fillNote(lookup([['名词'], []]), draft).pos, '名词')
  assert.equal(fillNote(lookup([[], []]), draft).pos, '')
  assert.equal(fillNote(lookup([['名词'], ['副词'], []]), draft).pos, '')
})
