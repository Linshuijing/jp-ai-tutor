import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { selectText } from './select-reading.mjs'

const url = 'http://127.0.0.1:4195/reading.html#'
const root = '.private/theme-shots/'
mkdirSync(root, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
try {
  for (const [width, theme] of [
    [1366, 'study'],
    [390, 'fuji'],
    [1024, 'desk'],
    [320, 'journal'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 880 } })
    page.setDefaultTimeout(13000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (/same key|unique.*key/.test(m.text())) errors.push(m.text().slice(0, 120))
    })
    await page.route('**/*', (r) => {
      const req = r.request()
      if (new URL(req.url()).hostname !== '127.0.0.1' || req.method() === 'POST') {
        errors.push('unexpected external request or POST')
        return r.abort()
      }
      if (req.url().includes('/api/edition-practice')) return r.fulfill({ json: { configured: false } })
      return r.continue()
    })
    const l = (s) => page.locator(s).first()
    const snap = async (name, el) => {
      await page.evaluate(() => document.fonts.ready)
      await el.scrollIntoViewIfNeeded()
      await page.screenshot({ path: root + 'insights-' + name + '-' + width + '.png' })
      assert.ok(await page.evaluate(() => innerWidth >= document.documentElement.scrollWidth), name)
      assert.ok(await el.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), name + ' exceeds container')
    }
    const id = 'jlpt-n1-2012-07-reading-02'
    await page.goto(url + id)
    await l('.spaceOpen').click()
    await l('.look.' + theme).click()
    await selectText(page, id, 1, 'アフリカへ行った', '行った')
    const first = l('.termList .termEntry')
    await first.locator('.contextCue').getByText('前往').waitFor()
    assert.ok((await first.locator('.wordline').first().innerText()).includes('行く'))
    assert.ok((await first.innerText()).includes('行う'))
    await snap('cue', first.locator('.contextCue'))
    await l('.readingLayers button:has-text("原句")').click()
    const syntax = l('.syntax')
    await syntax.locator('.syntaxLine').waitFor()
    await snap('sentence', syntax.locator('.syntaxTop'))
    await syntax.locator('.syntaxLine button').filter({ hasText: 'アフリカへ' }).click()
    await syntax
      .locator('.syntaxExplain')
      .getByText(/どこ|动作朝哪里/)
      .waitFor()
    await syntax.getByText('精读这部分', { exact: true }).click()
    await l('.backSyntax').click()
    await syntax
      .locator('.syntaxExplain')
      .getByText(/动作朝哪里/)
      .waitFor()
    await syntax.locator('.syntaxLinks button').first().click()
    await syntax.locator('.syntaxLine .syntaxTarget').first().waitFor()
    await l('.passage[data-active] .syntaxBound').waitFor()
    const direction = await syntax.locator('.syntaxExplain b').allTextContents()
    assert.equal(direction.length, 2)
    await syntax.locator('.syntaxLine .syntaxTarget').first().click()
    assert.deepEqual(await syntax.locator('.syntaxExplain b').allTextContents(), direction)
    assert.equal(await syntax.locator('.syntaxLine .syntaxTarget span').first().textContent(), direction[0])
    await l('.passage[data-active] .syntaxBound').waitFor()
    await snap('link', syntax.locator('.syntaxExplain'))
    console.log(width, theme, 'sense, sentence, relation, drill down and back')
    const q = 'jlpt-n1-2024-12-reading-12-questions'
    await page.goto(url + q)
    await selectText(page, q, 0, '活動を行った', '行った')
    await first.locator('.contextCue').getByText('进行、实施').waitFor()
    assert.ok((await first.locator('.wordline').first().innerText()).includes('行う'))
    await l('.readingLayers button:has-text("整行")').click()
    await syntax.locator('.syntaxLine').waitFor()
    await snap('question', syntax.locator('.syntaxTop'))
    const picked = page.locator('.passage[data-active] .picked')
    await picked.locator('.syntaxSource').first().waitFor()
    const segments = await picked.allTextContents()
    const original = await picked.first().elementHandle()
    const before = await syntax.locator('.syntaxLine').textContent()
    const next = syntax.getByLabel('下一句'),
      back = syntax.getByLabel('上一句')
    assert.ok(await back.isDisabled())
    await next.click()
    assert.notEqual(await syntax.locator('.syntaxLine').textContent(), before)
    assert.ok(await next.isDisabled())
    assert.deepEqual(await picked.allTextContents(), segments)
    assert.ok(await original.evaluate((el) => el.isConnected))
    await original.dispose()
    await back.click()
    assert.equal(await syntax.locator('.syntaxLine').textContent(), before)
    const key = 'jlpt-n1-2015-07-reading-05'
    await page.goto(url + key)
    await selectText(page, key, 1, '時間をかける', 'かける')
    await first.locator('.likely').first().waitFor()
    const choice = first.locator('.sensePicker .comparison').first()
    assert.ok((await choice.innerText()).includes('花费'))
    await first.locator('.wordline').first().click()
    await l('.lexicon .contextCue').waitFor()
    assert.ok((await l('.lexicon .sensePicker .comparison').innerText()).includes('花费'))
    console.log(width, theme, 'question and sense selection')
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
