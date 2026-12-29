// Run an independent replacement review without overwriting qwen, ds or sol.
// The output is deliberately kept under <batch>/alt and is not a formal dictionary import.
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { canonical } from './lexical-recover.mjs'
import { hash, prompt, solReview } from './lexical-batches.mjs'

const [key, idsArg = '', limitArg = '0'] = process.argv.slice(2)
assert(/^[a-f0-9]{16}$/.test(key), 'batch key is required')
const dir = resolve(process.env.CHIDOKU_BATCH_DIR || '.private/lexical/' + key)
assert.equal(dir.split(/[\\/]/).at(-1), key)
const model = process.env.CHIDOKU_ALT_MODEL || 'bailian-token-plan/qwen3.8-max'
const outDir = join(dir, 'alt')
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const manifest = read(join(dir, 'manifest.json'))
const rows = manifest.rows
const ids = idsArg
  ? idsArg.split(',').filter(Boolean)
  : process.env.CHIDOKU_ALT_MISSING_SOL === '1'
    ? rows
        .map((_, i) => String(Math.floor(i / 50)).padStart(4, '0'))
        .filter((id, i, all) => all.indexOf(id) === i && !existsSync(join(dir, 'sol', id + '.json')))
    : rows.map((_, i) => String(Math.floor(i / 50)).padStart(4, '0'))
const uniqueIds = [...new Set(ids)]
const limit = Number(limitArg) > 0 ? Number(limitArg) : Infinity
mkdirSync(outDir, { recursive: true })

function batchFor(id) {
  const n = Number(id)
  assert(Number.isInteger(n) && n >= 0)
  return rows.slice(n * 50, n * 50 + 50)
}

function loadItems(name, id) {
  const file = join(dir, name, id + '.json')
  if (!existsSync(file)) return null
  const data = read(file)
  assert(Array.isArray(data.items) && data.items.length === data.selection.length)
  return data.items
}

function targetFor(id, batch) {
  const qwen = loadItems('qwen', id)
  const ds = loadItems('ds', id)
  // Mirror the original Sol selection when both prior reviews exist.
  // If Qwen is absent, review the complete batch instead of guessing which rows to omit.
  if (!qwen || !ds || qwen.length !== batch.length || ds.length !== batch.length)
    return batch.map((_, i) => i)
  return batch.map((row, i) => (solReview(row, qwen[i], ds[i]) ? i : -1)).filter((i) => i >= 0)
}

function request(input) {
  return new Promise((resolveRequest, reject) => {
    const child = spawn('opencode', ['run', '--pure', '--format', 'json', '-m', model], {
      cwd: resolve(dir, '..', '..', '..'),
      windowsHide: true,
      env: {
        ...process.env,
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          provider: {
            'bailian-token-plan': {
              models: { [model.split('/')[1]]: { options: { thinking: { type: 'disabled' } } } },
            },
          },
        }),
        OPENCODE_PERMISSION: '{"*":"deny"}',
      },
    })
    let stdout = '',
      stderr = ''
    child.stdout.setEncoding('utf8').on('data', (s) => (stdout += s))
    child.stderr.setEncoding('utf8').on('data', (s) => (stderr += s))
    child.stdin.on('error', () => {})
    child.stdin.end('直接输出结果，每项只做简短判断，不要展开分析。\n' + input)
    const timer = setTimeout(() => child.kill(), 420000)
    child.once('error', reject)
    child.once('close', (code) => {
      clearTimeout(timer)
      try {
        const events = stdout
          .trim()
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => JSON.parse(line))
        const body = events
          .filter((event) => event.type === 'text')
          .map((event) => event.part.text)
          .join('\n')
        if (code || !body.trim() || events.some((event) => event.type === 'error' || event.type === 'tool_use'))
          throw Error('provider ' + code + ' ' + stderr.slice(-400))
        resolveRequest(body)
      } catch (error) {
        reject(error)
      }
    })
  })
}

async function review(id) {
  const batch = batchFor(id)
  assert(batch.length > 0, 'empty batch ' + id)
  const selection = targetFor(id, batch)
  const target = selection.map((i) => batch[i])
  const input =
    prompt(target) +
    '\n格式补充：每行只能有三个字段，使用两个竖线分隔；备注中禁止出现竖线、换行或表头，不要输出代码块。'
  const digest = hash([model, input, selection])
  const file = join(outDir, id + '.json')
  if (existsSync(file)) {
    const prior = read(file)
    assert.equal(prior.model, model)
    if (prior.digest !== digest) console.warn(new Date().toISOString(), id, 'existing prompt version preserved')
    return { id, skipped: true, items: prior.items.length }
  }
  if (!target.length) {
    writeFileSync(file, JSON.stringify({ model, reviewer: 'alternate', digest, selection, items: [] }))
    return { id, skipped: false, items: 0 }
  }
  const strictInput = (subset, attempt = 0) =>
    prompt(subset) +
    '\n格式补充：每行只能有三个字段，使用两个竖线分隔；备注中禁止出现竖线、换行或表头，不要输出代码块。' +
    (attempt ? '\n上一版格式不合格。请重新完整输出，严格使用 行号|标签串|备注，每行一条。无法确定时只用疑标签。' : '')
  async function recover(subset, depth = 0) {
    let lastError
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const raw = await request(strictInput(subset, attempt))
        return canonical(raw, subset).items
      } catch (error) {
        lastError = error
      }
    }
    if (subset.length === 1)
      return [{ labels: ['疑'], remark: '模型格式异常，待人工复核', parts: null }]
    if (depth >= 6) throw lastError
    const half = Math.ceil(subset.length / 2)
    return [...(await recover(subset.slice(0, half), depth + 1)), ...(await recover(subset.slice(half), depth + 1))]
  }
  const items = await recover(target)
  const raw = items.map((item, i) => [i + 1, item.labels.join(''), item.remark].join('|')).join('\n')
  writeFileSync(join(outDir, id + '.txt'), raw)
  const tmp = file + '.tmp'
  writeFileSync(
    tmp,
    JSON.stringify({ model, reviewer: 'alternate', digest, selection, items }),
  )
  renameSync(tmp, file)
  return { id, skipped: false, items: items.length }
}

let done = 0
for (const id of uniqueIds) {
  if (done >= limit) break
  try {
    const result = await review(id)
    console.log(new Date().toISOString(), id, result.skipped ? 'existing' : 'saved', result.items)
  } catch (error) {
    console.error(new Date().toISOString(), id, String(error).slice(0, 300))
    process.exitCode = 1
    break
  }
  done++
}
