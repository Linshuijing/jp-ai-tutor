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
test('a full lexical selection retains the internal grammar as a separate option',()=>{
  const article=book('n2-60'), result=readingSelection(article,8,0,3)
  assert.equal(result.gloss.lemma,'世界中')
  assert.equal(result.target,undefined)
  assert.ok(hints(article).some(h=>h.target.usageId==='B2'&&h.expanded.some(s=>s.p===8&&s.start===2&&s.end===3)))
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
