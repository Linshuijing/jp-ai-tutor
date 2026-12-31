import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { registerArchive, archive } from '../src/edition/jlpt.mjs'
import { library, questionPages } from '../src/edition/lookup.mjs'
import { createLineReader } from '../src/edition/reading-pack.mjs'
import { editionUnit, readingUnits } from '../shared/jlpt-corpus.mjs'
import { newTeachingIndex, indexPage, teachingHits } from '../src/edition/teaching-index.mjs'
import { reviewedPositions } from '../src/edition/reviewed-positions.mjs'
import { segmentLine } from '../src/edition/teaching-units.mjs'
import { contextFor } from '../src/edition/teaching-context.mjs'

const root = resolve('.qw-pages/chidoku-full')

test('全量发布包包含 N1/N2/N3 真题清单与完整阅读题规模', async () => {
  const manifest = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  assert.deepEqual(
    { mode: manifest.mode, version: manifest.version, articles: manifest.articles, questions: manifest.questions },
    { mode: 'full', version: '1.3', articles: 968, questions: 1931 },
  )
  assert.match(manifest.buildId, /^[a-f0-9]{20}$/)

  const files = (await readdir(root, { recursive: true })).map((file) => file.replaceAll('\\', '/'))
  assert.ok(files.includes('web/index.html'))
  assert.ok(files.includes('start.mjs'))
  assert.equal(files.some((file) => /(?:server-secrets|SETUP_TOKEN|\.env|\.sqlite3|\/data\/)/i.test(file)), false)

  const assets = files.filter((file) => /^web\/assets\/.*\.js$/.test(file))
  const bundle = (await Promise.all(assets.map((file) => readFile(resolve(root, file), 'utf8')))).join('\n')
  assert.ok(Buffer.byteLength(bundle) < 650000, '全量语料不应编入启动脚本')
  assert(!bundle.includes(reviewedPositions.keys().next().value), '逐处判读只进入需要登录的阅读包')
  assert.doesNotMatch(bundle, /jlpt-n[123]-\d{4}-\d{2}-reading-\d{2}/)
  const { resources } = manifest
  assert.equal(manifest.exams, 95)
  assert.equal(Object.keys(resources.lines).length, 96)
  const hashes = [resources.archive, resources.teaching, ...Object.values(resources.lines)]
  assert.deepEqual(files.filter((f) => f.endsWith('.gz')).sort(),
    hashes.map((hash) => 'server/reading-pack/' + hash + '.json.gz').sort())
  for (const hash of hashes) assert.ok(bundle.includes(hash))
})

async function load(hash) {
  const compressed = await readFile(resolve(root, 'server/reading-pack/' + hash + '.json.gz'))
  assert.ok(compressed.length < 1000000)
  const bytes = gunzipSync(compressed)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash)
  return JSON.parse(bytes)
}

test('全量发布逐行核验正文、表格、题干、选项和原创句解，原文身份与本机一致', async () => {
  const { resources } = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  const corpus = await load(resources.archive)
  assert.deepEqual(corpus.positions, [...reviewedPositions])
  const source = async (name) => JSON.parse(await readFile('data/' + name + '.json', 'utf8')).articles
  const originals = readingUnits(await source('n2-reading'), await source('jlpt-reading'), await source('n3-reading'))
  assert.deepEqual(corpus.units, originals.map(editionUnit))
  registerArchive(corpus)
  assert.equal(archive.size, 1936)
  const visited = new Set()
  const readLine = createLineReader(resources.lines, (hash) => {
    visited.add(hash)
    return load(hash)
  })
  let count = 0
  const checked = { voice: 0, compound: 0, movement: 0, pair: 0, paper: 0 }
  const extras = { voice:0, movement:0, formation:0, pair:0, lexical:0 }
  const seenVersions = new Set()
  for (const page of [...archive.values(), ...library.filter((a) => !a.rows), ...questionPages.filter((a) => !a.parentId.startsWith('n2-'))]) {
    for (const [p, text] of page.snapshot.paragraphs.entries()) {
      const tokens = await readLine(page, p)
      assert.equal(tokens.map((t) => t.quote).join(''), text)
      if (page.jlpt) count++
      const version = page.snapshot.articleVersion
      const tags = contextFor(version, p)
      if (!tags) continue
      seenVersions.add(version)
      const { units, patterns } = segmentLine(text, tokens, version, p)
      for (const [offset, code] of tags) {
        const u = units.find(u => u.start <= offset && u.end > offset)
        assert(u, '批注超出段落')
        if (page.exam.startsWith('N3-')) {
          if (code === 'C3') {
            assert(u.start === offset && u.compoundReviewed && !u.pendingCompound)
            assert(u.compound || u.suru || u.lemma === '引っ越す')
            extras.formation++
          } else if (code === 'L3') {
            assert(u.start === offset && u.repaired && (u.meaning || u.roles.includes('可能形')))
            extras.lexical++
          } else if (code === 'P') {
            assert(patterns.some(h => h.rangeReviewed && h.start === offset))
            extras.pair++
          } else if (code === 'A' || code === 'G') {
            assert(u.start === offset && u.movement === code && !u.ambiguous)
            extras.movement++
          } else {
            assert.equal(u.voice, code)
            extras.voice++
          }
        } else if (code === 'C') {
          assert(u.start === offset && u.compoundReviewed && !u.pendingCompound)
          checked.compound++
        } else if (code === 'P') {
          assert(patterns.some(h => h.rangeReviewed && h.start === offset))
          checked.pair++
        } else if (code === 'A' || code === 'G') {
          assert(u.start === offset && u.movement === code && !u.ambiguous)
          checked.movement++
        } else if (/^[a-l]$/.test(code)) {
          assert(u.start === offset && u.paper?.page && u.meaning)
          checked.paper++
        } else {
          assert.equal(u.voice, code)
          if (code === 'E') assert(u.isolated && u.paper)
          checked.voice++
        }
      }
    }
  }
  assert.equal(seenVersions.size, reviewedPositions.size)
  assert.deepEqual(checked, { voice: 2719, compound: 884, movement: 67, pair: 199, paper: 12 })
  assert.deepEqual(extras, {voice:408, movement:61, formation:105, pair:78, lexical:96})
  assert.equal(count, 17421)
  assert.equal(visited.size, 96)
})

test('N3 同形语态、复合动词、注音和原卷疑点仅在指定位置处理', async () => {
  const { resources } = JSON.parse(await readFile('.qw-pages/full-release-manifest.json','utf8'))
  registerArchive(await load(resources.archive))
  const readLine = createLineReader(resources.lines, load)
  const check = async (name, p, quote, expected) => {
    const page = archive.get('jlpt-n3-' + name)
    const {paragraphs, articleVersion} = page.snapshot
    const {units} = segmentLine(paragraphs[p], await readLine(page, p), articleVersion, p)
    const hit = units.find(u => u.quote === quote)
    assert(hit, name + ' · ' + quote)
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(hit[key],value,name + ' · ' + key)
    assert.equal(paragraphs[p].slice(hit.start,hit.end),quote)
  }
  await check('2010-07-reading-01',1,'払わされる',{lemma:'払う',voice:'S'})
  await check('2010-07-reading-05',3,'出し合い',{lemma:'出し合う',compound:['出す','合う','出し']})
  await check('2012-12-reading-07',2,'食べられます',{lemma:'食べる',voice:'K'})
  await check('2012-12-reading-07-questions',7,'食べられない',{lemma:'食べる',voice:'B'})
  await check('2012-12-reading-08',12,'買い取れなかった',{lemma:'買い取る',roles:['可能形','否定','过去或完成']})
  await check('2014-07-reading-08',1,'はいりません',{isolated:true})
  await check('2018-12-reading-05',2,'腰こし',{lemma:'腰',kana:'こし'})
  await check('2018-12-reading-05',3,'我慢がまんしよう',{lemma:'我慢する'})
  await check('2021-07-reading-06',1,'まっていた',{isolated:true})
  await check('2022-12-reading-07',1,'ぬるめ',{lemma:'ぬるめ',kana:'ぬるめ'})
})

test('真题反查包与所有场次的教学划分逐条一致，仅包含词形和区间', async () => {
  const { resources } = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  registerArchive(await load(resources.archive))
  const rebuilt = newTeachingIndex()
  for (const [exam, hash] of Object.entries(resources.lines)) {
    if (exam === 'originals') continue
    const pages = await load(hash)
    for (const [id, page] of Object.entries(pages)) indexPage(rebuilt, id, page)
  }
  const index = await load(resources.teaching)
  assert.deepEqual(index, JSON.parse(JSON.stringify(rebuilt)))
  assert.equal(index.pages.length, 1936)
  assert.equal(teachingHits(index, archive, '单词:湧き出る').length, 4)
  assert.equal(teachingHits(index, archive, '语法:～ば～ほど').length, 31)
  assert.ok(teachingHits(index, archive, '词组:身につける').some((h) => h.section === '选项'))
})

test('同场并发请求合并，失败可重试，过期版本与错位分词不能套用到当前原文', async () => {
  const { resources } = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  registerArchive(await load(resources.archive))
  const page = archive.get('jlpt-n1-2010-07-reading-01')
  const q = archive.get(page.snapshot.articleId + '-questions')
  const lines = await load(resources.lines[page.exam])
  let calls = 0
  const readLine = createLineReader(resources.lines, async () => {
    if (++calls === 1) throw Error('离线')
    return lines
  })
  await assert.rejects(readLine(page, 0), /离线/)
  await Promise.all([readLine(page, 0), readLine(q, 1)])
  assert.equal(calls, 2)
  for (const changed of [{ articleVersion: 'old' }, { paragraphs: ['错位'] }]) {
    const stale = { ...page, snapshot: { ...page.snapshot, ...changed } }
    await assert.rejects(readLine(stale, 0), /不一致/)
  }
  assert.ok((await readLine(page, 0)).length)
})

test('保留最近三份分词，重读的场次不会先被淘汰', async () => {
  const { resources } = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  registerArchive(await load(resources.archive))
  const calls = []
  const readLine = createLineReader(resources.lines, (hash) => {
    calls.push(hash)
    return load(hash)
  })
  const pages = ['2010-07', '2010-12', '2011-07', '2011-12'].map((date) =>
    archive.get('jlpt-n1-' + date + '-reading-01'))
  for (const n of [0, 1, 2, 0, 3, 0, 1]) await readLine(pages[n], 0)
  assert.deepEqual(calls, [0, 1, 2, 3, 1].map((n) => resources.lines[pages[n].exam]))
})
