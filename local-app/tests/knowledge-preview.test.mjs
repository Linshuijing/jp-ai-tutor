import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as pathJoin } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { hash, models, parse, project, prompt } from '../scripts/lexical-batches.mjs'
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
  assert.deepEqual(snapshot.coverage, { qwen: 1, ds: 1, sol: 1, alternate: 0, available: 1, missing: 0, paired: 1, crossChecked: 1 })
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

const altModel = 'bailian-token-plan/qwen3.8-max'
const batch = (model, items, input = rows, selection = [0]) => ({
  model, selection, items,
  ...(model === altModel ? { reviewer: 'alternate' } : {}),
  digest: hash([model, prompt(input), selection]),
})
function serve(dir) {
  const middleware = knowledgePreview(dir)
  return (code = 200) => {
    let body, status
    middleware({ url: '/api/knowledge-preview', method: 'GET',
      headers: { host: '127.0.0.1:4196', 'x-chidoku': 'library' } }, {
      setHeader() {},
      writeHead(value) { status = value },
      end(value) { body = value },
    })
    assert.equal(status, code)
    if (code === 200) return JSON.parse(gunzipSync(body))
    assert.equal(body, undefined)
  }
}
test('补审仅计一次，单列替代来源，不给原结果强加一致或冲突', () => {
  const alt = new Map([['0000', { selection: [0], items: [record.qwen] }]])
  const snap = preview(manifest, [{ ...record, qwen: null, sol: null }], alt)
  assert.equal(snap.coverage.crossChecked, 1)
  assert.equal(snap.coverage.paired, 0)
  assert.equal(snap.coverage.alternate, 1)
  assert.equal(snap.coverage.sol, 0)
  const index = indexCards([card])
  const group = buildFamilies(index, classify(index), snap).labelsById.get(card.id)
  for (const key of ['千问替代复核', '仅替代补齐双审']) assert(group.has(key))
  for (const key of ['已双审', 'Sol 已审', '标签一致', '明确冲突']) assert(!group.has(key))
  assert.equal(preview(manifest, [record], alt).coverage.crossChecked, 1)
})
test('补齐未汇总的 Sol 批次并重新校验原回复，不覆盖旧票或改动汇总', (t) => {
  const dir = mkdtempSync(pathJoin(tmpdir(), 'chidoku-sol-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = (name) => pathJoin(dir, name)
  const raw = '1|动一自复|湧く+湧き+出る'
  const sol = batch(models.sol, parse(raw, rows))
  const report = JSON.stringify([{ ...record, qwen: null, sol: null }])
  writeFileSync(path('manifest.json'), JSON.stringify(manifest))
  writeFileSync(path('results.json'), report)
  const get = serve(dir)
  assert.equal(get().coverage.sol, 0)
  mkdirSync(path('sol'))
  writeFileSync(path('sol/0000.json.txt'), raw)
  writeFileSync(path('sol/0000.json'), JSON.stringify(sol))
  const updated = get()
  assert.equal(updated.coverage.sol, 1)
  assert.equal(updated.coverage.paired, 1)
  const index = indexCards([card])
  assert(buildFamilies(index, classify(index), updated).labelsById.get(card.id).has('Sol 已审'))
  assert.equal(readFileSync(path('results.json'), 'utf8'), report)
  writeFileSync(path('sol/0000.json.txt'), '1|名|-')
  get(503)
  writeFileSync(path('sol/0000.json.txt'), raw)
  writeFileSync(path('results.json'), JSON.stringify([{ ...record, sol: record.qwen }]))
  get(503)
})
test('旧提示与新版提示须有匹配摘要，来源错位、重复行、缺行及错误清单均拒绝', (t) => {
  const dir = mkdtempSync(pathJoin(tmpdir(), 'chidoku-alt-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = (name) => pathJoin(dir, name)
  writeFileSync(path('manifest.json'), JSON.stringify(manifest))
  writeFileSync(path('results.json'), JSON.stringify([record]))
  mkdirSync(path('alt'))
  const alt = batch(altModel, [record.qwen])
  const write = (patch) => writeFileSync(path('alt/0000.json'), JSON.stringify({ ...alt, ...patch }))
  for (const patch of [
    { digest: 'wrong' }, { reviewer: 'sol' }, { model: models.sol }, { items: [] },
    { selection: [0, 0], items: [vote, vote] }, { selection: [1] }, { items: [null] },
  ]) {
    write(patch)
    serve(dir)(503)
  }
  const get = serve(dir)
  const input = prompt(rows) + '\n格式补充：每行只能有三个字段，使用两个竖线分隔；备注中禁止出现竖线、换行或表头，不要输出代码块。'
  write({ digest: hash([altModel, input, [0]]) })
  assert.equal(get().coverage.alternate, 1)
  writeFileSync(path('manifest.json'), JSON.stringify({ ...manifest, version: 'stale' }))
  get(503)
})

test('替代批次写入后刷新审核接口会重建快照', () => {
  const dir = mkdtempSync(pathJoin(tmpdir(), 'chidoku-preview-'))
  const path = (name) => pathJoin(dir, name)
  const readSnapshot = serve(dir)
  try {
    writeFileSync(path('manifest.json'), JSON.stringify(manifest))
    writeFileSync(path('results.json'), JSON.stringify([record]))
    assert.equal(readSnapshot().rows[0].alternate, null)

    mkdirSync(path('alt'))
    const altPath = pathJoin(dir, 'alt', '0000.json')
    writeFileSync(altPath, JSON.stringify(batch(altModel, [record.qwen])))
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
