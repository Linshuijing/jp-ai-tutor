import { chromium } from '../.private/node_modules/playwright-core/index.mjs'
import assert from 'node:assert/strict'
const port = process.argv[2] || 4196
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } })
    page.on('console', (m) => {
      if (m.text().includes('same key')) errors.push(m.text())
    })
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(12000)
    const q = (s) => page.locator(s).first()
    await page.goto('http://127.0.0.1:' + port + '/reading.html#library')
    const input = q('[aria-label=搜索知识库]')
    for (const theme of ['study', 'desk', 'journal', 'fuji']) {
      await q('.spaceOpen').click()
      await q('.look.' + theme).click()
      await input.fill('書き直す')
      await q('.singleHead').waitFor()
      if (width < 800) await q('.singleHead').evaluate((el) => el.scrollIntoView())
      await page.waitForTimeout(400)
      await page.screenshot({ path: '.private/theme-shots/' + theme + 'Link' + width + '.png' })
      assert.equal(await page.locator('#detail').count(), 1)
      assert.equal(await page.locator('.localWeb').count(), 1)
      assert(await page.locator('#detail .sourceBadge').count() >= 1)
      assert(await page.locator('.localWeb em').count() >= 1)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await q('.localWeb button:has-text("書く")').click()
      await q('.localWeb strong:text-is("書く")').waitFor()
      await q('.wordTrail button:has-text("書き直す")').click()
      await q('.localWeb strong:text-is("書き直す")').waitFor()
      await input.fill('お得')
      await q('.localWeb button:has-text("連体形"), .localWeb button:has-text("连体形")').waitFor()
      console.log(width, theme, 'passed')
    }
    await page.goto('http://127.0.0.1:' + port + '/reading.html#rain')
    await page.reload()
    await q('.paragraph .hint').click()
    const quote = await q('.picked').innerText()
    await q('.readingLinks button:has-text("查知识库")').click()
    await q('.wordTrail button:has-text("回到原句")').click()
    await q('.picked').waitFor()
    assert.equal(await q('.picked').innerText(), quote)
    await page.close()
  }
} finally {
  await browser.close()
  console.log(errors)
}
assert.deepEqual(errors, [])
