import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
const dir = '.private/theme-shots/'
mkdirSync(dir, { recursive: true })
try {
  for (const [width, theme] of [
    [1366, 'study'],
    [390, 'fuji'],
    [1024, 'desk'],
    [320, 'journal'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } })
    page.setDefaultTimeout(14000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (/same key|unique.*key/.test(m.text())) errors.push(m.text().slice(0, 120))
    })
    const q = (s) => page.locator(s).first()
    const map = q('.wordMap')
    async function snap(name, el) {
      await el.scrollIntoViewIfNeeded()
      await page.evaluate(() => document.fonts.ready)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert(await el.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
      await page.screenshot({ path: dir + 'insights-' + name + '-' + width + '.png' })
    }
    await page.goto('http://127.0.0.1:4195/reading.html#library')
    await q('.spaceOpen').click()
    await q('.look.' + theme).click()
    const input = q('[aria-label=搜索知识库]')
    await input.fill('高い')
    await q('.localWeb strong:text-is("高い")').waitFor()
    await map.getByLabel('关系类型').selectOption('辨析')
    await map.getByLabel('对照词条').selectOption({ label: '反义 · 安い' })
    await map.locator('.pairExample').nth(1).waitFor()
    assert.match(await q('.linkCaption').innerText(), /商品价格/)
    await q('[aria-label="对照等级"]').selectOption('N2')
    await q('.pairTools button').click()
    await snap('contrast', q('.pairRead'))
    const origin = await q('.pairRead .pairExample').innerText()
    assert.match(origin, /N2-/)
    assert.match(origin, /価格|値段|料金|円|費用|金額|代金|家賃/)
    const highlight = await q('.pairRead .pairExample mark').innerText()
    await q('.pairRead .pairExample').click()
    await q('.returnExamples').waitFor()
    assert.equal((await page.locator('.passage[data-active] .picked').allTextContents()).join(''), highlight)
    await q('.returnExamples').click()
    await q('.pairRead .pairExample').waitFor()
    assert.equal(await q('.pairRead .pairExample').innerText(), origin)
    assert.equal(await q('[aria-label="对照等级"]').inputValue(), 'N2')
    await map.locator('.findTogether').click()
    await map.locator('.pairExample').nth(1).waitFor()
    const samples = await map.locator('.pairExample > span').allInnerTexts()
    assert.equal(samples.length, 2)
    assert.equal(samples[0], samples[1])
    const both = await map.locator('.pairExample mark').allTextContents()
    assert.notEqual(both[0], both[1])
    await snap('cooccurrence', q('.pairRead'))
    await q('.pairRead .pairExample').click()
    await q('.returnExamples').click()
    await map.locator('.pairExample').nth(1).waitFor()
    assert.deepEqual(await map.locator('.pairExample mark').allTextContents(), both)
    await input.fill('書き直す')
    await q('.localWeb strong:text-is("書き直す")').waitFor()
    await q('[aria-label="下组关联"]').click()
    await map.locator('.mapPagination small').getByText(/2 \//).waitFor()
    await q('[aria-label="上组关联"]').click()
    await q('.localWeb button:has-text("書く")').click()
    await q('.localWeb strong:text-is("書く")').waitFor()
    await q('.wordTrail button:has-text("書き直す")').click()
    await q('.localWeb strong:text-is("書き直す")').waitFor()
    await input.fill('かける')
    await q('#detail h2:text-is("かける")').waitFor()
    await q('.openExamples').click()
    const clue = q('[aria-label="真题用例 · 义项线索"]')
    await clue.selectOption('kakeru.spend')
    await q('.exampleLine').waitFor()
    assert.match(await q('.exampleLine').innerText(), /用法线索 · 花费/)
    await q('.exampleLine').click()
    await q('.returnExamples').click()
    await clue.waitFor()
    assert.equal(await clue.inputValue(), 'kakeru.spend')
    console.log(width, theme, 'contrast, co-occurrence, paging, traversal, sense filter, return')
    await page.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
