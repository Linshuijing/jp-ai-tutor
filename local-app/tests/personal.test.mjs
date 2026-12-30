import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { editionAI } from '../scripts/edition-ai.mjs'

const root = new URL('../.qw-pages/personal/', import.meta.url)
const password = randomUUID()
const origin = 'https://5epepddl.qwenwork.host'
const auth = { Authorization: 'Basic ' + Buffer.from('chidoku:' + password).toString('base64') }
async function start(t, env) {
  const child = spawn(process.execPath, ['start.mjs'], {
    cwd: root,
    env: { SystemRoot: process.env.SystemRoot, PORT: '0', CHIDOKU_ORIGIN: 'http://127.0.0.1:4195', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => child.kill())
  const line = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('startup failed')
    }),
  ])
  const url = 'http://127.0.0.1:' + String(line[0]).trim().split(' ').at(-1)
  return (path, headers = auth, body) => fetch(url + path, { headers, method: body ? 'POST' : 'GET', body })
}
test('private artifact contains only the personal runtime, no local N2 passages or legacy web', async () => {
  const files = (await readdir(root, { recursive: true })).map((x) => x.replaceAll('\\', '/'))
  const photos = files.filter(f => /^web\/assets\/(dawn|spring|summer|fall|study|journal)-[\w-]+\.webp$/.test(f))
  assert.deepEqual(photos.map(f => f.split('/').pop().split('-')[0]).sort(), ['dawn','fall','journal','spring','study','summer'])
  const fonts = files.filter(f => /^web\/assets\/(Serif|Sans)-[\w-]+\.woff2$/.test(f))
  assert.equal(fonts.length, 2)
  assert.equal(files.length - photos.length - fonts.length, 7)
  const sample = JSON.parse(await readFile(new URL('../src/n2/sample.json', import.meta.url)))
  for (const name of files.filter((f) => /\.m?js$/.test(f))) {
    const code = await readFile(new URL(name, root), 'utf8')
    for (const rows of Object.values(sample.materials))
      for (const { text } of rows) if (text.length > 10) assert.equal(code.includes(text), false)
    assert(!code.includes('CHIDOKU_MODEL_DIR'))
  }
})
test('missing password exposes only health, no reading or AI', async (t) => {
  const get = await start(t, {})
  assert.equal((await (await get('/healthz')).json()).version, '1.3')
  for (const path of ['/', '/api/edition-practice', '/reading.html'])
    assert.equal((await get(path)).status, 503)
})
test('private home and assets require login, local-only endpoints absent, AI optional', async (t) => {
  const get = await start(t, { CHIDOKU_PASSWORD: password })
  assert.equal((await get('/', {})).status, 401)
  const html = await (await get('/')).text()
  for (const photo of (await readdir(new URL('web/assets/', root))).filter(f=>/\.(webp|woff2)$/.test(f))) {
    const url='/assets/'+photo
    assert.equal((await get(url, {})).status, 401)
    assert.match((await get(url)).headers.get('content-type'), photo.endsWith('.woff2') ? /^font\/woff2/ : /^image\/webp/)
  }
  assert.match(html, /知読 · v1\.3/)
  assert.equal(await (await get('/reading.html')).text(), html)
  for (const [, path] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.equal((await get(path, {})).status, 401)
    assert.equal((await get(path)).status, 200)
  }
  for (const path of [
    '/start.mjs',
    '/.env',
    '/api/articles',
    '/api/chat',
    '/api/lexicon',
    '/data/articles.json',
  ])
    assert.equal((await get(path)).status, 404)
  assert.deepEqual(await (await get('/api/edition-practice')).json(), { configured: false })
})
test('deployed model ping requires login, correct origin and JSON, isolates credentials and throttles', async (t) => {
  let count = 0
  const model = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer fixture')
    let raw = ''
    for await (const part of req) raw += part
    assert.deepEqual(JSON.parse(JSON.parse(raw).messages[1].content), { test: 'connection' })
    count++
    if (count === 1) {
      res.writeHead(401)
      return res.end('fixture')
    }
    res.end(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }))
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  t.after(() => model.close())
  const get = await start(t, {
    CHIDOKU_PASSWORD: password,
    MODEL_NAME: 'mock',
    MODEL_API_KEY: 'fixture',
    MODEL_API_URL: 'http://127.0.0.1:' + model.address().port,
  })
  const path = '/api/edition-practice',
    headers = { ...auth, Origin: 'http://127.0.0.1:4195', 'Content-Type': 'application/json' }
  const post = (h = headers, b = '{"action":"ping"}') => get(path, h, b)
  assert.equal((await post({})).status, 401)
  assert.equal((await post({ ...headers, Origin: origin })).status, 403)
  assert.equal((await post(headers, '{}')).status, 400)
  assert.equal((await post(headers, 'x'.repeat(21000))).status, 413)
  assert.equal(count, 0)
  assert.deepEqual(await (await post()).json(), { error: '模型密钥无效。' })
  for (let i = 1; i < 30; i++) assert.deepEqual(await (await post()).json(), { ok: true })
  assert.equal((await post()).status, 429)
  assert.equal(count, 30)
})
test('model timeout is distinct from invalid output', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new DOMException('fixture', 'TimeoutError')
  })
  const api = editionAI(
    { MODEL_NAME: 'mock', MODEL_API_URL: 'https://example.invalid', MODEL_API_KEY: 'fixture' },
    origin
  )
  const req = Object.assign([Buffer.from('{"action":"ping"}')], {
    url: '/api/edition-practice',
    method: 'POST',
    headers: { host: new URL(origin).host, origin, 'content-type': 'application/json' },
  })
  let code
  await api(req, {
    writeHead(n) {
      code = n
    },
    end(data) {
      assert.match(data, /超时/)
    },
  })
  assert.equal(code, 504)
})
