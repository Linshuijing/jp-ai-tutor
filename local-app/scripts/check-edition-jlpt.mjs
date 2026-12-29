import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:' + (process.argv[2] || '4195')
const out = '.private/theme-shots/'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } })
    page.setDefaultTimeout(20000)
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/api/edition-practice', (r) =>
      r.request().method() === 'GET' ? r.fulfill({ json: { configured: false } }) : r.abort(),
    )
    const first = (s) => page.locator(s).first()
    const click = (s) => first(s).click()
    const shot = async (label) => {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: out + 'JLPT-' + label + '-' + width + '.png' })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label)
    }
    await page.goto(base + '/')
    await click('.directoryTitle button')
    const modal = page.locator('dialog.examDirectory')
    await modal.getByLabel('等级').selectOption('N1')
    await modal.getByLabel('年份').selectOption('2020')
    await modal.getByLabel('场次').selectOption('N1-2020-12')
    await modal.getByLabel('篇型').selectOption('信息检索')
    assert.equal(await modal.locator('.directoryRow').count(), 1)
    await shot('directory')
    await click('.directoryRow button')
    await first('.jlptGrid').waitFor()
    assert.ok(page.url().endsWith('#jlpt-n1-2020-12-reading-11'))
    assert.equal(await page.locator('.paired').count(), width > 1000 ? 1 : 0)
    for (const theme of ['desk', 'journal', 'fuji', 'study']) {
      await click('.spaceOpen')
      await click('.look.' + theme)
      await first('html[data-theme=' + theme + ']').waitFor()
      await shot(theme)
    }
    await first('.jlptGrid').scrollIntoViewIfNeeded()
    await shot('table')
    await click('button:has-text("本篇作答")')
    for (const s of [
      '.jlptGrid [data-exam] .jlptCell:nth-child(2)',
      '[data-exam="q0-0"]',
      '[data-exam="q0-1"]',
    ]) {
      const node = page.locator(s).filter({ hasText: /\S/ }).first()
      await node.scrollIntoViewIfNeeded()
      await node.evaluate((el) => {
        const sel = window.getSelection()
        const r = document.createRange()
        r.selectNodeContents(el)
        if (el.lastChild.nodeType === 3 && el.lastChild.textContent === '\t') r.setEndBefore(el.lastChild)
        sel.removeAllRanges()
        sel.addRange(r)
      })
      await click('.examMarks .selected')
      await node.locator('mark').first().waitFor()
    }
    assert.equal(await page.locator('.choice[data-chosen]').count(), 0)
    await click('.choice button')
    await page.reload()
    await click('.practice .history')
    await first('.choice[data-chosen]').waitFor()
    assert.equal(await page.locator('[data-exam] mark').count(), 3)
    for (const q of await page.locator('.question').all()) await q.locator('.choice button').first().click()
    await click('button:has-text("交卷并复盘")')
    await shot('marked')
    for (let i = 0; i < 3; i++) {
      const row = page.locator('.examMark').nth(i)
      const text = await row.locator('span').textContent()
      await row.locator('button').last().click()
      await first('#detail').waitFor()
      assert.equal((await page.locator('.passage[data-active] .picked').allTextContents()).join(''), text)
      if (i === 2) {
        await click('#detail .capture .primary')
        await click('#detail .capture button:has-text("已收藏")')
        await click('button.source')
        await first('#detail').waitFor()
        assert.equal((await page.locator('.passage[data-active] .picked').allTextContents()).join(''), text)
      }
      await click('.backAttempt')
    }
    await page.close()
    console.log(width, 'four themes, directory, table, test, marks, reload, notebook return passed')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
