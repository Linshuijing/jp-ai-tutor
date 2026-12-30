import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { selectText } from './select-reading.mjs'

export async function checkTeaching(page, origin, build) {
  const first = (s) => page.locator(s).first()
  const panel = first('#detail .teaching')
  const root = origin + '/reading.html#'
  const title = async (value) => {
    await panel.locator('h2').filter({ hasText: value }).waitFor()
    assert.equal(await panel.locator('h2').innerText(), value)
  }
  const choose = (value) => panel.locator('.unitChoices button').filter({ hasText: value }).first().click()
  const shots = '.private/theme-shots/'
  mkdirSync(shots, { recursive: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  async function capture(name, target = panel) {
    await page.evaluate(() => document.fonts.ready)
    await target.scrollIntoViewIfNeeded()
    await page.screenshot({ path: shots + build + '-teaching-' + name + '.png', animations: 'disabled' })
    const widths = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(
      '#detail, .unitSteps, .teaching, .unitRun, .unitLine, .unitChoices, .unitActions, .paperExamples',
    )].map((el) => [el.className, el.scrollWidth - el.clientWidth]))
    assert.deepEqual(widths.filter(([, n]) => n > 1), [], name)
  }
  const passive = 'jlpt-n1-2012-07-reading-07'
  const pair = 'jlpt-n2-2011-07-reading-04-questions'
  const compound = 'jlpt-n2-2014-12-reading-08'
  for (const [width, theme] of [[1366, 'study'], [390, 'fuji'], [1024, 'desk'], [320, 'journal']]) {
    await page.setViewportSize({ width, height: 880 })
    await page.goto(root + passive)
    await first('.spaceOpen').click()
    await first('.look.' + theme).click()
    await page.locator('html[data-theme=' + theme + ']').waitFor()
    await selectText(page, passive, 1, '使われている', 'われ')
    await title('使われている')
    assert.deepEqual(await panel.locator('.unitSteps li').allTextContents(), ['使う','使われる','使われて','使われている'])
    await capture('word-' + width)
    await choose('～ている')
    await title('ている')
    await choose('使う')
    await title('使われている')
    await first('.readingLayers button:has-text("原句")').click()
    const run = first('.unitRun')
    await run.getByRole('button', { name: '使われている', exact: true }).first().waitFor()
    const original = await run.textContent()
    await first('.unitSwitch button:has-text("基础分词")').click()
    assert.equal(await run.textContent(), original)
    await run.getByRole('button', { name: '使わ', exact: true }).first().click()
    await title('使われている')
    await first('.backUnits').click()
    assert.equal(await run.textContent(), original)
    await capture('sentence-' + width, run)
    await page.goto(root + pair)
    await selectText(page, pair, 2, '読めば読むほど', 'ば')
    await title('読めば読むほど')
    const marks = page.locator('#para-' + pair + '-2 .marker')
    assert.equal((await marks.allTextContents()).join(''), 'ばほど')
    await capture('pair-' + width)
    if (theme === 'study') {
      await panel.locator('.capture .primary').click()
      await panel.locator('.capture button:has-text("已收藏")').click()
      await page.reload()
      assert.equal(await first('.notePage h2').innerText(), '～ば～ほど')
      const source = first('.notePage button.source:has(mark)')
      await source.waitFor()
      assert.deepEqual(await source.locator('mark').allTextContents(), ['ば','ほど'])
      await first('.notePage button:has-text("在知识库查找")').click()
      await first('.paperExamples .exampleLine').waitFor({ timeout: 48000 })
      assert.match(await first('.paperExamples').innerText(), /30 处/)
      await first('.paperExamples .exampleLine').click()
      await first('.returnExamples').click()
      await first('button:has-text("回到笔记")').click()
      await source.click()
      await title('読めば読むほど')
      assert.equal((await marks.allTextContents()).join(''), 'ばほど')
    }
    await page.goto(root + compound)
    await selectText(page, compound, 2, '湧き出る', 'き出')
    await title('湧き出る')
    assert.deepEqual(await panel.locator('.unitParts button').allTextContents(), ['湧く ↗','出る ↗'])
    await capture('compound-' + width)
    if (theme === 'fuji') {
      await panel.locator('.unitActions button').click()
      const examples = first('.paperExamples')
      await examples.locator('.exampleLine').first().waitFor({ timeout: 48000 })
      assert.match(await examples.innerText(), /4 处/)
      await capture('examples-' + width, examples)
      await examples.locator('.exampleLine').first().click()
      await first('.returnExamples').click()
      await first('.paperExamples .exampleLine').waitFor()
      await first('#detail button:has-text("回到原句")').click()
      await title('湧き出る')
      await panel.locator('.unitParts button').first().click()
      await first('.paperExamples .exampleLine').waitFor()
      assert.match(await first('.paperExamples').innerText(), /湧く · 真题用例/)
      await first('#detail button:has-text("回到原句")').click()
      await title('湧き出る')
      const picker = panel.locator('summary:has-text("只记词形")')
      if (await picker.count()) await picker.click()
      await panel.locator('.capture .primary').click()
      await panel.locator('.capture button:has-text("已收藏")').click()
      assert.equal(await first('.notePage h2').innerText(), '湧き出る')
      assert.match(await first('.myMemo').innerText(), /湧く ＋ 出る/)
      await first('.notePage .source:has(mark)').click()
      await title('湧き出る')
    }
    console.log(width, theme, 'whole word, inflection, sentence, paired markers, compound passed')
  }
  const phrase = 'jlpt-n2-2011-07-reading-07'
  await page.goto(root + phrase)
  await selectText(page, phrase, 0, '身につけた', 'つけ')
  await title('つけた')
  await choose('身につける')
  await title('身につけた')
  await panel.locator('.capture button:has-text("收藏到词组")').first().click()
  await panel.locator('.capture button:has-text("已收藏")').click()
  assert.equal(await first('.notePage h2').innerText(), '身につける')
  await first('.notePage button.source:has(mark)').click()
  await title('身につけた')
  const table = 'jlpt-n2-2010-07-reading-11'
  await page.goto(root + table)
  await selectText(page, table, 6, '除きます', 'きま')
  await title('除きます')
  assert.equal(await first('.unitSteps li').innerText(), '除く')
  console.log('Phrase notebook and table range passed')
}
