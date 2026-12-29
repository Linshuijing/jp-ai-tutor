import { hash, models, parse, differences, prompt, solReview } from './lexical-batches.mjs'
import { readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs'
import assert from 'node:assert/strict'
const key = process.argv[2]
assert(/^[a-f0-9]{16}$/.test(key))
const dir = process.env.CHIDOKU_BATCH_DIR || '.private/lexical/' + key
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const { rows, version } = read(dir + '/manifest.json')
assert.equal(hash(rows), version)
assert(version.startsWith(key))
const totals = {
  records: rows.reduce((n, r) => n + r.ids.length, 0),
  groups: rows.length,
  qwen: 0,
  ds: 0,
  sol: 0,
  paired: 0,
  dsSolOnly: 0,
  parserChanges: [],
  required: 0,
  reviewed: 0,
  disagreement: 0,
  same: 0,
  unresolved: 0,
  fields: {},
  missing: { qwen: [], ds: [], sol: [] },
  invalid: [],
}
const audit = []
for (let j = 0; j < rows.length; j += 50) {
  const batch = rows.slice(j, j + 50),
    id = String(j / 50).padStart(4, '0')
  const data = {}
  for (const name of Object.keys(models)) {
    const file = dir + '/' + name + '/' + id + '.json'
    data[name] = new Map()
    if (!existsSync(file)) {
      totals.missing[name].push(id)
      if (existsSync(file + '.bad')) totals.invalid.push([name, id])
      continue
    }
    const { selection, model, digest, items } = read(file)
    assert.equal(model, models[name])
    assert(selection.every((i) => Number.isSafeInteger(i) && i >= 0 && i < batch.length))
    const target = selection.map((i) => batch[i])
    assert.equal(digest, hash([model, prompt(target), selection]))
    assert.equal(new Set(selection).size, selection.length)
    if (name !== 'sol') assert.equal(selection.length, batch.length)
    const results = target.length ? parse(readFileSync(file + '.txt', 'utf8'), target) : []
    if (hash(items) !== hash(results)) totals.parserChanges.push([name, id])
    selection.forEach((i, n) => data[name].set(i, results[n]))
    totals[name] += results.length
  }
  batch.forEach((row, i) => {
    const a = data.qwen.get(i),
      b = data.ds.get(i),
      c = data.sol.get(i)
    const partner = a ?? c
    const diff = partner && b ? differences(partner, b) : null
    if (!a && b && c) totals.dsSolOnly++
    const need = Boolean(b && (!a || solReview(row, a, b)))
    if (need) totals.required++
    if (need && c) totals.reviewed++
    if (diff) {
      totals.paired++
      if (diff.length) totals.disagreement++
      else totals.same++
      for (const f of diff) totals.fields[f] = (totals.fields[f] ?? 0) + 1
    }
    const uncertain = [a, b, c].some(
      (r) => r && (r.labels.includes('疑') || (r.labels.includes('复') && !r.parts)),
    )
    const status = !diff
      ? '待双审'
      : need && !c
        ? '待第三方'
        : diff.length ||
            uncertain ||
            row.risk.length ||
            partner.remark !== '-' ||
            b.remark !== '-' ||
            (a && c && (c.remark !== '-' || differences(a, c).length))
          ? '需核对'
          : '一致候选'
    if (status === '需核对') totals.unresolved++
    audit.push({ ...row, status, diff, qwen: a, ds: b, sol: c })
  })
}
totals.complete =
  totals.paired === rows.length &&
  totals.reviewed === totals.required &&
  !totals.invalid.some(([name]) => name !== 'qwen')
totals.updatedAt = new Date().toISOString()
totals.pairedRecords = audit.reduce((n, r) => n + (r.diff ? r.ids.length : 0), 0)
const compounds = audit.filter((r) => r.priority === 0)
totals.compounds = {
  total: compounds.length,
  paired: compounds.filter((r) => r.diff).length,
  threeAgree: compounds.filter(
    (r) =>
      r.qwen?.parts &&
      r.ds?.parts &&
      r.sol?.parts &&
      hash(r.qwen.parts) === hash(r.ds.parts) &&
      hash(r.qwen.parts) === hash(r.sol.parts),
  ).length,
}
const status = [
  '# 知読 · 词库交叉审核进度',
  '',
  '统计时间 ' + new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) + '（北京时间）',
  '',
  totals.complete
    ? '本轮已收齐，仍需核对争议项。'
    : '本轮尚未收齐。以下按有效返回统计，已提交但未返回的批次不计入。',
  '',
  '| 项目 | 数量 |',
  '|---|---:|',
  ...Object.entries({
    来源记录: totals.records,
    三字段去重: totals.groups,
    '千问 4 Max': totals.qwen,
    'DeepSeek V4.1 Flash': totals.ds,
    双审覆盖: totals.paired,
    其中仅DeepSeek和Sol: totals.dsSolOnly,
    已覆盖来源记录: totals.pairedRecords,
    标签与构词一致: totals.same,
    存在分歧: totals.disagreement,
    'Sol 已独立审核': totals.sol,
    Sol应审核: totals.required,
    Sol已按需审核: totals.reviewed,
    原通道格式未通过批次: totals.invalid.length,
    复合候选三方拆分相同: totals.compounds.threeAgree,
  }).map(([k, v]) => '| ' + k + ' | ' + v + ' |'),
  '',
  '复合动词只建立构词关系，不拆分精读、释义和收藏。模型一致仅代表候选一致。没有自动改写原词典或笔记。',
  '',
  '分歧字段可重叠。' +
    Object.entries(totals.fields)
      .map(([k, v]) => k + ' ' + v)
      .join('，'),
]
if (!process.argv.includes('--check')) {
  writeFileSync(dir + '/进度.md.tmp', status.join('\\n').replaceAll('\\n', '\n'))
  renameSync(dir + '/进度.md.tmp', dir + '/进度.md')
  for (const [name, data] of [
    ['results', audit],
    ['summary', totals],
  ]) {
    const file = dir + '/' + name + '.json'
    writeFileSync(file + '.' + process.pid + '.tmp', JSON.stringify(data))
    renameSync(file + '.' + process.pid + '.tmp', file)
  }
}
console.log({
  ...totals,
  missing: Object.fromEntries(Object.entries(totals.missing).map(([k, v]) => [k, v.length])),
  invalid: totals.invalid.length,
})
