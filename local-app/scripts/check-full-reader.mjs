import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { selectText } from './select-reading.mjs'

// Called only with the isolated account and origin from check-qw-browser.mjs.
export async function checkFullReader(page, origin) {
  const { resources } = JSON.parse(readFileSync('.qw-pages/full-release-manifest.json', 'utf8'))
  const pack = origin + '/api/reading-pack/'
  const requests = []
  page.on('request', (r) => {
    if (r.url().startsWith(pack)) requests.push(r.url().slice(pack.length))
  })
  const first = (s) => page.locator(s).first()
  const modal = page.locator('dialog.examDirectory')
  const count = () => modal.locator('.directoryRow').count()
  const shots = '.private/theme-shots/'
  mkdirSync(shots, { recursive: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  async function checkContrast(theme) {
    const ratios = await page.evaluate(() => {
      const luminance = (rgb) => {
        const [r, g, b] = rgb.match(/[0-9]+/g).slice(0, 3).map((n) => {
          const value = Number(n) / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return ['.archiveEntry button', '#examHeading', '.directoryFields label', '.directoryFields select',
        '.directoryStatus', '.directoryRows h3', '.directoryRow b', '.directoryRow small', '.directoryRow button:last-child']
        .map((selector) => {
          const el = document.querySelector(selector)
          const ink = luminance(getComputedStyle(el).color)
          let ancestor = el
          while (getComputedStyle(ancestor).backgroundColor === 'rgba(0, 0, 0, 0)') ancestor = ancestor.parentElement
          const paper = luminance(getComputedStyle(ancestor).backgroundColor)
          return [selector, (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05)]
        })
    })
    for (const [selector, ratio] of ratios) assert.ok(ratio >= 4.5, theme + ' ' + selector + ' contrast ' + ratio)
  }
  async function capture(name) {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: shots + 'full-' + name + '.png', animations: 'disabled' })
    const overflow = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('.examDirectory, .directoryRows, .literalResults')].map(
        (el) => el.scrollWidth - el.clientWidth,
      ),
    )
    assert.ok(overflow.every((n) => n <= 1), name + ' overflow ' + overflow.join(','))
    const clipped = await page.locator('.directoryFields select').evaluateAll((fields) => {
      const canvas = document.createElement('canvas').getContext('2d')
      return fields.flatMap((el) => {
        const style = getComputedStyle(el)
        canvas.font = style.font
        const label = el.selectedOptions[0].textContent
        const width = canvas.measureText(label).width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
        return el.clientWidth < width + 18 ? [label] : []
      })
    })
    assert.deepEqual(clipped, [], name + ' clipped ' + clipped.join(','))
  }
  // Corrupt but valid JSON must not initialise an empty archive over saved anchors.
  await page.route(pack + resources.archive, (route) => route.fulfill({ json: {} }), { times: 1 })
  await page.goto(origin + '/?check=archive#home')
  await page.locator('.archiveLoad [role=alert]').waitFor()
  assert.equal(await page.locator('.cover').count(), 0)
  await page.getByRole('button', { name: '重试加载' }).click()
  await first('.archiveEntry').waitFor()
  assert.match(await first('.archiveEntry').textContent(), /95 场 · 968 篇 · 1,931 题/)
  const exam = 'N1-2010-07'
  const id = 'jlpt-n1-2010-07-reading-01'
  for (const [width, theme] of [[320, 'journal'], [390, 'fuji'], [1024, 'desk'], [1366, 'study']]) {
    await page.setViewportSize({ width, height: 840 })
    await page.click('.spaceOpen')
    assert.equal(await page.locator('.examRoutes').count(), 0)
    await page.click('.look.' + theme)
    await page.waitForSelector('html[data-theme=' + theme + ']')
    await first('.archiveEntry').scrollIntoViewIfNeeded()
    await capture('home-' + width)
    await page.click('.archiveEntry button')
    assert.equal(await count(), 968)
    await capture('directory-' + width)
    await checkContrast(theme)
    await modal.getByLabel('等级').selectOption('N3')
    assert.equal(await count(), 248)
    assert.equal(await modal.locator('.directoryRows h3').count(), 31)
    await modal.getByLabel('场次').selectOption('N3-2020-12')
    await modal.getByLabel('查找').fill('25')
    assert.equal(await count(), 2)
    assert.match(await first('.directoryRows h3').textContent(), /不判分/)
    await capture('n3-' + width)
    await modal.getByLabel('查找').fill('')
    await modal.getByLabel('等级').selectOption('N1')
    assert.equal(await count(), 360)
    await modal.getByLabel('年份').selectOption('2010')
    await modal.getByLabel('场次').selectOption(exam)
    assert.equal(await count(), 11)
    await modal.getByLabel('篇型').selectOption('信息检索')
    assert.equal(await count(), 1)
    await capture('kind-' + width)
    await modal.getByLabel('篇型').selectOption('')
    await modal.getByLabel('查找').fill('第 ５５ 题')
    assert.equal(await count(), 1)
    await capture('search-' + width)
    await modal.getByRole('button', { name: '全部 968 篇' }).click()
    assert.equal(await count(), 968)
    if (width !== 1366) await page.keyboard.press('Escape')
    console.log(width, theme, 'complete archive and filters passed')
  }
  await modal.getByLabel('场次').selectOption(exam)
  await modal.getByLabel('查找').fill('46')
  await first('.directoryRow button').click()
  assert.ok(page.url().endsWith('#' + id))
  assert.equal(await page.locator('a[href*="?view="]').count(), 0)
  await page.click('.readerBar button:has-text("真题选卷")')
  assert.equal(await count(), 968)
  await page.click('.currentExam')
  assert.equal(await count(), 11)
  await page.keyboard.press('Escape')
  assert.deepEqual(requests, [resources.archive, resources.archive])
  await page.route(pack + resources.lines[exam], (route) => route.fulfill({ status: 503 }), { times: 1 })
  await first('#para-' + id + '-0 .textBtn').click()
  await page.click('.lineRetry button')
  await first('.syntaxLine').waitFor()
  await selectText(page, id, 0, 'コミュニケーション', 'コミュニ')
  await first('.tokenHint button').click()
  await first('.tokenHeading').getByText(/コミュニケーション/).waitFor()
  assert.equal(await first('.tokenHint b').innerText(), 'こみゅにけーしょん')
  await capture('token')
  await page.locator('#detail button:has-text("查知识库")').first().click()
  await first('.literalResults .exampleLine').waitFor()
  await page.getByLabel('真题用例 · 全部位置').selectOption('题干')
  await first('.exampleLine').click()
  await first('.returnExamples').click()
  assert.equal(await page.getByLabel('真题用例 · 全部位置').inputValue(), '题干')
  await page.getByRole('button', { name: '← 回到原句' }).click()
  await first('#para-' + id + '-0 .picked').waitFor()
  assert.equal((await page.locator('#para-' + id + '-0 .picked').allTextContents()).join(''), 'コミュニケーション')
  await page.click('#para-' + id + '-questions-0 .qNumber')
  await first('.syntaxLine').waitFor()
  assert.equal(requests.filter((hash) => hash === resources.lines[exam]).length, 2)
  await first('#detail .capture .primary').click()
  await first('#detail .capture button:has-text("已收藏")').click()
  await page.reload()
  await first('.notePage').waitFor()
  await first('button.source').click()
  await first('#para-' + id + '-questions-0 .picked').waitFor()
  await page.locator('header nav button:has-text("知识库")').click()
  assert.doesNotMatch(await first('.sourceLegend').innerText(), /本地词典/)
  await page.getByLabel('搜索知识库', { exact: true }).fill('コミュニケーション')
  await page.click('.literalResults .openExamples')
  const section = page.getByLabel('真题用例 · 全部位置')
  await section.selectOption('选项')
  await first('.exampleLine').waitFor()
  await page.setViewportSize({ width: 390, height: 840 })
  await capture('lookup-390')
  await first('.exampleLine').click()
  await first('.returnExamples').click()
  await first('.exampleLine').waitFor()
  assert.equal(await section.inputValue(), '选项')
  console.log('Full edition · archive integrity, retry, on-demand analysis, note return and text lookup passed')
}
