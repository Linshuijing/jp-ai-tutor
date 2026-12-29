import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
const root = 'http://127.0.0.1:4195/reading.html#'
const dir = '.private/theme-shots/'
mkdirSync(dir, { recursive: true })
const errors = []
const browser = await chromium.launch({ channel: 'chrome' })
async function selectText(page, id, p, phrase, part) {
  const line = page.locator('.paragraph[data-book="' + id + '"][data-p="' + p + '"]')
  await line.scrollIntoViewIfNeeded()
  await line.evaluate(
    (el, { phrase, part }) => {
      const at = el.textContent.indexOf(phrase)
      if (at < 0 || !phrase.includes(part)) throw Error('exercise changed')
      const start = at + phrase.indexOf(part),
        end = start + part.length
      const range = new Range()
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let i = 0
      while (walk.nextNode()) {
        const n = walk.currentNode,
          next = i + n.length
        if (start >= i && start < next) range.setStart(n, start - i)
        if (end > i && end <= next) range.setEnd(n, end - i)
        i = next
      }
      const sel = window.getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    },
    { phrase, part },
  )
  await page.locator('#detail').waitFor()
}
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 870 } })
    page.setDefaultTimeout(18000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' && /same key|unique.*key/.test(m.text())) errors.push(m.text().slice(0, 90))
    })
    await page.route('**/api/edition-practice', (r) =>
      r.request().method() === 'GET' ? r.fulfill({ json: { configured: false } }) : r.abort(),
    )
    async function check(name) {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: dir + 'terms-' + name + '-' + width + '.png' })
      assert(await page.evaluate(() => innerWidth >= document.documentElement.scrollWidth), name)
    }
    const read = 'jlpt-n1-2012-07-reading-07'
    await page.goto(root + read)
    await selectText(page, read, 1, '使われている', 'われ')
    const lead = page.locator('#detail .termEntry').filter({ hasText: '使われている' }).first()
    await lead.locator('summary').first().waitFor()
    await lead.locator('.wordline').filter({ hasText: '本地词典' }).first().waitFor()
    assert.equal(
      await page
        .locator('.passage[data-active] .picked')
        .allTextContents()
        .then((s) => s.join('')),
      'われ',
    )
    await check('selection')
    await lead.locator('.wordline').first().click()
    await page.locator('.attachedQuote').waitFor()
    const picker = page.locator('.attachedQuote + .sensePicker')
    if (!(await picker.evaluate((el) => el.open))) await picker.locator('summary').first().click()
    await picker.locator('.capture .primary').first().click()
    await picker.getByText('已收藏 · 查看笔记', { exact: true }).first().click()
    await page.reload()
    const fromNote = page.locator('button.source').filter({ hasText: '使われている' }).first()
    await fromNote.waitFor()
    await fromNote.click()
    assert.equal(
      (await page.locator('.passage[data-active] .picked').allTextContents()).join(''),
      '使われている',
    )
    await page
      .locator('.termEntry')
      .filter({ hasText: '使われている' })
      .first()
      .locator('.wordline')
      .first()
      .click()
    await page.locator('.attachedQuote').waitFor()
    await page.locator('.openExamples').click()
    const scope = page.locator('.paperExamples')
    await scope.locator('.exampleLine').first().waitFor()
    await scope.locator('select').nth(0).selectOption('N1')
    await scope.locator('select').nth(1).selectOption('2012')
    await scope.locator('select').nth(2).selectOption('正文')
    await scope.locator('select').nth(3).selectOption('使われている')
    await scope.scrollIntoViewIfNeeded()
    await check('examples')
    const line = scope.locator('.exampleLine').filter({ hasText: '使われている' }).first()
    await line.click()
    await page.locator('.returnExamples').waitFor()
    assert.equal(
      await page
        .locator('.passage[data-active] .picked')
        .allTextContents()
        .then((s) => s.join('')),
      '使われている',
    )
    await page.locator('.returnExamples').click()
    await scope.locator('select').first().waitFor()
    assert.deepEqual(await scope.locator('select').evaluateAll((els) => els.map((x) => x.value)), [
      'N1',
      '2012',
      '正文',
      '使われている',
    ])
    await page.locator('.attachedQuote').waitFor()
    console.log(width, 'word, examples, back')
    await page.goto(root + 'jlpt-n2-2019-07-reading-10')
    await selectText(page, 'jlpt-n2-2019-07-reading-10', 9, '考えられなかった', 'えられなか')
    await page.locator('summary').filter({ hasText: '考えられなかった' }).first().waitFor()
    const question = 'jlpt-n2-2011-07-reading-04-questions'
    await page.goto(root + question)
    await selectText(page, question, 2, '読めば読むほど', 'ば')
    await page.locator('.termEntry summary').filter({ hasText: '読めば読むほど' }).first().waitFor()
    await check('paired')
    await page.close()
    console.log(width, 'question and paired markers')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
