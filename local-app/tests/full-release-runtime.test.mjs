import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import net from 'node:net'

const root = process.env.CHIDOKU_FULL_ROOT ? resolve(process.env.CHIDOKU_FULL_ROOT) : resolve('.qw-pages/chidoku-full')

function freePort() {
  return new Promise((resolvePort, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port
      probe.close(() => resolvePort(port))
    })
  })
}

async function start(t) {
  const tmp = await mkdtemp(join(tmpdir(), 'chidoku-full-'))
  const port = await freePort()
  const origin = 'http://127.0.0.1:' + port
  const token = 'full-release-test-' + randomBytes(8).toString('hex')
  const secrets = join(tmp, 'server-secrets.json')
  const data = join(tmp, 'state.json')
  await writeFile(
    secrets,
    JSON.stringify({
      publicOrigin: origin,
      schemaName: 'tenant_full_release_test',
      encKey: randomBytes(32).toString('base64'),
      setupTokenSha256: createHash('sha256').update(token).digest('hex'),
    }),
  )
  const child = spawn(process.execPath, ['start.mjs'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      CHIDOKU_ORIGIN: origin,
      CHIDOKU_DEV: '1',
      CHIDOKU_SECRETS_FILE: secrets,
      CHIDOKU_LOCAL_DATA: data,
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk.toString() })
  child.stderr.on('data', (chunk) => { output += chunk.toString() })
  t.after(async () => {
    child.kill()
    await rm(tmp, { recursive: true, force: true, maxRetries: 5 })
  })
  const line = await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => { throw Error('full release failed to start\n' + output) }),
  ])
  return { origin: 'http://127.0.0.1:' + port, token }
}

test('全量发布运行时保留鉴权并能读取完整前端包', async (t) => {
  const { origin, token } = await start(t)
  const manifest = JSON.parse(await readFile('.qw-pages/full-release-manifest.json', 'utf8'))
  const { archive, lines } = manifest.resources
  const path = (hash) => origin + '/api/reading-pack/' + hash
  const health = await (await fetch(origin + '/api/health')).json()
  assert.equal(health.ok, true)
  assert.equal(health.version, '1.3')
  assert.match(health.buildId, /^[a-f0-9]{20}$/)
  assert.equal(health.buildId, manifest.buildId)

  const locked = await fetch(origin + '/', { redirect: 'manual' })
  assert.equal(locked.status, 302)
  assert.equal(locked.headers.get('location'), '/setup')
  assert.equal((await fetch(origin + '/api/articles')).status, 401)
  for (const hash of [archive, manifest.resources.teaching, lines['N2-2026-07']]) {
    assert.equal((await fetch(path(hash))).status, 401)
    assert.equal((await fetch(path(hash), { method: 'HEAD' })).status, 401)
  }

  const setup = await fetch(origin + '/api/auth/setup', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: token, password: 'full-release-test-password' }),
  })
  assert.equal(setup.status, 200)
  const cookies = setup.headers.getSetCookie?.() ?? [setup.headers.get('set-cookie') ?? '']
  const cookie = cookies.find((value) => value.startsWith('chidoku_session='))?.split(';')[0]
  assert.ok(cookie)

  const page = await fetch(origin + '/', { headers: { Cookie: cookie } })
  assert.equal(page.status, 200)
  const html = await page.text()
  const script = html.match(/src="(\/assets\/reading-[\w-]+\.js)"/)?.[1]
  assert.ok(script)
  const code = await (await fetch(origin + script, { headers: { Cookie: cookie } })).text()
  assert.ok(code.includes(archive))
  assert.ok(code.includes(lines['N2-2026-07']))
  const headers = { Cookie: cookie, 'Accept-Encoding': 'gzip' }
  const data = await fetch(path(archive), { headers })
  assert.equal(data.status, 200)
  assert.equal(data.headers.get('content-encoding'), 'gzip')
  assert.match(data.headers.get('cache-control'), /private, no-store/)
  assert.equal(data.headers.get('vary'), 'Accept-Encoding')
  const bytes = Buffer.from(await data.arrayBuffer())
  assert.equal(createHash('sha256').update(bytes).digest('hex'), archive)
  const { units } = JSON.parse(bytes)
  assert.equal(units.length, 968)
  assert.equal(units.reduce((n, unit) => n + unit.questions.length, 0), 1931)
  const hash = lines['N2-2026-07']
  const plain = await fetch(path(hash), { headers: { Cookie: cookie, 'Accept-Encoding': 'gzip;q=0, identity' } })
  assert.equal(plain.headers.get('content-encoding'), null)
  const entry = await plain.json()
  const id = 'jlpt-n2-2026-07-reading-12'
  assert.equal(entry[id].articleVersion, units.find((a) => a.id === id).version)
  assert.equal(entry[id + '-questions'].articleVersion, entry[id].articleVersion + '-q1')
  assert.ok(Object.keys(entry).every((id) => id.startsWith('jlpt-n2-2026-07-')))
  const head = await fetch(path(hash), { method: 'HEAD', headers })
  assert.equal(head.status, 200)
  assert.equal(head.headers.get('content-encoding'), 'gzip')
  assert.equal(await head.text(), '')
  assert.equal((await fetch(path(hash), { method: 'POST', headers })).status, 405)
  assert.equal((await fetch(path('0'.repeat(64)), { headers })).status, 404)
  assert.equal((await fetch(origin + '/server/reading-pack/' + hash + '.json.gz', { headers })).status, 404)
  assert.equal((await fetch(origin + '/api/settings/model', { headers: { Cookie: cookie } })).status, 200)
  assert.equal((await fetch(origin + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: origin } })).status, 200)
  assert.equal((await fetch(path(hash), { headers })).status, 401)
})
