import test from 'node:test'
import assert from 'node:assert/strict'
import { core, findCards, indexCards, passageTerms, wordSurfaces } from '../src/edition/catalog.mjs'
import {
  readingTerms,
  sourceOf,
  concordance,
  filterExamples,
  formGuide,
} from '../src/edition/reading-terms.mjs'
import { senseOptions } from '../src/edition/notebook.mjs'
import { registerArchive, archive } from '../src/edition/jlpt.mjs'
import { book, context } from '../src/edition/lookup.mjs'
import { empty, transition } from '../src/edition/study.mjs'
import { exportBackup, readBackup } from '../src/edition/backup.mjs'
import { validateAnchor } from '../prototypes/r2/contracts/validate.mjs'

const word = (title, pos) => ({ id: 'db:' + title, title, kind: '词汇', pos: [pos], senses: ['示意释义'] })
const pattern = (title) => ({ id: 'db:grammar-' + title, title, kind: '语法' })
const words = [
  ['使う', 'v5u,vt'],
  ['考える', 'v1,vt'],
  ['行く', 'v5k-s'],
  ['行う', 'v5u'],
  ['泳ぐ', 'v5g'],
  ['申し込む', 'v5m'],
  ['利用', 'n,vs,vt'],
  ['読む', 'v5m'],
  ['来る', '动3'],
  ['勉強する', '动3'],
  ['湧き出る', '自动2'],
  ['見直す', 'v5s'],
  ['書く', '动1'],
  ['われ', '代词'],
  ['先生', 'n'],
  ['考え', '名詞'],
  ['ある', 'v5r'],
  ['について', '助詞'],
  ['高い', 'adj-i'],
  ['かける', 'v1'],
].map(([title, pos]) => word(title, pos))
const grammar = [
  '～ている',
  '〜てしまう / 〜ちゃう',
  '〜ば〜ほど',
  '〜なければならない',
  '〜について',
  '～ようになる',
  '〜かった',
].map(pattern)
const index = indexCards([...words, ...grammar])
const key = (s) => words.find((c) => c.title === s)
const inspect = (text, sub = text) => {
  const start = text.indexOf(sub)
  return readingTerms(index, text, start, start + sub.length)
}

test('分离词干与接续，活用正查、知识库反查、字内点按一致', () => {
  for (const [text, head] of [
    ['使われている', '使う'],
    ['使わせました', '使う'],
    ['考えられなかった', '考える'],
    ['考えさせる', '考える'],
    ['書けなかった', '書く'],
    ['考えていました', '考える'],
    ['湧き出ていた', '湧き出る'],
    ['申し込んでください', '申し込む'],
    ['泳いでしまった', '泳ぐ'],
    ['利用されています', '利用'],
    ['利用する', '利用'],
    ['勉強させた', '勉強する'],
    ['来られませんでした', '来る'],
    ['見直さなければ', '見直す'],
    ['書かずに', '書く'],
  ]) {
    const card = key(head)
    assert(wordSurfaces(card).has(text), text)
    assert(findCards(index, text).includes(card), text)
    const line = '𠮷「' + text + '」。'
    for (let i = 3; i < text.length + 3; i++) {
      const [hit] = passageTerms(index, line, i, i + 1)
      assert.equal(hit.quote, text)
      assert.equal(hit.start, 3)
      assert(hit.cards.includes(card))
    }
  }
  assert.deepEqual(formGuide(key('使う'), '使われている').path, ['使う', '使われる', '使われている'])
  assert.match(formGuide(key('考える'), '考えられなかった').note, /尊敬/)
})

test('活用尾残选与语法层同时可查，不将「われ」和「かった」误当作独立词义', () => {
  const partial = inspect('新聞でも使われている。', 'われ')
  assert.deepEqual(
    partial.words.map((x) => x.quote),
    ['使われている'],
  )
  assert.deepEqual(
    partial.expressions.map((x) => x.quote),
    ['ている'],
  )
  assert.equal(inspect('考えられなかった').expressions.length, 0)
  const a = inspect('泳いでしまった')
  assert.equal(a.words[0].cards[0].title, '泳ぐ')
  assert.equal(a.expressions[0].cards[0].title, '〜てしまう / 〜ちゃう')
  const b = inspect('見直さなければならない', 'なければ')
  assert.equal(b.words[0].cards[0].title, '見直す')
  assert.equal(b.expressions[0].quote, 'なければならない')
  assert.equal(inspect('ようになった').expressions[0].cards[0].title, '～ようになる')
})

test('同形动词、多来源与词法语法重合保留各自身份，未推断义项与调度', () => {
  const both = inspect('行った')
  assert.deepEqual(
    both.words[0].cards.map((c) => c.title),
    ['行く', '行う'],
  )
  assert.equal(both.words[0].target, undefined)
  assert.equal(inspect('について').expressions[0].cards[0].kind, '语法')
  assert.equal(inspect('について').words[0].cards[0].kind, '词汇')
  assert(!wordSurfaces(key('先生')).has('先生しました'))
  assert(!wordSurfaces(key('ある')).has('ない'))
  assert(!wordSurfaces(key('来る')).has('来れる'))
  assert(!wordSurfaces(key('勉強する')).has('勉強しずに'))
  assert.equal(passageTerms(core, '湧き出た水', 1, 2)[0].quote, '湧き出た')
})

test('分离「ば」和「ほど」两个标志，拒绝跨句、跨单元和无重复词干的拼接', () => {
  for (const s of ['読めば読むほど', '見れば見るほど', '高ければ高いほど', '勉強すれば勉強するほど']) {
    const [term] = inspect('𠮷「' + s + '」', 'ば').expressions
    assert.equal(term.quote, s)
    assert.deepEqual(
      term.markers.map((x) => x.quote),
      ['ば', 'ほど'],
    )
  }
  for (const s of ['読めば話すほど', '読めば。読むほど', '読めば\t読むほど', '読めば読む']) {
    assert(!inspect(s).expressions.some((x) => x.markers))
  }
})

const unit = (exam, n) => ({
  id: 'jlpt-' + exam.toLowerCase() + '-reading-0' + n,
  version: String(n).repeat(64),
  exam,
  title: '自拟用例',
  kind: '短篇',
  paragraphs: ['𠮷の字が使われている。使う。', '読めば読むほど分かる。', '見出し\t使った'],
  tables: [{ p: 2, columns: 2 }],
  questions: [
    { number: 55, stem: 'どれを使うか。', options: ['使う', '別の候補', '使った', '最後の候補'], answer: 1 },
  ],
})
registerArchive({ units: [unit('N1-2022-12', 1), unit('N2-2019-07', 2)] })
test('同一句同词多次出现按原坐标区分，独立统计篇、场与词形，选项不包含答案', () => {
  const hits = concordance(key('使う'), archive)
  assert.equal(hits.length, 12)
  assert.equal(
    new Set(hits.map(({ anchor: a }) => [a.articleId, a.raw[0].p, a.raw[0].start].join(':'))).size,
    12,
  )
  assert.equal(filterExamples(hits, { section: '选项', level: 'N1' }).rows.length, 2)
  assert.equal(filterExamples(hits, { section: '表格', year: '2019' }).rows.length, 1)
  assert.equal(filterExamples(hits, { section: '题干' }).papers, 2)
  assert.equal(filterExamples(hits, { surface: '使う' }).rows.length, 6)
  assert.equal(filterExamples(hits).units, 2)
  assert.equal(filterExamples(hits, { level: 'N2', year: '2022' }).rows.length, 0)
  for (const h of hits) {
    assert(!('answer' in h))
    validateAnchor(h.anchor, book(h.anchor.articleId).snapshot)
  }
  assert.equal(concordance(pattern('は'), archive), null)
  assert.equal(concordance(pattern('ば～ほど'), archive).length, 2)
  const a = hits[0].anchor
  assert.equal(a.raw[0].quote, '使われている')
  const quote = '𠮷の字が使われている。'
  const whole = { ...a, raw: [{ p: 0, start: 0, end: quote.length, quote }] }
  assert.equal(context(whole).text, whole.raw[0].quote)
})

test('选择义项后保留残选、补全、题目与正文出处，重复收藏防重，备份恢复不新增排期', async () => {
  const hits = concordance(key('使う'), archive)
  const line = book(hits[0].unit).snapshot
  const scope = hits[0].anchor.raw[0]
  const raw = { p: 0, start: scope.start + 1, end: scope.start + 3, quote: 'われ' }
  const a = sourceOf(line, 0, scope, raw)
  assert.equal(a.raw[0].quote, 'われ')
  assert.equal(a.expanded[0].quote, '使われている')
  assert.throws(() => sourceOf(line, 0, scope, { ...raw, quote: '改' }))
  assert.throws(() => validateAnchor(a, { ...line, articleVersion: 'another' }))
  const [note] = senseOptions(key('使う'))
  let data = empty()
  for (const source of [a, a, hits.find((h) => h.section === '选项').anchor]) {
    data = transition(data, { type: 'collect', id: note.id, item: { ...note, sources: [source] } })
  }
  assert.equal(data.notebook.length, 1)
  assert.equal(data.notebook[0].sources.length, 2)
  assert.equal(data.favorites.length, 0)
  assert.deepEqual((await readBackup(await exportBackup(data))).data, data)
})
