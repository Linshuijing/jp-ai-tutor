import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve('.qw-pages/chidoku-full')

test('全量发布包包含 N1/N2 真题清单与完整阅读题规模', async () => {
  const manifest = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  assert.deepEqual(
    { mode: manifest.mode, version: manifest.version, articles: manifest.articles, questions: manifest.questions },
    { mode: 'full', version: '1.3', articles: 720, questions: 1435 },
  )
  assert.match(manifest.buildId, /^[a-f0-9]{20}$/)

  const files = (await readdir(root, { recursive: true })).map((file) => file.replaceAll('\\', '/'))
  assert.ok(files.includes('web/index.html'))
  assert.ok(files.includes('start.mjs'))
  assert.equal(files.some((file) => /(?:server-secrets|SETUP_TOKEN|\.env|\.sqlite3|\/data\/)/i.test(file)), false)

  const assets = files.filter((file) => /^web\/assets\/.*\.js$/.test(file))
  const bundle = (await Promise.all(assets.map((file) => readFile(resolve(root, file), 'utf8')))).join('\n')
  assert.match(bundle, /jlpt-n1-2010-07-reading-01/)
  assert.match(bundle, /jlpt-n2-2026-07-reading-12/)
  assert.match(bundle, /jlpt-n1-2020-12-reading-11-questions/)
})
