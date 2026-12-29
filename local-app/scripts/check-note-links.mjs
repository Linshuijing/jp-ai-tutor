// Uses the same optional local browser setup as check-themes.mjs.
import { chromium } from '../.private/node_modules/playwright-core/index.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const width of [1366, 390]) {
    const p = await browser.newPage({ viewport: { width, height: 844 } })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(8000)
    await p.goto('http://127.0.0.1:' + (process.argv[2] || 4195) + '/reading.html#notes', { timeout: 30000 })
    const q = (s) => p.locator(s).first()
    const click = async (s) => q(s).click()
    await click('button:has-text("新建笔记")')
    await q('.noteEditor form textarea').fill('図書室')
    await q('.noteEditor textarea[placeholder*="链接到词头"]').fill('另见 [[ある]]。')
    await q('.noteRouting button:has-text("补入词性")').waitFor()
    await click('.noteEditor button:has-text("保存笔记")')
    await q('.notePage small:has-text("名词")').waitFor()
    await click('.notePage button:has-text("编辑与分类")')
    await click('.noteRouting summary')
    await click('.noteRouting details button')
    await click('.noteEditor button:has-text("保存笔记")')
    await p.reload()
    await click('.memoLink')
    await click('.noteRouting button:has-text("図書室")')
    await click('.notePage button:has-text("查看关联词条")')
    await click('.noteRouting button:has-text("図書室")')
    assert.equal(await q('.notePage h2').innerText(), '図書室')
    assert.deepEqual(errors, [])
    console.log(width, 'classify, link, reload and return passed')
    await p.close()
  }
} finally {
  await browser.close()
}
