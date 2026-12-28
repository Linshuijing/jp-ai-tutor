import test from 'node:test'
import assert from 'node:assert/strict'
import { review } from '../scripts/review-qwen.mjs'

const ALLOWED = new Set([
  '名词',
  '动词',
  '形容词',
  '形容动词',
  '副词',
  '接续词',
  '连体词',
  '助词',
  '助动词',
  '感叹词',
  '代词',
  '数词',
  '接头词',
  '接尾词',
  '语法',
  '搭配',
  '五段',
  '一段',
  '不规则',
  '自动词',
  '他动词',
  'サ变名词',
  '复合动词',
  '条件',
  '原因',
  '转折',
  '目的',
  '推测',
  '传闻',
  '限定',
  '变化',
  '许可',
  '义务',
  '比较',
  '时间',
  '敬语',
])

const row = (over = {}) => ({
  title: '食べる',
  kind: '词汇',
  reads: ['たべる'],
  pos: ['v1'],
  classes: [],
  senseCount: 2,
  ...over,
})

const has = (r, t) => assert.ok(r.tags.includes(t), `缺少标签 ${t}，实际 ${JSON.stringify(r.tags)}`)
const lacks = (r, t) => assert.ok(!r.tags.includes(t), `不应有标签 ${t}，实际 ${JSON.stringify(r.tags)}`)

function shape(r) {
  assert.deepEqual(Object.keys(r).sort(), ['basis', 'issues', 'parts', 'tags'])
  for (const t of r.tags) assert.ok(ALLOWED.has(t), `非法标签 ${t}`)
  assert.equal(new Set(r.tags).size, r.tags.length, '标签重复')
  for (const p of r.parts) {
    assert.equal(p.length, 3)
    for (const s of p) assert.equal(typeof s, 'string')
  }
  for (const s of [...r.issues, ...r.basis]) assert.equal(typeof s, 'string')
}

test('输出形状与标签白名单', () => {
  const r = review(row())
  shape(r)
  assert.ok(
    Array.isArray(r.tags) && Array.isArray(r.issues) && Array.isArray(r.parts) && Array.isArray(r.basis),
  )
})

test('JMdict v1 一段', () => {
  const r = review(row({ title: '食べる', pos: ['v1'], reads: ['たべる'] }))
  has(r, '动词')
  has(r, '一段')
  lacks(r, '五段')
  assert.deepEqual(r.parts, [])
  assert.equal(r.issues.length, 0)
})

test('JMdict v5r 五段', () => {
  const r = review(row({ title: '切る', pos: ['v5r'], reads: ['きる'] }))
  has(r, '动词')
  has(r, '五段')
  lacks(r, '一段')
  assert.equal(r.issues.length, 0)
})

test('JMdict v5k-s 行く特殊五段', () => {
  const r = review(row({ title: '行く', pos: ['v5k-s'], reads: ['いく'] }))
  has(r, '五段')
})

test('JMdict vi/vt 自他', () => {
  const a = review(row({ title: '開く', pos: ['vi'], reads: ['あく'] }))
  has(a, '自动词')
  has(a, '动词')
  lacks(a, '他动词')
  const b = review(row({ title: '開ける', pos: ['vt'], reads: ['あける'] }))
  has(b, '他动词')
  lacks(b, '自动词')
})

test('JMdict vs サ变名词', () => {
  const r = review(row({ title: '勉強する', pos: ['vs'], reads: ['べんきょうする'] }))
  has(r, 'サ变名词')
  has(r, '动词')
  assert.equal(r.issues.length, 0)
})

test('する/来る 不规则', () => {
  const a = review(row({ title: 'する', pos: ['vs-i'], reads: ['する'] }))
  has(a, '不规则')
  lacks(a, 'サ变名词')
  const b = review(row({ title: '来る', pos: ['vk'], reads: ['くる'] }))
  has(b, '不规则')
  const c = review(row({ title: 'くる', pos: [], reads: ['くる'] }))
  has(c, '不规则')
})

test('JMdict vz 特殊活用', () => {
  const r = review(row({ title: '信ずる', pos: ['vz'], reads: ['しんずる'] }))
  has(r, '不规则')
})

test('JMdict adj-i 形容词', () => {
  const r = review(row({ title: '美しい', pos: ['adj-i'], reads: ['うつくしい'] }))
  has(r, '形容词')
  lacks(r, '形容动词')
  assert.equal(r.issues.length, 0)
})

test('JMdict adj-na 形容动词', () => {
  const r = review(row({ title: '静か', pos: ['adj-na'], reads: ['しずか'] }))
  has(r, '形容动词')
  lacks(r, '形容词')
})

test('JMdict adj-no/adj-pn/adj-f', () => {
  has(review(row({ title: '本当', pos: ['adj-no'], reads: ['ほんとう'] })), '名词')
  has(review(row({ title: 'こんな', pos: ['adj-pn'], reads: ['こんな'] })), '连体词')
  has(review(row({ title: '同じ', pos: ['adj-f'], reads: ['おなじ'] })), '连体词')
})

test('JMdict 其余词类', () => {
  has(review(row({ title: 'とても', pos: ['adv'], reads: ['とても'] })), '副词')
  has(review(row({ title: 'しかし', pos: ['conj'], reads: ['しかし'] })), '接续词')
  has(review(row({ title: 'は', pos: ['prt'], reads: ['は'] })), '助词')
  has(review(row({ title: 'ない', pos: ['aux-adj'], reads: ['ない'] })), '助动词')
  has(review(row({ title: 'だ', pos: ['copula'], reads: ['だ'] })), '助动词')
  has(review(row({ title: 'もしもし', pos: ['int'], reads: ['もしもし'] })), '感叹词')
  has(review(row({ title: 'これ', pos: ['pn'], reads: ['これ'] })), '代词')
  has(review(row({ title: '三', pos: ['num'], reads: ['さん'] })), '数词')
  has(review(row({ title: '個', pos: ['ctr'], reads: ['こ'] })), '数词')
  has(review(row({ title: 'お', pos: ['pref'], reads: ['お'] })), '接头词')
  has(review(row({ title: 'さん', pos: ['suf'], reads: ['さん'] })), '接尾词')
  has(review(row({ title: 'かもしれない', pos: ['exp'], reads: ['かもしれない'] })), '语法')
})

test('JMdict n-adv 副词性名词', () => {
  const r = review(row({ title: '一日中', pos: ['n-adv'], reads: ['いちにちじゅう'] }))
  has(r, '名词')
  has(r, '副词')
})

test('中文词性标注', () => {
  has(review(row({ title: '学生', pos: ['名词'], reads: ['がくせい'] })), '名词')
  has(review(row({ title: '走る', pos: ['动词', '五段'], reads: ['はしる'] })), '五段')
  has(review(row({ title: '高い', pos: ['形容词'], reads: ['たかい'] })), '形容词')
  has(review(row({ title: '元気', pos: ['形容动词'], reads: ['げんき'] })), '形容动词')
  has(review(row({ title: '勉強する', pos: ['サ变名词'], reads: ['べんきょうする'] })), 'サ变名词')
})

test('日文词性标注', () => {
  has(review(row({ title: '学生', pos: ['名詞'], reads: ['がくせい'] })), '名词')
  has(review(row({ title: '書く', pos: ['動詞', '五段'], reads: ['かく'] })), '五段')
  has(review(row({ title: '美しい', pos: ['形容詞'], reads: ['うつくしい'] })), '形容词')
  has(review(row({ title: '静か', pos: ['形容動詞'], reads: ['しずか'] })), '形容动词')
  has(review(row({ title: '開く', pos: ['自動詞'], reads: ['あく'] })), '自动词')
  has(review(row({ title: '開ける', pos: ['他動詞'], reads: ['あける'] })), '他动词')
})

test('教材标签 动1/动2/形一/形二', () => {
  has(review(row({ title: '書く', pos: ['动1'], reads: ['かく'] })), '五段')
  has(review(row({ title: '食べる', pos: ['动2'], reads: ['たべる'] })), '一段')
  has(review(row({ title: '高い', pos: ['形一'], reads: ['たかい'] })), '形容词')
  has(review(row({ title: '静か', pos: ['形二'], reads: ['しずか'] })), '形容动词')
})

test('助词子类归并助词', () => {
  for (const p of ['格助词', '副助词', '接续助词', '终助词', '并列助词']) {
    has(review(row({ title: 'は', pos: [p], reads: ['は'] })), '助词')
  }
})

test('kind 语法/搭配', () => {
  has(review(row({ title: '～ば', kind: '语法', pos: [], reads: ['ば'] })), '语法')
  has(review(row({ title: '気を付ける', kind: '搭配', pos: [], reads: ['きをつける'] })), '搭配')
})

test('classes 直接给功能/活用标签', () => {
  const r = review(row({ title: '～から', kind: '语法', pos: ['prt'], classes: ['原因'], reads: ['から'] }))
  has(r, '原因')
  has(r, '助词')
  const c = review(row({ title: '書く', classes: ['五段'], reads: ['かく'] }))
  has(c, '五段')
})

test('语法功能 条件', () => {
  for (const t of ['～ば', '～たら', '～なら', '～れば', '～ては', '～ない限り', '～ものなら']) {
    const r = review(row({ title: t, kind: '语法', pos: [], reads: ['x'] }))
    has(r, '条件')
    has(r, '语法')
  }
})

test('语法功能 原因/转折/目的', () => {
  has(review(row({ title: '～ので', kind: '语法', pos: [], reads: ['ので'] })), '原因')
  has(review(row({ title: '～から', kind: '语法', pos: [], reads: ['から'] })), '原因')
  has(review(row({ title: '～けれども', kind: '语法', pos: [], reads: ['けれども'] })), '转折')
  has(review(row({ title: '～のに', kind: '语法', pos: [], reads: ['のに'] })), '转折')
  has(review(row({ title: '～ために', kind: '语法', pos: [], reads: ['ために'] })), '目的')
  has(review(row({ title: '～ように', kind: '语法', pos: [], reads: ['ように'] })), '目的')
})

test('语法功能 推测/传闻', () => {
  has(review(row({ title: '～だろう', kind: '语法', pos: [], reads: ['だろう'] })), '推测')
  has(review(row({ title: '～かもしれない', kind: '语法', pos: [], reads: ['かもしれない'] })), '推测')
  has(review(row({ title: '～そうだ', kind: '语法', pos: [], reads: ['そうだ'] })), '推测')
  has(review(row({ title: '～そうだ', kind: '语法', pos: [], reads: ['そうだ'] })), '传闻')
  has(review(row({ title: '～という', kind: '语法', pos: [], reads: ['という'] })), '传闻')
})

test('语法功能 限定/变化/许可/义务', () => {
  has(review(row({ title: '～だけ', kind: '语法', pos: [], reads: ['だけ'] })), '限定')
  has(review(row({ title: '～しか', kind: '语法', pos: [], reads: ['しか'] })), '限定')
  has(review(row({ title: '～くなる', kind: '语法', pos: [], reads: ['くなる'] })), '变化')
  has(review(row({ title: '～になる', kind: '语法', pos: [], reads: ['になる'] })), '变化')
  has(review(row({ title: '～てもいい', kind: '语法', pos: [], reads: ['てもいい'] })), '许可')
  has(
    review(row({ title: '～なければならない', kind: '语法', pos: [], reads: ['なければならない'] })),
    '义务',
  )
  has(review(row({ title: '～べきだ', kind: '语法', pos: [], reads: ['べきだ'] })), '义务')
})

test('语法功能 比较/时间/敬语', () => {
  has(review(row({ title: '～より', kind: '语法', pos: [], reads: ['より'] })), '比较')
  has(review(row({ title: '～のほうが', kind: '语法', pos: [], reads: ['のほうが'] })), '比较')
  has(review(row({ title: '～とき', kind: '语法', pos: [], reads: ['とき'] })), '时间')
  has(review(row({ title: '～ながら', kind: '语法', pos: [], reads: ['ながら'] })), '时间')
  has(review(row({ title: '～次第', kind: '语法', pos: [], reads: ['しだい'] })), '时间')
  has(review(row({ title: 'お見えになる', kind: '语法', pos: [], reads: ['おみえになる'] })), '敬语')
  has(review(row({ title: 'ご覧になる', kind: '语法', pos: [], reads: ['ごらんになる'] })), '敬语')
  has(review(row({ title: '様', kind: '语法', pos: ['suf'], reads: ['さま'] })), '敬语')
})

test('词汇kind不触发语法功能误报', () => {
  const r = review(row({ title: '時間', kind: '词汇', pos: ['n'], reads: ['じかん'] }))
  lacks(r, '时间')
  lacks(r, '语法')
  has(r, '名词')
})

test('复合动词 五段前项', () => {
  const cases = [
    ['書き連ねる', ['書く', '書き', '連ねる']],
    ['飛び込む', ['飛ぶ', '飛び', '込む']],
    ['引き受ける', ['引く', '引き', '受ける']],
    ['取り消す', ['取る', '取り', '消す']],
    ['打ち合わせる', ['打つ', '打ち', '合わせる']],
    ['申し込む', ['申す', '申し', '込む']],
    ['移り住む', ['移る', '移り', '住む']],
    ['話し合う', ['話す', '話し', '合う']],
  ]
  for (const [title, expect] of cases) {
    const r = review(row({ title, pos: ['v5r'], reads: ['x'] }))
    assert.deepEqual(r.parts, [expect], title)
    has(r, '复合动词')
    has(r, '动词')
    assert.equal(r.parts[0][1] + r.parts[0][2], title)
  }
})

test('复合动词 一段前项', () => {
  const cases = [
    ['見まわす', ['見る', '見', 'まわす']],
    ['生まれ育つ', ['生まれる', '生まれ', '育つ']],
    ['駆けつける', ['駆ける', '駆け', 'つける']],
    ['食べ合わせる', ['食べる', '食べ', '合わせる']],
  ]
  for (const [title, expect] of cases) {
    const r = review(row({ title, pos: ['v1'], reads: ['x'] }))
    assert.deepEqual(r.parts, [expect], title)
    has(r, '复合动词')
  }
})

test('复合动词 一段例外前项', () => {
  const r = review(row({ title: '起き上がる', pos: ['v5r'], reads: ['おきあがる'] }))
  assert.deepEqual(r.parts, [['起きる', '起き', '上がる']])
})

test('非复合词不拆parts', () => {
  for (const title of ['食べる', '美しい', '学生', '話し合い', '受け入れ', 'する', '椅子']) {
    const r = review(row({ title, pos: ['n'], reads: ['x'] }))
    assert.deepEqual(r.parts, [], title)
    lacks(r, '复合动词')
  }
})

test('补助动词后项不拆', () => {
  for (const title of ['食べている', '食べてしまう', '食べていく', '食べてみる', '食べてくれる']) {
    const r = review(row({ title, pos: ['v1'], reads: ['x'] }))
    assert.deepEqual(r.parts, [], title)
  }
})

test('issues 五段一段冲突', () => {
  const r = review(row({ title: '食べる', pos: ['v5r', 'v1'], reads: ['たべる'] }))
  assert.ok(r.issues.some((s) => s.includes('五段') && s.includes('一段')))
})

test('issues 形容词词尾非い', () => {
  const r = review(row({ title: '美丽', pos: ['adj-i'], reads: ['x'] }))
  assert.ok(r.issues.some((s) => s.includes('形容词') && s.includes('い')))
})

test('issues 一段词尾非る', () => {
  const r = review(row({ title: '食べ', pos: ['v1'], reads: ['たべ'] }))
  assert.ok(r.issues.some((s) => s.includes('一段') && s.includes('る')))
})

test('サ变名词可以不带する', () => {
  const r = review(row({ title: '勉強', pos: ['vs'], reads: ['べんきょう'] }))
  assert.equal(
    r.issues.some((s) => s.includes('サ变')),
    false,
  )
})

test('issues する结尾误标五段/一段', () => {
  const a = review(row({ title: '勉強する', pos: ['v5r'], reads: ['べんきょうする'] }))
  assert.ok(a.issues.some((s) => s.includes('五段')))
  const b = review(row({ title: '勉強する', pos: ['v1'], reads: ['べんきょうする'] }))
  assert.ok(b.issues.some((s) => s.includes('一段')))
})

test('issues 义项数/读音/空标题', () => {
  const r = review(row({ title: '', reads: [], senseCount: 0 }))
  assert.ok(r.issues.some((s) => s.includes('标题')))
  assert.ok(r.issues.some((s) => s.includes('义项')))
  assert.ok(r.issues.some((s) => s.includes('读音')))
})

test('issues 无法识别的词性', () => {
  const r = review(row({ title: '学生', pos: ['xyz'], reads: ['がくせい'] }))
  assert.ok(r.issues.some((s) => s.includes('xyz')))
})

test('形容动词い词尾例外不报', () => {
  for (const title of ['嫌い', '曖昧', '意外', '容易']) {
    const r = review(row({ title, pos: ['adj-na'], reads: ['x'] }))
    assert.ok(!r.issues.some((s) => s.includes('词尾い')), title)
  }
})

test('形容动词い词尾非例外报', () => {
  const r = review(row({ title: '静かい', pos: ['adj-na'], reads: ['x'] }))
  assert.ok(r.issues.some((s) => s.includes('词尾い')))
})

test('同じ特殊不报冲突', () => {
  const r = review(row({ title: '同じ', pos: ['adj-i', 'adj-na'], reads: ['おなじ'] }))
  assert.ok(!r.issues.some((s) => s.includes('冲突')))
  assert.ok(!r.issues.some((s) => s.includes('词尾')))
})

test('未知输入留空不推断释义', () => {
  const r = review({ title: '未知語', kind: '词汇', reads: ['x'], pos: [], classes: [], senseCount: 1 })
  assert.deepEqual(r.parts, [])
  assert.ok(!r.tags.includes('名词'))
  assert.ok(!r.basis.some((s) => s.includes('意思') || s.includes('释义')))
})

test('空/缺省输入健壮', () => {
  const r = review({})
  shape(r)
  assert.ok(r.issues.length > 0)
  const r2 = review(null)
  shape(r2)
})

test('reads/pos/classes 非数组容错', () => {
  const r = review({
    title: '学生',
    kind: '词汇',
    reads: null,
    pos: 'n',
    classes: undefined,
    senseCount: 1,
  })
  shape(r)
})

test('basis 非空且为中文依据', () => {
  const r = review(row({ title: '食べる', pos: ['v1'], reads: ['たべる'] }))
  assert.ok(r.basis.length > 0)
  assert.ok(r.basis.every((s) => s.length > 0))
})

test('标签去重与稳定', () => {
  const r = review(row({ title: '勉強する', pos: ['vs', 'vs', '名词'], reads: ['べんきょうする'] }))
  assert.equal(new Set(r.tags).size, r.tags.length)
})

test('サ变名词+复合不混淆', () => {
  const r = review(row({ title: '勉強する', pos: ['vs'], reads: ['べんきょうする'] }))
  has(r, 'サ变名词')
  lacks(r, '复合动词')
  assert.deepEqual(r.parts, [])
})

test('五段る前段い段不报冲突', () => {
  const r = review(row({ title: '帰る', pos: ['v5r'], reads: ['かえる'] }))
  assert.equal(r.issues.length, 0)
  has(r, '五段')
})

test('动词い词尾冲突报', () => {
  const r = review(row({ title: '美しい', pos: ['v1'], reads: ['うつくしい'] }))
  assert.ok(r.issues.some((s) => s.includes('动词') && s.includes('い')))
})

test('可能动词/形式名词/补助动词', () => {
  has(review(row({ title: '食べられる', pos: ['可能动词'], reads: ['たべられる'] })), '动词')
  has(review(row({ title: 'こと', pos: ['形式名词'], reads: ['こと'] })), '名词')
  const r = review(row({ title: 'ている', pos: ['补助动词'], reads: ['ている'] }))
  has(r, '助动词')
  has(r, '动词')
})
