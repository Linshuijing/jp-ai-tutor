import assert from 'node:assert/strict'
import test from 'node:test'
import { review } from '../scripts/review-sol.mjs'

const vocabulary = {
  kind: '词汇',
  reads: [],
  pos: [],
  classes: [],
  senseCount: 1,
}

const cases = [
  ['机', { pos: ['名詞'] }, ['名词']],
  ['泳ぐ', { pos: ['v5g vi'] }, ['动词', '五段', '自动词']],
  ['蹴る', { pos: ['Ｖ５Ｒ／他動詞'] }, ['动词', '五段', '他动词']],
  ['見る', { pos: ['動２'] }, ['动词', '一段']],
  ['通る', { classes: ['动1'] }, ['动词', '五段']],
  ['来る', { reads: ['くる'], pos: ['vk'] }, ['动词', '不规则']],
  ['整理', { pos: ['n,vs'] }, ['名词', 'サ变名词']],
  ['整理する', { pos: ['vs-i vt'] }, ['动词', '不规则', '他动词']],
  ['細い', { pos: ['形一'] }, ['形容词']],
  ['細い', { pos: ['adj-i'] }, ['形容词']],
  ['静か', { pos: ['adj-na'] }, ['形容动词']],
  ['静か', { classes: ['形二'] }, ['形容动词']],
  ['そっと', { pos: ['adv-to'] }, ['副词']],
  ['それでも', { pos: ['接続詞'] }, ['接续词']],
  ['いわゆる', { pos: ['adj-pn'] }, ['连体词']],
  ['さえ', { pos: ['prt'] }, ['助词']],
  ['られる', { pos: ['aux-v'] }, ['助动词']],
  ['おや', { pos: ['int'] }, ['感叹词']],
  ['どなた', { pos: ['pn'] }, ['代词']],
  ['二', { pos: ['num'] }, ['数词']],
  ['再', { pos: ['pref'] }, ['接头词']],
  ['枚', { pos: ['ctr'] }, ['接尾词']],
  ['気が重い', { kind: '搭配' }, ['搭配']],
  ['切る', {}, []],
  ['きれい', {}, []],
  ['そうだ', {}, []],
  ['〜としたら', { kind: '语法' }, ['语法', '条件']],
  ['ものだから', { kind: '语法' }, ['语法', '原因']],
  ['とはいえ', { kind: '语法' }, ['语法', '转折']],
  ['べく', { kind: '语法' }, ['语法', '目的']],
  ['かもしれない', { kind: '语法' }, ['语法', '推测']],
  ['とのことだ', { kind: '语法' }, ['语法', '传闻']],
  ['に限る', { kind: '语法' }, ['语法', '限定']],
  ['ようになる', { kind: '语法' }, ['语法', '变化']],
  ['てもかまわない', { kind: '语法' }, ['语法', '许可']],
  ['なければならない', { kind: '语法' }, ['语法', '义务']],
  ['に比べて', { kind: '语法' }, ['语法', '比较']],
  ['て以来', { kind: '语法' }, ['语法', '时间']],
  ['なさる', { kind: '语法' }, ['语法', '敬语']],
]

for (const [title, metadata, tags] of cases) {
  test(`分类 ${title} ${JSON.stringify(metadata)}`, () => {
    const result = review({ ...vocabulary, title, ...metadata })
    assert.deepEqual(Object.keys(result), ['tags', 'issues', 'parts', 'basis'])
    assert.deepEqual(result.tags, tags)
    assert.deepEqual(result.issues, [])
  })
}

test('白名单拆解严格还原标题，且返回值可独立修改', () => {
  const row = Object.freeze({ ...vocabulary, title: '飛び込む' })
  const result = review(row)
  assert.deepEqual(result.parts, [['飛ぶ', '飛び', '込む']])
  assert.equal(result.parts[0].slice(1).join(''), row.title)
  assert.deepEqual(result.tags, ['动词', '复合动词'])
  result.parts[0][0] = ''
  assert.equal(review(row).parts[0][0], '飛ぶ')
})

test('拒拆后项恰好是动词、假名歧义、搭配及标题与词性冲突', () => {
  for (const title of ['張り切る', '押し切り', '気に入る', '見込み', 'とりなおす', '鳥居', ' 使い切る']) {
    assert.deepEqual(review({ ...vocabulary, title }).parts, [])
  }
  assert.deepEqual(review({ ...vocabulary, title: '使い切る', kind: '搭配' }).parts, [])
  const conflict = review({ ...vocabulary, title: '使い切る', pos: ['adj-i'] })
  assert.deepEqual(conflict.parts, [])
  assert.match(conflict.issues.join(), /复合动词构形/u)
})

test('有歧义的句型只采纳显式分类，不靠词尾补语法义', () => {
  for (const title of ['そうだ', 'ために', 'しかない']) {
    const result = review({ ...vocabulary, title, kind: '语法' })
    assert.deepEqual(result.tags, ['语法'])
    assert.match(result.issues.join(), /例句/u)
  }
  const explicit = review({ ...vocabulary, title: 'そうだ', kind: '语法', classes: ['伝聞'] })
  assert.deepEqual(explicit.tags, ['语法', '传闻'])
})

test('形态冲突拒判，v5 与 v1 并列需回到义项查证', () => {
  for (const [title, pos] of [
    ['書く', ['v1']],
    ['書く', ['v5r']],
    ['勉強', ['v5r']],
    ['切る', ['v1', 'v5r']],
  ]) {
    const result = review({ ...vocabulary, title, pos })
    assert.deepEqual(result.tags, ['动词'])
    assert.match(result.issues.join(), /活用/u)
  }
})

test('多个词类与自他性按条目汇总，单义项提示复核', () => {
  const row = { ...vocabulary, title: 'かかる', pos: ['v5r', 'vi', 'vt'] }
  assert.match(review(row).issues.join(), /自他性/u)
  assert.deepEqual(review({ ...row, senseCount: 2 }).issues, [])
  const ambiguous = review({ ...vocabulary, title: 'その場', pos: ['n', 'adv'] })
  assert.match(ambiguous.issues.join(), /多个词类/u)
  const incompatible = review({ ...vocabulary, title: '机', pos: ['n', 'vt'] })
  assert.deepEqual(incompatible.tags, ['名词'])
  assert.match(incompatible.issues.join(), /缺少动词/u)
})

test('假名读音归一并接受任一候选，汉字标题不猜读音', () => {
  assert.deepEqual(review({ ...vocabulary, title: 'カカオ', reads: ['ここあ', 'かかお'] }).issues, [])
  assert.match(review({ ...vocabulary, title: 'カカオ', reads: ['ここあ'] }).issues.join(), /读音/u)
  assert.deepEqual(review({ ...vocabulary, title: '空', reads: ['から', 'そら'] }).issues, [])
})

test('未知标签和不完整代码留空', () => {
  const result = review({ ...vocabulary, title: '書く', pos: ['v5wrong', 'adj', 'exp'] })
  assert.deepEqual(result, { tags: [], issues: [], parts: [], basis: [] })
})
