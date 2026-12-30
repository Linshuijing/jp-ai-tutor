import test from 'node:test'
import assert from 'node:assert/strict'
import { loadTokenizer, tokenizeLine, localMorphology, lineFor } from '../scripts/local-morphology.mjs'
import { overlay } from '../scripts/approved-senses.mjs'
import {
  checkTokens,
  structureOf,
  sentenceAround,
  sentenceRanges,
} from '../src/edition/sentence-structure.mjs'
import { rankedGroups, contextCue, rankedSenses } from '../src/edition/context-cues.mjs'
import { indexCards } from '../src/edition/catalog.mjs'
import { readingTerms } from '../src/edition/reading-terms.mjs'
import { senseOptions } from '../src/edition/notebook.mjs'

const k = await loadTokenizer()
const tokens = (text) => tokenizeLine(k, text)
const structure = (text) => structureOf(text, { start: 0, end: text.length }, tokens(text))
const card = (title, pos = '名词', id = title, kind = '词汇') =>
  overlay({ title, id: 'db:' + id, pos: [pos], kind })
const go = card('行く', 'v5k-s'),
  doIt = card('行う', 'v5u')
const kakeru = card('かける', 'v1', 'a790205a89b29e24a8c5')
const inside = card('中', '名词', '80ff338700b0b8f79471')
const some = card('ある', 'v5r', '3e73d866c969c91eefd2')
const sou = card('そうだ', '助動詞', '551de6fe05ffe3368a24')
const grammar = (t) => card(t, '', t, '语法')
function clue(text, quote, cards) {
  const start = text.lastIndexOf(quote),
    end = start + quote.length
  const hit = { start, end, quote, cards }
  const cue = contextCue(text, hit, tokens(text))
  if (cue) {
    assert.equal(text.slice(cue.evidence.start, cue.evidence.end), cue.evidence.quote)
    assert.equal(cue.target, undefined)
  }
  return { cue, groups: rankedGroups(hit, cue) }
}

test('未知字符、标点和表格按段内 UTF16 原样还原，位置、版本和分词必须同时匹配', () => {
  const text = '𠮷田\t  佐藤に会った。「行こう。」と話した。'
  const snapshot = { articleId: 'a', articleVersion: 'v', paragraphs: [text] }
  const response = { ...snapshot, p: 0, tokens: tokens(text) }
  assert.ok(checkTokens(response, snapshot, 0))
  assert.equal(tokens(text)[0].end, 2)
  for (const change of [
    { articleId: 'b' },
    { articleVersion: 'v2' },
    { p: 1 },
    { tokens: response.tokens.slice(1) },
    { tokens: [{ ...response.tokens[0], quote: '田' }] },
  ])
    assert.ok(!checkTokens({ ...response, ...change }, snapshot, 0))
  assert.deepEqual(
    sentenceRanges(text).map((x) => x.quote),
    ['𠮷田', '  佐藤に会った。', '「行こう。」と話した。'],
  )
  assert.equal(sentenceAround(text, 0, 1).quote, '𠮷田')
  assert.equal(sentenceAround(text, 7, 8).quote, '  佐藤に会った。')
})
test('本机分词按篇、题和行对应版本，拒绝跨站请求和未登记的文字', async () => {
  const unit = {
    id: 'a',
    version: 'v',
    paragraphs: ['行く。\n行った。'],
    questions: [{ stem: 'どれか。', options: ['A', 'B', 'C', 'D'], answer: 3 }],
  }
  assert.equal(lineFor(unit, 'a-questions', 'v-q1', 4), 'D')
  assert.equal(lineFor(unit, 'a-questions', 'v', 4), undefined)
  assert.equal(lineFor(unit, 'a', 'v', 1), '行った。')
  const server = localMorphology('http://127.0.0.1:4195', () => unit)
  const call = async (extra = {}, params = 'p=1') => {
    let status, body
    await server(
      {
        method: 'GET',
        headers: { host: '127.0.0.1:4195', 'x-chidoku': 'library', ...extra },
        url: '/api/edition-tokens?articleId=a&articleVersion=v&' + params,
      },
      {
        setHeader() {},
        writeHead(s) {
          status = s
        },
        end(b) {
          body = b
        },
      },
      () => assert.fail(),
    )
    return { status, body }
  }
  assert.equal((await call({ origin: 'https://example.org' })).status, 403)
  assert.equal((await call({ host: 'localhost:4195' })).status, 403)
  assert.equal((await call({ 'x-chidoku': '' })).status, 403)
  assert.equal((await call({}, 'p=-1')).status, 400)
  assert.equal((await call({}, 'p=2')).status, 404)
  const ok = await call()
  assert.equal(ok.status, 200)
  assert.deepEqual(JSON.parse(ok.body), {
    p: 1,
    articleId: 'a',
    articleVersion: 'v',
    tokens: tokens('行った。'),
  })
})
test('相同表形按对象和方向排序，路过、缺证据及跨句时不强绑', () => {
  for (const [text, first] of [
    ['駅へ行った。', go],
    ['空港に行った。', go],
    ['調査を行った。', doIt],
  ]) {
    const { cue, groups } = clue(text, '行った', [doIt, go])
    assert.equal(cue.head, first.title)
    assert.equal(groups[0][0], first)
    assert.equal(groups.length, 2)
  }
  for (const text of ['道を行った。', '調査を、行った。', '駅へ\t行った。', '駅へ。行った。', '行った。'])
    assert.equal(clue(text, '行った', [doIt, go]).cue, null)
})
test('只提示明确拆分过的义项，选择后仍是原卡，其他含义没有丢失', () => {
  for (const [text, c, quote, key] of [
    ['時間をかけた。', kakeru, 'かけた', 'kakeru.spend'],
    ['眼鏡をかけた。', kakeru, 'かけた', 'kakeru.wear'],
    ['電話をかけた。', kakeru, 'かけた', 'kakeru.call'],
    ['箱の中にある。', inside, '中', 'naka.inside'],
    ['仕事中だ。', inside, '中', 'naka.during'],
    ['一日中雨だった。', inside, '中', 'naka.throughout'],
    ['ある日、会った。', some, 'ある', 'aru.some'],
    ['庭がある。', some, 'ある', 'aru.exist'],
    ['雨が降るそうだ。', sou, 'そうだ', 'sou.hearsay'],
    ['雪が降りそうだ。', sou, 'そうだ', 'sou.appearance'],
  ]) {
    const options = senseOptions(c)
    const { cue } = clue(text, quote, [c])
    assert.equal(cue?.key, key, text)
    const rated = rankedSenses(options, cue)
    assert.equal(rated.length, options.length)
    assert.equal(rated[0].item.id, 'card:standard:' + key)
    assert.equal(rated.filter((o) => o.suggested).length, 1)
    assert.deepEqual(senseOptions(c), options)
  }
  for (const text of ['電話を。かけた。', '電話を\tかけた。', '本を読みかけた。'])
    assert.equal(clue(text, 'かけた', [kakeru]).cue, null)
  assert(!rankedSenses(senseOptions(kakeru), { key: 'unknown' }).some((x) => x.suggested))
  assert.equal(clue('話したことがある。', 'ある', [some]).cue, null)
  assert.equal(clue('理由がある人だ。', 'ある', [some]).cue, null)
  const reported = grammar('～そうだ（传闻）'),
    looks = grammar('～そうだ（样态）')
  assert.equal(clue('雪が降りそうだ。', 'そうだ', [reported]).cue, null)
  assert.equal(clue('雪が降るそうだ。', 'そうだ', [looks]).cue, null)
  assert.equal(clue('雪が降りそうだ。', 'そうだ', [reported, looks]).groups[0][0], looks)
})
test('语法不吞掉名词，也不拆开完整复合词', () => {
  const index = indexCards([inside, grammar('中を / 中では'), card('一日中')])
  const t = '箱の中を調べる。',
    pos = t.indexOf('中')
  const { words, expressions } = readingTerms(index, t, pos, pos + 1, tokens(t))
  assert.equal(words[0].cards[0], inside)
  assert.equal(expressions[0].quote, '中を')
  assert.deepEqual(
    readingTerms(index, '一日中', 2, 3, tokens('一日中')).words.map((w) => w.quote),
    ['一日中'],
  )
})
test('谓语、名词修饰、条件和否定保留可回看的确切片段', () => {
  const text = '私が昨日買った本を読んでいる。時間があれば、駅へ行きます。'
  const [a, b] = structure(text)
  assert.equal(a.main.quote, '読んでいる')
  assert.deepEqual(
    a.relations.map((x) => [x.from.quote, x.to.quote]),
    [['買った', '本']],
  )
  assert.ok(a.parts.some((p) => p.role === '对象 / 路径' && p.quote === '本を'))
  assert.equal(b.main.quote, '行きます')
  assert.ok(b.parts.some((p) => p.role === '条件' && p.marker.quote === 'ば'))
  assert.equal(structure('図書館')[0].main, null)
  assert.equal(structure('駅に行ったとき、友達に会った。')[0].relations[0].kind, '时间')
  assert.equal(structure('姉が本を読んだ。')[0].subject.quote, '姉が')
  assert.equal(structure('明日は九時に会う。')[0].topic.quote, '明日は')
  assert.equal(structure('父が買った本を読んだ。')[0].subject, undefined)
  const c = structure('彼は「家族が来た」と言ったが、帰らなかった。')[0]
  assert.ok(c.parts.some((p) => p.role === '引用' && p.quote === '「家族が来た」と'))
  assert.equal(c.parts.filter((p) => p.role === '主语候选').length, 0)
  assert.ok(c.parts.some((p) => p.role === '转折 / 铺垫'))
  assert.match(c.main.note, /否定/)
})
test('组合句尾与呼应结构不被拆散，标题和表格不捏造谓语', () => {
  for (const [text, main] of [
    ['雨が降るかもしれない。', '降るかもしれない'],
    ['泳げるようになった。', '泳げるようになった'],
    ['旅行したことがある。', '旅行したことがある'],
  ])
    assert.equal(structure(text)[0].main?.quote, main, text)
  assert.equal(structure('読めば読むほど分かる。')[0].parts[0].role, '比例变化')
  assert.ok(structure('買うために働く。')[0].parts.some((p) => p.role === '目的 / 原因'))
  assert.ok(structure('雨が降っても行く。')[0].parts.some((p) => p.role === '让步'))
  assert.ok(structure('会場\t日時\t住所')[0].main === null)
})
