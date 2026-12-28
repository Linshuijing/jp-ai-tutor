import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync, unlinkSync, existsSync, openSync, closeSync } from 'node:fs'
import assert from 'node:assert/strict'
const key = process.argv[2]
assert(/^[a-f0-9]{16}$/.test(key))
const dir = process.argv[3] || '.private/lexical/' + key
process.env.CHIDOKU_BATCH_DIR = dir
assert(existsSync(dir + '/manifest.json') && !existsSync(dir + '/PAUSE'))
const lock = dir + '/supervisor.pid'
writeFileSync(lock, String(process.pid), { flag: 'wx' })
const run = (name) =>
  new Promise((resolve) => {
    const prefix = dir + '/' + name
    writeFileSync(prefix + '.active', String(process.pid))
    const log = openSync(prefix + '.log', 'a'),
      err = openSync(prefix + '.err', 'a')
    const child = spawn(process.execPath, ['scripts/lexical-run.mjs', key, name, '414'], {
      windowsHide: true,
      stdio: ['ignore', log, err],
    })
    closeSync(log)
    closeSync(err)
    child.on('exit', (code) => {
      unlinkSync(prefix + '.active')
      console.log(name, code)
      resolve(code)
    })
  })
function report() {
  const status = spawnSync(process.execPath, ['scripts/lexical-report.mjs', key], {
    windowsHide: true,
    stdio: 'inherit',
  })
  if (status.status !== 0) process.exitCode = 1
}
try {
  report()
  const timer = setInterval(report, 120000)
  const results = await Promise.all(['qwen', 'ds', 'sol'].map(run))
  clearInterval(timer)
  report()
  if (results.some((code) => code !== 0)) process.exitCode = 1
} finally {
  unlinkSync(lock)
}
