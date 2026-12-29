// npm install --prefix .private --no-save playwright-core
import { chromium } from '../.private/node_modules/playwright-core/index.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const width of [1366, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 844 } })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(8000)
    await p.goto('http://127.0.0.1:' + (process.argv[2] || 4195) + '/reading.html#practice', {
      timeout: 30000,
    })
    const first = (s) => p.locator(s).first()
    const click = (s) => first(s).click()
    await click('.booklet button')
    for (const field of ['p0', 'q0-0', 'q0-1']) {
      const el = first('[data-exam="' + field + '"]')
      if (field === 'q0-1') {
        await el.evaluate((e) => e.scrollIntoView({ block: 'center' }))
        const { x, y, width: w, height: h } = await el.evaluate((e) => e.getClientRects()[0].toJSON())
        await p.mouse.move(x + 1, y + h / 2)
        await p.mouse.down()
        await p.mouse.move(x + Math.min(60, w - 1), y + h / 2, { steps: 10 })
        await p.mouse.up()
      } else
        await el.evaluate((e) => {
          const range = new Range()
          range.setStart(e.firstChild, 0)
          range.setEnd(e.firstChild, Math.min(4, e.textContent.length))
          const s = getSelection()
          s.removeAllRanges()
          s.addRange(range)
        })
      await click('.examMarks .selected')
      await el.locator('mark').waitFor()
    }
    assert.equal(await p.locator('.choice[data-chosen]').count(), 0)
    await click('.question .choice button')
    await p.reload()
    assert.equal(await p.locator('.markShelf').count(), 0)
    await p.selectOption('[aria-label="筛选答卷"]', '未交卷')
    await click('.practice .history')
    assert.equal(await p.locator('.choice[data-chosen]').count(), 1)
    assert.equal(await p.locator('[data-exam] mark').count(), 3)
    assert.equal(await p.locator('.examMark button:has-text("精读原句")').count(), 0)
    for (const q of await p.locator('.question').all()) await q.locator('.choice button').first().click()
    await click('button:has-text("交卷并复盘")')
    for (let i = 0; i < 3; i++) {
      const row = p.locator('.examMark').nth(i)
      const quote = await row.locator('span').innerText()
      await row.locator('button').last().click()
      await p.waitForSelector('#detail')
      assert((await first('.readingLayers button').innerText()).includes(quote))
      await click('.backAttempt')
      await p.waitForSelector('.examMark')
    }
    await click('button:has-text("练习目录")')
    await click('.markShelf summary')
    assert.equal(await p.locator('.markShelf .examMark').count(), 3)
    await p.fill('.markShelf input', '正文')
    assert.equal(await p.locator('.markShelf .examMark').count(), 1)
    await click('.markShelf .examMark button:has-text("精读原句")')
    await p.waitForSelector('#detail')
    await click('.backAttempt')
    await click('button:has-text("练习目录")')
    await click('.examBackup summary')
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      click('.examBackup button:has-text("导出答卷")'),
    ])
    const fresh = await browser.newPage({ viewport: { width, height: 844 } })
    await fresh.goto(p.url())
    await fresh.locator('.examBackup summary').click()
    await fresh.locator('.examBackup input').setInputFiles(await download.path())
    await fresh.locator('.examBackup button:has-text("确认合并")').click()
    await fresh.locator('.practice .history').first().click()
    await fresh.locator('.examMark').first().waitFor()
    assert.equal(await fresh.locator('.examMark').count(), 3)
    await fresh.evaluate(() => {
      const key = 'chidoku.practice.v1'
      const [row] = JSON.parse(localStorage.getItem(key))
      localStorage.setItem(
        key,
        JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ ...row, id: 'paper-' + i }))),
      )
    })
    await fresh.reload()
    const start = fresh.locator('.booklet button').first()
    await start.waitFor()
    assert(await start.isDisabled())
    assert.notEqual(
      await fresh.locator('.practice > [role=status]').evaluate((el) => getComputedStyle(el).position),
      'fixed',
    )
    const remove = fresh.locator('.attemptRow .textBtn').first()
    fresh.once('dialog', (d) => d.dismiss())
    await remove.click()
    assert.equal(await fresh.locator('.attemptRow').count(), 40)
    fresh.once('dialog', (d) => d.accept())
    await remove.click()
    await fresh.waitForSelector('.booklet button:enabled')
    assert.equal(await fresh.locator('.attemptRow').count(), 39)
    assert(await fresh.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await fresh.close()
    await p.goto('http://127.0.0.1:' + (process.argv[2] || 4195) + '/reading.html#rain')
    await first('#para-rain-2 .paragraph').evaluate((el) => {
      const range = new Range()
      const node = el.firstChild.firstChild
      range.setStart(node, 2)
      range.setEnd(node, 3)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })
    await click('.readerBar + .selected')
    await click('.readingLayers button:has-text("不思議なことに")')
    await click('.readingLayers button:has-text("原句")')
    await click('.readingLayers button:has-text("原选区")')
    assert.deepEqual(errors, [])
    console.log(width, 'exam marks, reload, review, source return and layered selection passed')
    await p.close()
  }
} finally {
  await browser.close()
}
