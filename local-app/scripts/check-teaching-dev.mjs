import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { checkTeaching } from './check-teaching.mjs'

const browser = await chromium.launch({ channel: 'chrome' })
const origin = 'http://127.0.0.1:4195'
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (/same key|unique.*key/.test(m.text())) errors.push(m.text().slice(0, 100)) })
  page.setDefaultTimeout(12500)
  await page.route('**/*', (route) => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin !== origin || req.method() === 'POST') return route.abort()
    if (url.pathname === '/api/edition-practice') return route.fulfill({ json: { configured: false } })
    return route.continue()
  })
  try { await checkTeaching(page, origin, 'dev') }
  catch (e) {
    console.error(errors)
    await page.screenshot({ path: '.private/theme-shots/teaching-failed.png' })
    throw e
  }
  assert.deepEqual(errors, [])
} finally { await browser.close() }
