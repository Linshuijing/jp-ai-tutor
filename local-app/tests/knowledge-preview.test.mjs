import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as pathJoin } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { hash, project } from '../scripts/lexical-batches.mjs'
import { canonical } from '../scripts/lexical-recover.mjs'
import { preview, knowledgePreview } from '../scripts/knowledge-preview.mjs'
import { buildFamilies, compare, describe, conflicts } from '../src/edition/families.mjs'
import { indexCards } from '../src/edition/catalog.mjs'
import { classify } from '../src/edition/taxonomy.mjs'
import { senseOptions } from '../src/edition/notebook.mjs'
const card = {
  id: 'word',
  title: '湧き出る',
  kind: '词汇',
  reads: ['わきでる'],
  pos: ['自动2'],
  senses: ['涌出'],
}
const rows = [{ ids: ['word'], fields: project(card) }],
  manifest = { version: hash(rows), rows }
const vote = { labels: ['动', '一', '自', '复'], remark: 'private', parts: ['湧く', '湧き', '出る'] }
const record = { ...rows[0], qwen: { ...vote, labels: ['动', '五', '自', '复'] }, ds: vote, sol: vote }
const snapshot = preview(manifest, [record])
test('对照只发送必要字段，原始备注留在本机服务端', () => {
  assert(!JSON.stringify(snapshot).includes('private'))
  assert.deepEqual(compare(snapshot.rows[0].votes), ['活用'])
  assert.match(describe(snapshot.rows[0].votes[1]), /一段/)
  assert.deepEqual(snapshot.coverage, { qwen: 1, ds: 1, sol: 1, available: 1, missing: 0, paired: 1 })
})
test('替代复核单独展示，不冒充原 Sol 结果', () => {
  const alternate = preview(
    manifest,
    [record],
    new Map([['0000', { selection: [0], items: [{ ...vote, labels: ['动', '五', '自', '复'] }] }]]),
  )
  assert.deepEqual(alternate.rows[0].alternate, { labels: '动五自复', parts: ['湧く', '湧き', '出る'] })
  assert.equal(alternate.rows[0].votes[2].labels, '动一自复')
})
test('拒绝乱序、篡改清单和无法复原整词的拆分', () => {
  assert.throws(() => preview(manifest, [{ ...record, ids: ['different'] }]))
  assert.throws(() => preview({ ...manifest, version: 'wrong' }, [record]))
  assert.throws(() => preview(manifest, [{ ...record, ds: { ...vote, parts: ['湧く', '湧い', '出る'] } }]))
})
test('同词不同来源去重，不改收藏或原词性', () => {
  const index = indexCards([card, { ...card, id: 'db:other' }])
  const original = structuredClone(index),
    before = senseOptions(card)
  const families = buildFamilies(index, classify(index), snapshot)
  assert.equal(families.family.get('后项 出る').size, 1)
  assert(families.labelsById.get(card.id).has('前项 湧く'))
  assert(families.labelsById.get(card.id).has('活用分歧'))
  assert(!families.byId.has('db:other'))
  assert.deepEqual(index, original)
  assert.deepEqual(senseOptions(card), before)
})
test('变更记录不可自动套用，缺票不得当作一致', () => {
  const index = indexCards([{ ...card, pos: ['动词'] }])
  const f = buildFamilies(index, classify(index), snapshot)
  assert(f.byId.get('word').stale)
  assert(!f.labelsById.get('word').has('标签一致'))
  const partial = preview(manifest, [{ ...record, qwen: null, sol: null }])
  const full = indexCards([card])
  assert(!buildFamilies(full, classify(full), partial).labelsById.get('word').has('已双审'))
})
test('括号中的义项说明未发送，不误报版本变化', () => {
  const grammar = { ...card, title: '～そうだ（样态）', kind: '语法', reads: [], pos: [] }
  const index = indexCards([grammar])
  const f = buildFamilies(index, classify(index), {
    rows: [{ ...snapshot.rows[0], title: '～そうだ', reads: [], pos: [], votes: [null, null, null] }],
  })
  assert.equal(f.byId.get('word').stale, false)
})
test('恢复可解释格式，拒绝动二与重复行', () => {
  assert.deepEqual(canonical('1|名·ナ形|-', rows).items[0].labels.sort(), ['ナ', '名'].sort())
  const variant = canonical('1|形イ組|形イ組', rows).items[0]
  assert.deepEqual(variant.labels, ['形', '组'])
  assert.equal(variant.remark, '形イ組')
  assert.equal(canonical('1|名|-||', rows).items[0].remark, '-')
  assert.throws(() => canonical('1|名|-|extra|', rows))
  assert.throws(() => canonical('1|动二他|-', rows))
  assert.throws(() => canonical('1|名|-\n1|名|-', [...rows, ...rows]))
})
test('对照接口拒绝跨端口、无标识与写请求', () => {
  const headers = { host: '127.0.0.1:4196', 'x-chidoku': 'library' }
  for (const req of [
    { headers: {} },
    { headers: { ...headers, origin: 'http://127.0.0.1:4195' } },
    { headers, method: 'POST' },
  ]) {
    let status
    knowledgePreview('missing')(
      { url: '/api/knowledge-preview', method: 'GET', ...req },
      {
        setHeader() {},
        writeHead(s) {
          status = s
        },
        end() {},
      },
    )
    assert.equal(status, 403)
  }
})

test('替代批次写入后刷新审核接口会重建快照', () => {
  const dir = mkdtempSync(pathJoin(tmpdir(), 'chidoku-preview-'))
  const path = (name) => pathJoin(dir, name)
  const request = { url: '/api/knowledge-preview', method: 'GET', headers: { host: '127.0.0.1:4196', 'x-chidoku': 'library' } }
  const readSnapshot = () => {
    let body, status
    knowledgePreview(dir)(request, {
      setHeader() {},
      writeHead(value) {
        status = value
      },
      end(value) {
        body = value
      },
    })
    assert.equal(status, 200)
    return JSON.parse(gunzipSync(body).toString('utf8'))
  }
  try {
    writeFileSync(path('manifest.json'), JSON.stringify(manifest))
    writeFileSync(path('results.json'), JSON.stringify([record]))
    assert.equal(readSnapshot().rows[0].alternate, null)

    mkdirSync(path('alt'))
    const altPath = pathJoin(dir, 'alt', '0000.json')
    writeFileSync(altPath, JSON.stringify({ selection: [0], items: [{ ...vote, labels: ['动', '五', '自', '复'] }] }))
    const future = new Date(Date.now() + 2000)
    utimesSync(altPath, future, future)
    assert.deepEqual(readSnapshot().rows[0].alternate, { labels: '动五自复', parts: ['湧く', '湧き', '出る'] })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('单方漏标和兼用不当作明确冲突，完整拆分不同时单独标出', () => {
  assert.deepEqual(conflicts([vote, { labels: '动', parts: null }, null]), [])
  assert.deepEqual(conflicts([vote, { labels: '动自他', parts: null }, null]), [])
  assert.deepEqual(conflicts([vote, { labels: '动五他', parts: null }, null]), ['活用', '自他'])
  assert.deepEqual(conflicts([vote, { ...vote, parts: ['別', '湧き', '出る'] }, null]), ['拆分'])
})
