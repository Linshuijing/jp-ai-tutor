import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { editionAI } from './edition-ai.mjs'

const env = process.env
const port = Number(env.PORT || 8081)
const origin = env.CHIDOKU_ORIGIN || 'https://5epepddl.qwenwork.host'
const site = new URL(origin)
if (
  site.origin !== origin ||
  (site.protocol !== 'https:' && !(site.protocol === 'http:' && site.hostname === '127.0.0.1'))
)
  throw Error('请设置 CHIDOKU_ORIGIN 为无尾斜杠的 HTTPS 网站地址')
const api = editionAI(env, origin)
const files = new Map()
const web = new URL('./web/', import.meta.url)
files.set('/', ['text/html', readFileSync(new URL('index.html', web))])
files.set('/index.html', files.get('/'))
files.set('/reading.html', files.get('/'))
for (const name of readdirSync(new URL('assets/', web))) {
  const font = /^(Serif|Sans)-[\w-]+\.woff2$/.test(name)
  const seasonal = /^(dawn|spring|summer|fall|study|journal)-[\w-]+\.webp$/.test(name)
  if (!font && !seasonal && !/^[\w.-]+\.(js|css)$/.test(name)) throw Error('非预期静态资源')
  files.set('/assets/' + name, [
    font ? "font/woff2" : seasonal ? "image/webp" : name.endsWith('.js') ? 'text/javascript' : 'text/css',
    readFileSync(new URL('assets/' + name, web)),
  ])
}
const secret = env.CHIDOKU_PASSWORD || ''
const expected = Buffer.from('Basic ' + Buffer.from('chidoku:' + secret).toString('base64'))
let failures = []
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
  )
  const send = (code, text, mime = 'text/plain') => {
    res.writeHead(code, { 'Content-Type': mime + ';charset=utf-8' })
    res.end(req.method === 'HEAD' ? undefined : text)
  }
  const path = req.url.split('?')[0]
  if (path === '/healthz' || path === '/api/health')
    return send(200, '{"ok":true,"version":"1.1"}', 'application/json')
  if (secret.trim().length < 16) return send(503, '个人版未开放，请配置至少 16 位的访问口令。')
  const provided = Buffer.from(req.headers.authorization || '')
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    failures = failures.filter((t) => Date.now() - t < 60000)
    if (failures.length >= 12) return send(429, '请稍后再试。')
    if (provided.length) failures.push(Date.now())
    res.setHeader('WWW-Authenticate', 'Basic realm="Chidoku", charset="UTF-8"')
    return send(401, '请使用个人版账号登录。')
  }
  if (path === '/api/edition-practice' && req.url === path) {
    // Reverse proxies may rewrite Host. POST Origin must still match the configured public site.
    req.headers.host = site.host
    return api(req, res, () => send(404, 'Not found'))
  }
  if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'Method not allowed')
  const file = files.get(path)
  if (!file) return send(404, 'Not found')
  send(200, file[1], file[0])
})
server.listen(port, site.hostname === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0', () =>
  console.log('Chidoku v1.1 ready', server.address().port)
)
