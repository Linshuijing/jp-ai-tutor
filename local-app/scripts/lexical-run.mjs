import { canonical } from './lexical-recover.mjs'
import { unlinkSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hash, prompt, parse, models, solReview, project } from './lexical-batches.mjs'
import assert from 'node:assert/strict'
const [key, name, limit = '1'] = process.argv.slice(2)
assert(/^[a-f0-9]{16}$/.test(key) && Object.hasOwn(models, name))
if (process.env.CHIDOKU_SOL_ONLY === '1') assert.equal(name, 'sol')
const only = process.env.CHIDOKU_REPAIR_IDS
if (only) assert(/^\d{4}(,\d{4})*$/.test(only) && name !== 'sol')
const resume = process.argv[5]
const dir = resolve(resume || process.env.CHIDOKU_BATCH_DIR || '.private/lexical/' + key)
assert.equal(basename(dir), key)
if (resume) {
  const marker = join(dir, name + '.active')
  writeFileSync(marker, String(process.pid), { flag: 'wx' })
  process.on('exit', () => unlinkSync(marker))
}
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const { rows, version } = read(dir + '/manifest.json')
assert.equal(hash(rows), version)
assert(version.startsWith(key))
for (const {
  fields: [title, reads, pos],
} of rows)
  assert.deepEqual(project({ title, reads, pos }), [title, reads, pos])
const cwd = mkdtempSync(join(tmpdir(), 'chidoku-lex-'))
function request(input) {
  const sol = name === 'sol'
  const args = sol
    ? [
        process.env.CHIDOKU_CODEX_JS,
        'exec',
        '--ephemeral',
        '--skip-git-repo-check',
        '-s',
        'read-only',
        '-m',
        models.sol,
        '-c',
        'model_reasoning_effort="low"',
        '-',
      ]
    : ['run', '--pure', '--format', 'json', '-m', models[name]]
  if (sol) assert(process.env.CHIDOKU_CODEX_JS)
  const child = spawn(sol ? process.execPath : 'opencode', args, {
    cwd,
    windowsHide: true,
    env: {
      ...process.env,
      OPENCODE_CONFIG_CONTENT: JSON.stringify({
        provider: {
          'bailian-token-plan': {
            models: { [models[name].split('/')[1]]: { options: { thinking: { type: 'disabled' } } } },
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
  const t = setTimeout(() => child.kill(), 420000)
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => {
      clearTimeout(t)
      try {
        const events = sol
          ? []
          : stdout
              .trim()
              .split(/\r?\n/)
              .filter(Boolean)
              .map((x) => JSON.parse(x))
        const body = sol
          ? stdout
          : events
              .filter((e) => e.type === 'text')
              .map((e) => e.part.text)
              .join('\n')
        if (code || !body.trim() || events.some((e) => e.type === 'error' || e.type === 'tool_use')) {
          const reason = (stderr + ' ' + stdout).match(
            /unauthorized|not supported|rate.limit|usage.limit|quota|invalid.api.key|401|403|429|timeout|model.not.found|not logged in|authentication|permission denied|insufficient|not available/gi,
          )
          throw Error(
            'provider ' +
              code +
              ' ' +
              JSON.stringify(reason?.slice(0, 4) ?? events.map((e) => e.type).slice(0, 6)),
          )
        }
        resolve(body)
      } catch (e) {
        reject(e)
      }
    })
  })
}
const save = (p, x) => {
  writeFileSync(p + '.tmp', JSON.stringify(x))
  renameSync(p + '.tmp', p)
}
mkdirSync(dir + '/' + name, { recursive: true })
let done = 0,
  failures = 0
for (let j = 0; j < rows.length && done < Number(limit); j += 50) {
  if (existsSync(dir + '/PAUSE')) break
  const batch = rows.slice(j, j + 50),
    id = String(j / 50).padStart(4, '0')
  if (only && !only.split(',').includes(id)) continue
  const path = (who) => dir + '/' + who + '/' + id + '.json'
  let selection = batch.map((_, i) => i)
  if (name === 'sol' && !batch.every((r) => r.priority <= 2 || r.risk.length)) {
    if (process.env.CHIDOKU_SOL_ONLY === '1' && !existsSync(path('qwen'))) {
      // No new Qwen calls. Sol independently checks DS-only rows.
      assert(existsSync(path('ds')))
    } else {
      while (
        !['qwen', 'ds'].every((w) => existsSync(path(w))) &&
        !existsSync(dir + '/PAUSE') &&
        ['qwen', 'ds'].some((w) => existsSync(dir + '/' + w + '.active')) &&
        !['qwen', 'ds'].some((w) => !existsSync(path(w)) && !existsSync(dir + '/' + w + '.active'))
      )
        await new Promise((r) => setTimeout(r, 10000))
      if (existsSync(dir + '/PAUSE')) break
      if (!['qwen', 'ds'].every((w) => existsSync(path(w)))) continue
      const [a, b] = ['qwen', 'ds'].map((w) => {
        const { model, selection, digest } = read(path(w))
        assert.equal(model, models[w])
        assert.deepEqual(
          selection,
          batch.map((_, i) => i),
        )
        assert.equal(digest, hash([model, prompt(batch), selection]))
        return parse(readFileSync(path(w) + '.txt', 'utf8'), batch)
      })
      selection = selection.filter((i) => solReview(batch[i], a[i], b[i]))
    }
  }
  const target = selection.map((i) => batch[i]),
    input = prompt(target),
    digest = hash([models[name], input, selection])
  const file = path(name)
  if (existsSync(file)) {
    const prior = read(file)
    assert.equal(prior.digest, digest)
    assert.equal(prior.model, models[name])
    continue
  }

  try {
    let raw = existsSync(file + '.txt')
      ? readFileSync(file + '.txt', 'utf8')
      : target.length
        ? await request(input)
        : ''
    writeFileSync(file + '.txt', raw)
    let items
    try {
      items = []
      if (target.length) {
        const { normalized, items: normalizedItems } = canonical(raw, target)
        items = normalizedItems
        if (normalized !== raw.trim().replaceAll('\r', '')) {
          if (!existsSync(file + '.original')) writeFileSync(file + '.original', raw)
          writeFileSync(file + '.txt', normalized)
        }
      }
    } catch (err) {
      if (!existsSync(file + '.original')) writeFileSync(file + '.original', raw)
      const aligned =
        raw.trim().split(/\r?\n/).length === target.length &&
        raw
          .trim()
          .split(/\r?\n/)
          .every((l, i) => l.split('|')[0].trim() === String(i + 1))
      const recover = async (group, offset, depth) => {
        try {
          return canonical(group.text, group.rows).items
        } catch (error) {
          if (depth === 0) {
            const lines = group.text.trim().split(/\r?\n/)
            if (
              lines.length !== group.rows.length ||
              !lines.every((l, i) => l.split('|')[0].trim() === String(i + 1))
            )
              throw error
            const retry = []
            const parsed = lines.map((line, i) => {
              try {
                return canonical(line.replace(/^\s*\d+/, '1'), [group.rows[i]]).items[0]
              } catch {
                retry.push(i)
                return null
              }
            })
            if (!retry.length) return parsed
            const subset = retry.map((i) => group.rows[i])
            const cache = file + '.retry-' + hash(subset).slice(0, 16)
            const text = existsSync(cache)
              ? readFileSync(cache, 'utf8')
              : await request(prompt(subset) + '\n只输出规定的单字标签。无法归类标疑。')
            writeFileSync(cache, text)
            const fixed = canonical(text, subset).items
            retry.forEach((r, i) => (parsed[r] = fixed[i]))
            return parsed
          }
          if (group.rows.length === 1) throw error
          const size = Math.ceil(group.rows.length / 2),
            all = []
          for (let k = 0; k < group.rows.length; k += size) {
            const sub = group.rows.slice(k, k + size),
              cache =
                file +
                (aligned ? '.subset-' + hash(sub).slice(0, 16) + '-' : '.part-') +
                depth +
                '-' +
                (offset + k)
            const text = existsSync(cache)
              ? readFileSync(cache, 'utf8')
              : await request(prompt(sub) + '\n只用指定简体单字标签，备注为空用-，行号从1开始。')
            writeFileSync(cache, text)
            all.push(...(await recover({ text, rows: sub }, offset + k, depth - 1)))
          }
          return all
        }
      }
      const lines = raw.trim().split(/\r?\n/)

      if (aligned) {
        const invalid = []
        items = lines.map((line, i) => {
          try {
            return canonical(line.replace(/^\s*\d+/, '1'), [target[i]]).items[0]
          } catch {
            invalid.push(i)
            return null
          }
        })
        const subset = invalid.map((i) => target[i])
        const cache = file + '.repair-' + hash(invalid).slice(0, 12)
        const text = existsSync(cache)
          ? readFileSync(cache, 'utf8')
          : await request(prompt(subset) + '\n严格使用约定的单字编码，不得使用数字或其他标签。行号从1开始。')
        writeFileSync(cache, text)
        const fixed = await recover({ text, rows: subset }, 0, 1)
        invalid.forEach((row, n) => (items[row] = fixed[n]))
      } else {
        items = await recover({ text: raw, rows: target }, 0, 2)
      }
      raw = items.map((x, i) => [i + 1, x.labels.join(''), x.remark].join('|')).join('\n')
      writeFileSync(file + '.txt', raw)
    }
    save(file, { digest, selection, model: models[name], items })
    failures = 0
    console.log(new Date().toISOString(), name, id, items.length)
  } catch (e) {
    console.error(new Date().toISOString(), name, id, String(e).slice(0, 100))
    if (existsSync(file + '.txt')) save(file + '.bad', { digest, reason: 'format' })
    if (++failures >= 3) throw Error('连续三批异常，停止本通道')
  }
  done++
}
