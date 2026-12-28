import test from 'node:test'
import assert from 'node:assert/strict'
import { book, library, hints, confirm } from '../src/edition/lookup.mjs'
import {
  nearby,
  textCards,
  core,
  findCards,
  forms,
  indexCards,
  contextNote,
} from '../src/edition/catalog.mjs'
import { readingSelection } from '../src/edition/reading-guide.mjs'
import { empty, transition } from '../src/edition/study.mjs'
import { exportBackup, readBackup } from '../src/edition/backup.mjs'
import { exercise } from '../scripts/edition-ai.mjs'
import { tutorAllowed } from '../src/edition/tutor.mjs'
import { validateAnchor } from '../prototypes/r2/contracts/validate.mjs'

test('all indexed occurrences point back to a versioned slice and do not assign learning IDs', () => {
  let n = 0
  for (const card of textCards)
    for (const { anchor } of card.refs) {
      const a = book(anchor.articleId),
        [s] = anchor.raw
      validateAnchor(anchor, a.snapshot)
      const hit = nearby(a, s.p, s.start, s.end).find(
        (h) => h.card === card && h.span.start === s.start && h.span.end === s.end,
      )
      assert.ok(hit, card.title)
      assert.equal(contextNote(hit).target, undefined)
      if (a.rows) n++
    }
  assert.equal(n, 1877)
  const links = textCards.flatMap((c) => c.links ?? [])
  assert.equal(links.length, 70)
  for (const link of links) assert.ok(textCards.some((c) => c.id === link.id))
  assert.ok(textCards.every((c) => c.senses.length > 0))
})

test('all original paragraphs and N2 annotated words expose the teaching layers', () => {
  let words = 0
  for (const a of library) {
    const verified = hints(a)
    for (const [p, t] of a.snapshot.paragraphs.entries()) {
      if (a.rows) {
        const row = a.rows[p]
        for (const w of row.words.filter((w) => w.entry)) {
          const start = w.start - row.start,
            end = w.end - row.start
          assert.ok(
            nearby(a, p, start, end).some(
              (h) => h.card.kind === '词汇' && h.span.start === start && h.span.end === end,
            ),
          )
          words++
        }
      } else {
        for (let i = 0; i < t.length; i++) {
          if (/[、。「」！？]/u.test(t[i])) continue
          const r = readingSelection(a, p, i, i + 1)
          assert.ok(r.target || r.gloss || r.candidates.length, a.title + t.slice(i, i + 5))
        }
      }
    }
    for (const h of verified) assert.deepEqual(confirm(h).target, h.target)
  }
  assert.equal(words, 1746)
})
test('a full lexical selection retains the internal grammar as a separate option', () => {
  const article = book('n2-60'),
    result = readingSelection(article, 8, 0, 3)
  assert.equal(result.gloss.lemma, '世界中')
  assert.equal(result.target, undefined)
  assert.ok(
    hints(article).some(
      (h) => h.target.usageId === 'B2' && h.expanded.some((s) => s.p === 8 && s.start === 2 && s.end === 3),
    ),
  )
})

test('nested verb, phrase, grammar and conjugation remain independently accessible', () => {
  const a = book('radio'),
    t = a.snapshot.paragraphs[0],
    i = t.indexOf('引いて')
  const r = readingSelection(a, 0, i, i + 3)
  assert.equal(r.gloss.lemma, '引く')
  assert.ok(hints(a).some((h) => h.target.usageId === 'F1'))
  const f = nearby(book('n2-58'), 2, 20, 23)
  assert.equal(f[0].card.title, 'お得')
  assert.ok(f.some((h) => h.card.kind === '活用'))
  assert.deepEqual(
    hints(book('rain'))
      .find((h) => h.target.usageId === 'G1')
      .markers.map((m) => m.quote),
    ['ば', 'ほど'],
  )
})
test('partial word clip with expanded original span survives a backup without creating a review', async () => {
  const a = book('rain'),
    t = a.snapshot.paragraphs[0],
    i = t.indexOf('図書室')
  const r = readingSelection(a, 0, i + 1, i + 2)
  assert.equal(r.expanded[0].quote, '図書室')
  assert.equal(r.raw[0].quote, '書')
  const d = transition(empty(), { type: 'clip', result: r })
  assert.deepEqual((await readBackup(await exportBackup(d))).data, d)
  assert.equal(d.rows.length, 0)
  assert.equal(d.favorites.length, 0)
})
test('search preserves alternate analyses, readings, POS and JLPT levels', () => {
  const index = indexCards(
    [
      ['行く', 'v5k-s,vi'],
      ['行う', 'v5u,vt'],
      ['食べる', 'v1,vt'],
      ['泳ぐ', 'v5g'],
      ['綺麗', 'adj-na'],
    ].map(([title, pos]) => ({ title, pos: [pos], kind: '词汇', id: 'db:' + title, levels: ['N5'] })),
  )
  assert.deepEqual(
    findCards(index, '行った').map((c) => c.title),
    ['行く', '行う'],
  )
  assert.equal(findCards(index, '食べました', '词汇', 'N5', '动词')[0].title, '食べる')
  assert.equal(findCards(index, '泳いだ')[0].title, '泳ぐ')
  assert.equal(findCards(index, '綺麗な')[0].title, '綺麗')
  assert.equal(findCards(index, '', '词汇', 'N2').length, 0)
  assert.equal(findCards(core, 'ｵﾄｸﾅ')[0].title, 'お得')
  assert.ok(findCards(core, '图书室').some((c) => c.title === '図書室'))
  for (const [t, te] of [
    ['見上げる', '見上げて'],
    ['掛ける', '掛けて'],
    ['出てくる', '出てきて'],
  ])
    assert.equal(forms(textCards.find((c) => c.title === t))['て形'], te)
})
test('tutor only sends the selected original paragraph with bounded conversation and checked evidence', async () => {
  const body = {
    action: 'tutor',
    articleId: 'rain',
    articleVersion: '1',
    raw: [{ p: 0, start: 0, end: 1, quote: '駅' }],
    question: '这是什么？',
    history: [{ question: '请解释', answer: '好的' }],
  }
  assert.equal(library.filter(tutorAllowed).length, 6)
  const result = await exercise({ ...body, privateNotes: 'secret' }, async (_, input) => {
    assert.equal(input.paragraph, book('rain').snapshot.paragraphs[0])
    assert.equal(input.privateNotes, undefined)
    assert.deepEqual(input.history, body.history)
    return { answer: '车站', quote: '駅の裏', extra: 'ignored' }
  })
  assert.deepEqual(result, { answer: '车站', quote: '駅の裏' })
  let calls = 0
  for (const bad of [
    { articleId: 'n2-58' },
    { articleVersion: '2' },
    { raw: [{ p: 0, start: 1, end: 2, quote: '駅' }] },
    { history: Array(4).fill(body.history[0]) },
  ]) {
    await assert.rejects(
      exercise({ ...body, ...bad }, async () => {
        calls++
      }),
    )
  }
  assert.equal(calls, 0)
  await assert.rejects(exercise(body, async () => ({ answer: '车站', quote: '雨' })))
})

import { questionPages, locationLabel } from '../src/edition/lookup.mjs'
import { groupHeads, passageTerms } from '../src/edition/catalog.mjs'
import { fromSelection } from '../src/edition/notebook.mjs'

test('every question stem and option has its own recoverable source without moving body offsets', async () => {
  const labels = new Set()
  let data = empty()
  for (const page of questionPages) {
    const { paragraphs, articleId } = page.snapshot
    assert.equal(book(articleId), page)
    assert.notEqual(page.snapshot, book(page.parentId).snapshot)
    assert.equal(tutorAllowed(page), page.parentId.startsWith('pack-'))
    for (const [p, t] of paragraphs.entries()) {
      const label = locationLabel(page, p)
      labels.add(page.snapshot.materialFamilyId + label)
      assert.match(label, p % 5 ? /选项/ : /题干/)
      const r = readingSelection(page, p, 0, t.length)
      const item = fromSelection(r)
      assert.equal(item.title, t)
      assert.ok(item.meaning)
      assert.equal(item.category, '句子')
      data = transition(data, { type: 'collect', item, id: item.id })
    }
  }
  assert.equal(labels.size, 125)
  assert.equal(data.notebook.length, 135)
  assert.deepEqual((await readBackup(await exportBackup(data))).data, data)
})
test('group by heading only for display, retain distinct senses, scripts and ids', () => {
  const cards = ['ある', 'ある', '～そうだ', 'そうだ', 'カキ', 'かき'].map((title, i) => ({
    title,
    id: (i === 1 ? 'db:' : 'sample:') + i,
  }))
  const groups = groupHeads(cards)
  assert.equal(groups.length, 4)
  assert.deepEqual(
    groups[0].map((x) => x.id),
    ['db:1', 'sample:0'],
  )
  assert.equal(groups.flat().length, cards.length)
})
test('question lookup keeps repeated word positions and exact option excerpts', () => {
  const a = book('n2-55-questions'),
    text = a.snapshot.paragraphs[4]
  const hits = passageTerms(core, text, 0, text.length)
  assert.ok(hits.length)
  for (const h of hits) assert.equal(text.slice(h.start, h.end), h.quote)
  assert.deepEqual(passageTerms(core, text, hits[0].start, hits[0].start + 1), [hits[0]])
})

import { classify } from '../src/edition/taxonomy.mjs'
import { attachGroups } from '../scripts/local-lexicon.mjs'
test('cross-filter conjugation, direction and word formation; reverse links are distinct', () => {
  const cards = [
    '書く',
    '書き込む',
    '込む',
    '開く',
    '開ける',
    '運動',
    '出来る',
    '生み出す',
    '生む',
    '出す',
  ].map((title, i) => ({
    title,
    id: 'db:' + i,
    kind: '词汇',
    pos: [
      ['v5k,vt', '他动1', 'v5m,vi', '自他动1', '他动2', '名·自动3', '动词', '他动1', '他动1', '他动1'][i],
    ],
  }))
  const index = indexCards(cards),
    records = classify(index),
    at = (i) => records.get(cards[i].id)
  assert.deepEqual(at(1).parts, [{ a: '書く', b: '込む', stem: '書き', sure: true }])
  assert.ok(at(1).tags.has('一类 · 五段') && at(1).tags.has('他动词'))
  assert.equal(at(0).relations[0].type, '作前项')
  assert.equal(at(2).relations[0].type, '作后项')
  assert.ok(at(3).tags.has('自他均有记录'))
  assert.equal(at(4).relations[0].title, '開く')
  assert.ok(at(5).tags.has('サ变名词'))
  assert.equal(at(6).parts.length, 0)
  assert.ok(at(7).tags.has('复合候选') && !at(7).tags.has('复合动词'))
})
test('legacy comparisons require matching reading and remain separate from study IDs', () => {
  const cards = ['あく', 'ひらく'].map((r, i) => ({
    id: 'db:' + i,
    title: '開く',
    kind: '词汇',
    reads: [r],
    pos: ['动词'],
  }))
  attachGroups(cards, [{ title: '開く', reading: 'あく', groups: [{ id: 'g', types: ['form'] }] }])
  const records = classify(indexCards(cards))
  assert.ok(records.get('db:0').tags.has('同形异读'))
  assert.equal(records.get('db:1').groups.length, 0)
  assert.equal(cards[0].id, 'db:0')
})

test('semantic links preserve part of speech, polarity and pending evidence', () => {
  const index = indexCards(
    ['大きい', '小さい', '電話', 'かける', '読む', '読む', 'ながら'].map((title, i) => ({
      id: 'db:' + i,
      title,
      reads: i === 4 || i === 5 ? ['よむ'] : [],
      kind: i === 6 ? '语法' : '词汇',
      pos: [['形容词', '形容词', '名词', '动词', 'v5m,vt', '动词', ''][i]],
    })),
  )
  const records = classify(index),
    at = (i) => records.get('db:' + i)
  assert.ok(at(0).tags.has('反义') && at(1).relations.some((r) => r.title === '大きい'))
  assert.ok(at(2).frames.some((f) => f.others.includes('かける')))
  assert.ok(at(5).tags.has('自他待定') && !at(5).tags.has('他动词') && at(5).suggestions.includes('他动词'))
  assert.ok(at(6).tags.has('时间顺序') && at(6).tags.has('转折让步'))
})

test('湧き出る keeps one lexical identity even in attributive use', () => {
  const card = textCards.find(c => c.id === 'sample:8f65333a5fcdc8f3')
  const record = classify(core).get(card.id)
  for (const tag of ['二类 · 一段', '自动词', '复合动词']) assert.ok(record.tags.has(tag))
  assert.deepEqual(record.parts, [{a:'湧く',stem:'湧き',b:'出る',sure:true}])
  assert.equal(forms(card).た形, '湧き出た')
  for (const text of ['湧き出る水','湧き出た水','湧き出ない水']) {
    const hits = passageTerms(core, text, 1, 2)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].quote, text.slice(0,-1))
    assert.ok(hits[0].cards.includes(card))
  }
})

test('dictionary compound classification preserves source and sense IDs', async () => {
  const { overlay } = await import('../scripts/approved-senses.mjs')
  const card = { id: 'db:532bd8996854d62a7466', title: '湧き出る', kind: '词汇', pos: ['动词'] }
  assert.deepEqual(overlay(card), { ...card, pos: ['自动2'] })
  assert.equal(forms(overlay(card)).ない形, '湧き出ない')
  assert.deepEqual(card.pos, ['动词'])
  assert.deepEqual(overlay({...card,id:'db:unknown'}).pos, ['动词'])
})
