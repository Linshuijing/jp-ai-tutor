// Run after npm run build. Uses a temporary account and local storage only.
import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import net from 'node:net'
import { checkFullReader } from './check-full-reader.mjs'
import { checkTeaching } from './check-teaching.mjs'
const full = process.argv.includes('--full')
import assert from 'node:assert/strict'
const probe = net.createServer().listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = String(probe.address().port)
const origin = 'http://127.0.0.1:' + port
probe.close()
await once(probe, 'close')
const temp = mkdtempSync(join(tmpdir(), 'chidoku-web-'))
const file = join(temp, 'config.json')
const token = randomBytes(24).toString('hex'),
  password = randomBytes(18).toString('hex')
writeFileSync(
  file,
  JSON.stringify({
    publicOrigin: origin,
    schemaName: 'tenant_test',
    encKey: randomBytes(32).toString('base64'),
    setupTokenSha256: createHash('sha256').update(token).digest('hex'),
  }),
)
const app = spawn(process.execPath, ['start.mjs'], {
  cwd: full ? '.qw-pages/chidoku-full' : '.qw-pages/chidoku',
  env: {
    SystemRoot: process.env.SystemRoot,
    PORT: port,
    HOST: '127.0.0.1',
    CHIDOKU_DEV: '1',
    CHIDOKU_ORIGIN: origin,
    CHIDOKU_SECRETS_FILE: file,
    CHIDOKU_LOCAL_DATA: join(temp, 'data.json'),
  },
  stdio: 'ignore',
})
let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    const { pathname } = new URL(r.url())
    if (/^\/api\/(?:edition-jlpt|local-lexicon|edition-tokens|edition-teaching|knowledge-preview)/.test(pathname)) errors.push(pathname)
  })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  for (let n = 0; n < 40; n++) {
    if (
      await fetch(origin + '/api/health')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await page.waitForTimeout(100)
  }
  await page.goto(origin)
  await page.fill('#setup-code', token)
  await page.fill('#password', password)
  await page.fill('#password-confirm', password)
  await page.click('#submit')
  await page.waitForSelector('.cover')
  for (const width of [1366, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const theme of ['study', 'journal', 'desk', 'fuji']) {
      await page.click('.spaceOpen')
      await page.click('.look.' + theme)
      await page.waitForSelector('html[data-theme=' + theme + ']')
      await page.click('.chidoku-settings-btn')
      await page.waitForSelector('.settings-dialog[open]')
      await page.waitForFunction(() =>
        document.querySelector('.settings-state')?.textContent.includes('未配置'),
      )
      assert.notEqual(
        await page.locator('#model-message').evaluate((el) => getComputedStyle(el).position),
        'fixed',
      )
      const overflow = await page.evaluate(() =>
        [document.documentElement, document.querySelector('.settings-dialog')].map(
          (el) => el.scrollWidth - el.clientWidth,
        ),
      )
      console.log(width, theme, overflow)
      if (overflow.some((n) => n > 1)) errors.push([width, theme, overflow])
      await page.keyboard.press('Escape')
    }
  }
  for (const label of ['精读', '知识库', '笔记', '复习', '练习']) {
    await page.locator('header nav button').filter({ hasText: label }).click()
    await page.waitForSelector('main footer')
    assert(await page.locator('main').innerText())
  }
  await page.locator('.booklet button').first().click()
  await page.locator('.question').first().waitFor()
  for (const q of await page.locator('.question').all()) await q.locator('.choice button').first().click()
  await page.reload()
  await page.locator('.practice .history').first().click()
  await page.getByRole('button', { name: '交卷并复盘' }).click()
  await page.locator('button:has-text("回原段精读")').first().click()
  await page.waitForSelector('#detail')
  await page.click('.backAttempt')
  await page.locator('.question blockquote').first().waitFor()
  await page.locator('header nav button:has-text("笔记")').click()
  await page.locator('button:has-text("新建笔记")').first().click()
  await page.locator('.noteEditor form textarea').first().fill('出張の予定')
  await page.locator('.noteEditor button:has-text("保存笔记")').click()
  await page.reload()
  await page.locator('.notePage:has-text("出張の予定")').first().waitFor()
  assert.match(await page.title(), /知読 · v1\.3/)
  await page.goto(origin + '/reading.html#rain')
  await page.locator('#para-rain-0 .textBtn').first().click()
  await page.locator('.syntaxLine').waitFor()
  const original = await page.locator('#para-rain-0 .paragraph').textContent()
  assert.equal((await page.locator('#para-rain-0 .picked').allTextContents()).join(''), original)
  await page.getByLabel('下一句', { exact: true }).click()
  await page.locator('.syntaxLine').getByText(/入口/).first().waitFor()
  assert.equal((await page.locator('#para-rain-0 .picked').allTextContents()).join(''), original)
  await page.goto(origin + '/reading.html#pack-bakery-questions')
  await page.locator('#para-pack-bakery-questions-0 .qNumber').click()
  await page.locator('.syntaxLine').getByText(/店主/).first().waitFor()
  if (full) {
    await checkFullReader(page, origin)
    await checkTeaching(page, origin, 'full')
  }
  else {
    await page.goto(origin + '/reading.html#library')
    await page.getByLabel('搜索知识库', { exact: true }).fill('図書室')
    await page.getByText('篇内用例', { exact: true }).first().click()
    await page.locator('.exampleLine').first().click()
    await page.locator('.returnExamples').first().click()
    await page.locator('.exampleLine').first().waitFor()
    await page.locator('.findTogether').first().click()
    await page.locator('.pairExample').nth(1).waitFor()
    assert.ok(!(await page.locator('.wordMap').first().innerText()).includes('真题'))
    await page.locator('.pairExample').first().click()
    await page.locator('.returnExamples').first().click()
    await page.locator('.pairExample').nth(1).waitFor()
    console.log('Personal edition · sentence, question, word, example, return and comparison passed')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  if (app.exitCode === null) {
    app.kill()
    await once(app, 'exit')
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
}
