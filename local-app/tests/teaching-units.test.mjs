import test from 'node:test'
import assert from 'node:assert/strict'
import { loadTokenizer, tokenizeLine, unitLines } from '../scripts/local-morphology.mjs'
import { segmentLine, teachingAt, teachingNote, teachingSource } from '../src/edition/teaching-units.mjs'
import { newTeachingIndex, indexPage, teachingHits, teachingKey } from '../src/edition/teaching-index.mjs'
import { readingTerms, alignWord } from '../src/edition/reading-terms.mjs'
import { readingSelection } from '../src/edition/reading-guide.mjs'
import { indexCards } from '../src/edition/catalog.mjs'
import { registerArchive, archive } from '../src/edition/jlpt.mjs'
import { empty, transition } from '../src/edition/study.mjs'
import { readBackup, exportBackup } from '../src/edition/backup.mjs'
import { confirm } from '../src/edition/lookup.mjs'
import { reviewedPositions } from '../src/edition/reviewed-positions.mjs'

const tokenizer = await loadTokenizer()
const split = (text) => segmentLine(text, tokenizeLine(tokenizer, text))
const unit = {
  id: 'jlpt-n2-2018-07-reading-01', version: 'e'.repeat(64), exam: 'N2-2018-07',
  title: '自拟句', kind: '短篇',
  paragraphs: ['𠮷野の地下から水が湧き出ていた。', '読めば読むほど面白い。', '場所\t水が湧き出た。', '風邪を引いた。'],
  tables: [{ p: 2, columns: 2 }],
  questions: [{ number: 58, stem: '水が湧き出るのはどこか。', options: ['湧き出ている', '学校', '読めば読むほど', '川'], answer: 3 }],
}
registerArchive({ units: [unit] })
const article = archive.get(unit.id)
const { snapshot } = article
const raw = (text, quote, p = 0) => ({ start: text.indexOf(quote), end: text.indexOf(quote) + quote.length, quote, p })
const word = (text, part) => teachingAt(split(text), raw(text, part), 'word').unit

test('整词、构词和活用独立展示，原选区在扩展汉字之后可逆', () => {
  const text = unit.paragraphs[0]
  const line = split(text)
  assert.deepEqual(line.units.slice(-6).map((u) => u.quote), ['地下', 'から', '水', 'が', '湧き出ていた', '。'])
  const s = raw(text, 'き出')
  const { main, patterns } = teachingAt(line, s)
  assert.deepEqual(main.steps, ['湧き出る', '湧き出て', '湧き出ている', '湧き出ていた'])
  assert.deepEqual(main.compound, ['湧く', '出る', '湧き'])
  assert.equal(main.kana, 'わきでていた')
  assert.equal(main.verbInfo.group, '自动词 · 一段')
  assert.equal(teachingNote(snapshot, 0, main, s).reading, 'わきでる')
  assert.equal(word('課題に取り組む。', '組').verbInfo.group, '自动词 · 五段')
  assert.equal(word('言葉を使い分ける。', '使い').verbInfo.group, '他动词 · 一段')
  assert.equal(patterns[0].title, '～ている')
  const source = teachingSource(snapshot, 0, main, s)
  assert.deepEqual(source.raw, [s])
  assert.deepEqual(source.expanded, [raw(text, main.quote)])
  assert.deepEqual(readingSelection(article, 0, 1, 2).raw, [raw(text, '𠮷')])
  assert.deepEqual(readingSelection(article, 0, 0, 1).raw, [raw(text, '𠮷')])
  assert.throws(() => confirm({ ...source, articleVersion: 'old' }))
  assert.throws(() => teachingSource(snapshot, 0, { ...main, quote: '改動' }, s))
})

for (const [text, quote, steps] of [
  ['広く使われている。', 'われ', ['使う','使われる','使われて','使われている']],
  ['考えられなかった。', 'なかっ', ['考える','考えられる','考えられない','考えられなかった']],
  ['勉強させられていた。', 'せ', ['勉強する','勉強させる','勉強させられる','勉強させられて','勉強させられている','勉強させられていた']],
  ['申し込めなかった。', '込め', ['申し込む','申し込める','申し込めない','申し込めなかった']],
  ['泳いでいた。', 'で', ['泳ぐ','泳いで','泳いでいる','泳いでいた']],
  ['静かだった。', 'だった', ['静か','静かだった']],
  ['お得な買い物。', '得', ['お得','お得な']],
  ['使ってもらえませんでした。', 'ませ', ['使う','使って','使ってもらえる','使ってもらえません','使ってもらえませんでした']],
]) test('词形链 ' + text, () => assert.deepEqual(word(text, quote).steps, steps))

test('搭配按词界判定，局部仍能单查动词，选中整个搭配才优先整组', () => {
  const text = '風邪を引いた。気を付けてください。時間をかける。'
  const line = split(text)
  const pick = (s) => teachingAt(line, raw(text, s))
  assert.equal(pick('引い').main.lemma, '引く')
  assert.equal(pick('引い').patterns[0].title, '風邪を引く')
  assert.equal(pick('風邪を引いた').main.category, '词组')
  assert.equal(pick('気を付けてください').main.title, '気をつける')
  assert.equal(pick('時間をかける').main.meaning, '花时间去做')
  assert.equal(teachingAt(split('箱を開けた。'), raw('箱を開けた。', '箱を')).main, null)
})

test('两个或多个标记同组，标记之外的完整词不被夺走，条件ば不能单独成立', () => {
  const text = unit.paragraphs[1]
  const line = split(text)
  for (const sub of ['ば', 'ほど', '読めば読むほど']) {
    const pick = teachingAt(line, raw(text, sub, 1)).main
    assert.equal(pick.title, '～ば～ほど')
    assert.deepEqual(pick.markers.map((s) => s.quote), ['ば','ほど'])
  }
  assert.notEqual(teachingAt(line, raw(text, '読む')).main?.category, '语法')
  for (const text of ['読めば分かる。','読めば書くほど。','読めば\t読むほど','読めば。読むほど'])
    assert.ok(!split(text).patterns.some((h) => h.title === '～ば～ほど'))
  const list = split('見たり、読んだり、歩いたりした。').patterns
  assert.equal(list.length, 1)
  assert.deepEqual(list[0].markers.map((x) => x.quote), ['たり', 'だり', 'たり'])
})

test('语法不跨单元格或引文，连续语法与配对语法使用不同范围', () => {
  for (const [s, title] of [
    ['遊んだことがある。', '～たことがある'], ['行ったことがある。', '～たことがある'],
    ['話せるようになった。','～ようになる'], ['泳がなければならない。','～なければならない'],
    ['降るそうだ。', '～そうだ（传闻）'], ['降りそうだ。','～そうだ（样态）'],
    ['必ずしも正しくない。','必ずしも～ない'], ['夏だけでなく冬も。','～だけでなく～も'],
  ]) assert.ok(split(s).patterns.some((x) => x.title === title), s)
  for (const text of ['必ずしも「正しくない」', '夏だけでなく\t冬も', '気を\t付ける', '風邪を。引いた'])
    assert.equal(split(text).patterns.length, 0)
  assert.deepEqual(split('家で食べて、帰る。').units.map((x) => x.quote), ['家','で','食べて','、','帰る','。'])
  assert.equal(word('新しい生活に慣れる。', '慣れる').lemma, '慣れる')
})

test('检索补回完整原形，保留同名义项，去掉内部假名的无关候选', () => {
  const text = '使われている'
  const item = word(text, 'われ')
  const cards = indexCards(['使う','使う','われ'].map((title, i) =>
    ({ id: 'db:' + i, kind: '词汇', pos: [i === 2 ? '代词' : '动词'], title })))
  const old = readingTerms(cards,text,1,3).words
  const got = alignWord(cards,old,item)
  assert.equal(got[0].quote, text)
  assert.deepEqual(got[0].cards.map((c) => c.id), ['db:0','db:1'])
  assert(!got.some((x) => x.quote === 'われ'))
})

test('单词、搭配、分散语法独立收藏，可备份回跳，同一标记不重复收藏，不推进排期', async () => {
  let data = empty()
  for (const [p, query, choice] of [[0,'出て','word'],[1,'ば'],[1,'ほど'],[3,'風邪を引いた']]) {
    const text = unit.paragraphs[p], s = raw(text, query, p)
    const pick = teachingAt(split(text), s, choice).main
    const item = teachingNote(snapshot, p, pick, s)
    data = transition(data, { type: 'collect', id: item.id, item })
  }
  assert.deepEqual(data.notebook.map((n) => n.category), ['词组','语法','单词'])
  assert.equal(data.notebook[1].sources.length, 1)
  assert.deepEqual(data.notebook[1].sources[0].expanded.map((s) => s.quote), ['ば','ほど'])
  for (const item of data.notebook) assert.doesNotThrow(() => confirm(item.sources[0]))
  assert.deepEqual(data.favorites, [])
  assert.deepEqual((await readBackup(await exportBackup(data))).data, data)
})

test('同形不同读不凭分词结果归组，构词候选不升级为已确认', () => {
  for (const text of ['活動を行った。', '東京へ行ってみた。']) {
    const hit = word(text, '行っ')
    assert(hit.ambiguous)
    assert.equal(teachingKey(hit), null)
  }
  assert.equal(word('水が湧き出る。', '湧き').pendingCompound, false)
  assert.equal(word('価値を生み出す。', '生み').pendingCompound, true)
})

test('原选区覆盖词内语法时保留原始划词范围，单独保存内层语法', () => {
  const text = unit.paragraphs[0], line = split(text)
  const s = raw(text, '湧き出ていた')
  const main = teachingAt(line, s, '～ている').main
  const source = teachingSource(snapshot, 0, main, s)
  assert.deepEqual(source.raw, [s])
  assert.deepEqual(source.expanded, [raw(text, 'ていた')])
})

test('同一个行った只按本版、本行、本位置解释，保留候选但优先显示语境原形', () => {
  const version = 'dev-movement'
  const text = '行った。行った。'
  const tokens = tokenizeLine(tokenizer, text)
  reviewedPositions.set(version, '2.0.A 2.4.G')
  try {
    const at = (v, p) => segmentLine(text, tokens, v, p).units.filter(u => u.quote === '行った')
    const [act, move] = at(version, 2)
    assert.deepEqual([act.lemma, act.kana, move.lemma, move.kana], ['行う','おこなった','行く','いった'])
    assert.ok(at(version, 0).every(u => u.ambiguous))
    assert.ok(at('old', 2).every(u => u.ambiguous))
    const index = indexCards(['行く','行う'].map((title, i) =>
      ({ id: 'db:' + i, kind: '词汇', pos: ['动词'], title })))
    const same = { start: 0, end: 3, cards: index.map(x => x.card), labels: new Map() }
    assert.deepEqual(alignWord(index, [same], act)[0].cards.map(c => c.title), ['行う','行く'])
  } finally { reviewedPositions.delete(version) }
})

test('语态在整词与收藏中一致，未确认的版本不受影响', () => {
  const version = 'dev-voice', text = '向上させられる。'
  const tokens = tokenizeLine(tokenizer, text)
  reviewedPositions.set(version, '0.' + text.indexOf('られる') + '.T')
  try {
    const u = segmentLine(text, tokens, version, 0).units[0]
    assert.equal(u.voice, 'T')
    assert.deepEqual(u.steps, ['向上する','向上させる','向上させられる'])
    const note = teachingNote({ ...snapshot, articleVersion: version, paragraphs: [text] }, 0, u, raw(text, 'られ'))
    assert.match(note.text, /使役的可能形/)
    assert.doesNotMatch(note.text, /需结合语境|使役被动/)
    assert.match(split(text).units[0].roles.join(' '), /需结合语境/)
  } finally { reviewedPositions.delete(version) }
})

test('复合候选按位确认，构词不替代整词，词典与精读提示分离', () => {
  const version = 'dev-compound', text = '生み出した。'
  reviewedPositions.set(version, '0.0.C')
  try {
    const tokens = tokenizeLine(tokenizer, text)
    const u = segmentLine(text, tokens, version, 0).units[0]
    assert(!u.pendingCompound && u.compoundReviewed)
    assert.equal(teachingKey(u), '单词:生み出す')
    assert.deepEqual(u.compound, ['生む','出す','生み'])
    assert(split(text).units[0].pendingCompound)
    assert.deepEqual(alignWord([], [], u), [])
    assert.match(word('引っ張った。', '引っ').meaning, /促音化/)
  } finally { reviewedPositions.delete(version) }
})

test('修复误分的词形，在相同表面形下保留动词、条件和可能的区别', () => {
  for (const [text, part, lemma] of [['ふいに立った。','ふい','ふいに'],['あおぞらの下','おぞ','あおぞら'],
    ['たいせつな本','せつ','たいせつ'],['ふるまいなさい。','ふる','ふるまう'],['ふるまいを見た。','ふる','ふるまい']])
    assert.equal(word(text, part).lemma, lemma)
  assert(!word('おもしろがればいい。', 'がれ').roles.includes('可能形'))
  assert.equal(word('それを活かせていない。','活かせ').quote, '活かせていない')
  assert.notEqual(word('生で食べる。','生').meaning, '现场观看、亲临现场')
})

test('否定呼应止于限らず，否定过去包含た', () => {
  const pair = text => split(text).patterns.find(h => h.markers)
  assert.equal(pair('必ずしも仕事とは限らず、理由もない。').quote, '必ずしも仕事とは限らず')
  assert.deepEqual(pair('決して忘れなかった。').markers.map(m => m.quote), ['決して','なかった'])
})

test('原卷存疑的片段保留选区和建议读法，禁用错误词头反查', () => {
  const version = 'dev-errata', text = '忘れてはけない。'
  reviewedPositions.set(version, '0.0.h')
  try {
    const line = segmentLine(text, tokenizeLine(tokenizer, text), version, 0)
    const s = raw(text, 'けな'), u = teachingAt(line, s).main
    assert.equal(u.paper.outcome, '建议读法')
    assert.equal(teachingKey(u), null)
    const note = teachingNote({ ...snapshot, articleVersion: version, paragraphs: [text] }, 0, u, s)
    assert.equal(note.sources[0].expanded[0].quote, '忘れてはけない')
    assert.equal(note.category, '句子')
    assert.equal(note.link, '')
    assert.match(note.meaning, /忘れてはいけない/)
    assert.deepEqual(alignWord([], [{ start: 3, end: 7 }], u), [])
    assert(!segmentLine('忘れてはいけない。', tokenizeLine(tokenizer, '忘れてはいけない。'), version, 0).units.some(v => v.paper))
  } finally { reviewedPositions.delete(version) }
})

test('反查索引从四种版面恢复真实坐标，不含答案，旧版本或损坏坐标拒绝', () => {
  const index = newTeachingIndex()
  for (const [id, page] of Object.entries(unitLines(unit, tokenizer))) indexPage(index, id, page)
  const hits = teachingHits(index, archive, '单词:湧き出る')
  assert.deepEqual(hits.map((h) => h.section), ['正文','表格','题干','选项'])
  assert.deepEqual(hits.map((h) => h.anchor.raw[0].quote), ['湧き出ていた','湧き出た','湧き出る','湧き出ている'])
  assert.equal(teachingHits(index, archive, '语法:～ば～ほど')[1].anchor.expanded.length, 2)
  assert.ok(!JSON.stringify(index).includes('answer'))
  assert.throws(() => teachingHits({ ...index, version: -1 },archive,'单词:湧き出る'))
  index.entries['单词:湧き出る'][0][1] = 999
  assert.throws(() => teachingHits(index, archive,'单词:湧き出る'))
  index.pages[0][1] = 'other'
  assert.throws(() => teachingHits(index, archive,'单词:湧き出る'))
})
