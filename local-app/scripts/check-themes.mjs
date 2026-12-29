// Optional local smoke test: npm install --prefix .private --no-save playwright-core
// Run against the v1.1 Vite development entry. Each viewport uses an empty browser context.
import { chromium } from '../.private/node_modules/playwright-core/index.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const errors = []
const dir = '.private/theme-shots/'
fs.mkdirSync(dir, { recursive: true })
try {
  for (const width of [1366, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 844 } })
    p.setDefaultTimeout(10000)
    p.setDefaultNavigationTimeout(30000)
    p.on('pageerror', (err) => errors.push(err.message))
    // Configured state only. Never call the model during browser checks.
    await p.route('**/api/edition-practice', (route) =>
      route.request().method() === 'GET' ? route.fulfill({ json: { configured: true } }) : route.abort(),
    )
    const q = (s) => p.locator(s).first()
    const click = async (s) => q(s).click()
    const theme = async (t) => {
      await click('.spaceOpen')
      await click('.look.' + t)
      await p.waitForSelector('html[data-theme=' + t + ']')
    }
    const shot = async (name) => {
      await p.evaluate(() => document.fonts.ready)
      await p.waitForTimeout(100)
      const more = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      const narrow = await p.evaluate(() =>
        [...document.querySelectorAll('#detail,.paperBody,.paperQuestions')]
          .filter((x) => x.clientWidth < 200 || x.scrollWidth > x.clientWidth + 3)
          .map((x) => x.className + ':' + x.clientWidth + ' ' + x.scrollWidth),
      )
      if (narrow.length) errors.push(name + width + ' narrow ' + narrow)
      if (more) errors.push(name + width + ' overflow ' + more)
      await p.screenshot({ path: dir + name + width + '.png' })
    }
    await p.goto('http://127.0.0.1:' + (process.argv[2] ?? 4195) + '/reading.html')
    await p.waitForSelector('.cover')
    const names = ['study', 'desk', 'journal', 'fuji']
    for (const t of names) {
      await theme(t)
      await shot(t + 'Home')
    }
    await theme('study')
    await click('.intro button')
    await click('.paragraph .hint')
    await p.waitForSelector('#detail')

    const draft = q('#detail textarea')
    await draft.evaluate((el) => {
      for (const d of document.querySelectorAll('#detail details')) if (d.contains(el)) d.open = true
    })
    await draft.fill('我的追问')
    const word = await q('.picked').innerText()
    for (const t of names) {
      await theme(t)
      console.log('checking', t)
      assert.equal(await draft.inputValue(), '我的追问')
      assert.equal(await q('.picked').innerText(), word)
      if (width === 390 && t !== 'journal')
        assert(
          await p.evaluate(
            () =>
              document.querySelector('.picked').getBoundingClientRect().bottom <
              document.querySelector('#detail').getBoundingClientRect().top,
          ),
        )
      await shot(t + 'Read')
      assert.equal(await q('#detail').count(), 1)
    }
    await click('#detail button:has-text("收藏到")')
    await p.waitForSelector('#detail button:has-text("查看笔记")')
    for (const t of names) {
      await theme(t)
      assert(await q('#detail button:has-text("查看笔记")').count())
    }
    await p.reload()
    await p.waitForSelector('html[data-theme=fuji]')
    for (const t of names) {
      await theme(t)
      for (const tab of ['知识库', '笔记', '复习', '练习']) {
        await click('header nav button:has-text("' + tab + '")')
        if (tab === '练习') {
          const tip = q('.practice small[role=status]')
          await tip.waitFor()
          assert.notEqual(
            await tip.evaluate((el) => getComputedStyle(el).position),
            'fixed',
            '模型提示遮挡页面',
          )
        }
        await shot(t + tab)
      }
    }
    await click('header nav button:has-text("精读")')
    const id = await p.evaluate(async () => {
      const { library, book } = await import('/src/edition/lookup.mjs')
      return library.find((a) => book(a.snapshot.articleId + '-questions'))?.snapshot.articleId
    })
    assert(id, 'N2 question material is missing')
    if (id) {
      await q('.readerBar select').selectOption(id)
      const mark = p.locator('.paperBody .placeBtn').last()
      await mark.click()
      const snippet = await p.locator('.paperBody .paragraph').last().textContent()
      await click('header nav button:has-text("首页")')
      assert.equal(await q('.intro p').textContent(), snippet)
      await p.reload()
      await click('.intro button')
      await p.waitForSelector('.placeBtn[aria-pressed=true]')
      assert.equal(await mark.getAttribute('aria-pressed'), 'true')
      await mark.click()
      if (width < 1000) await click('.readerBar button:has-text("题目")')
      await click('.qNumber')
      for (const t of names) {
        await theme(t)
        await shot(t + 'Exam')
        assert(await q('#detail').count())
        assert((await q('#detail').boundingBox()).width > 200)
      }
    }
    await p.close()
  }
} finally {
  console.log(errors)
  await browser.close()
}
assert.deepEqual(errors, [])
