import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { validateJlptData } from '../scripts/validate-jlpt-v13.mjs'
import { auditSummary } from '../shared/jlpt-corpus.mjs'

test('运行时使用的清单与当前六份来源一致，对学习端只返回复核位置和计数', () => {
  const actual = validateJlptData()
  const saved = JSON.parse(readFileSync(new URL('../data/jlpt-v13-validation.json', import.meta.url), 'utf8'))
  assert.deepEqual(actual, saved)
  const audit = auditSummary(actual)
  assert.equal(audit.flaggedPapers, 21)
  assert.equal(audit.sourceWarnings, 3)
  assert.equal(audit.archived, 26)
  assert.deepEqual(audit.flags['N2-2011-12'].referenceQuestions, [55])
  assert.equal(audit.flags['N1-2019-07'].sources.length, 1)
  assert.ok(!JSON.stringify(audit).includes('"sheet"'))
  assert.ok(!JSON.stringify(audit).includes('WARN|'))
})

function invalid(change) {
  const result = validateJlptData({
    readInput: (file) => {
      const data = JSON.parse(readFileSync(file, 'utf8'))
      if (basename(file) === 'jlpt-reading.json') change(data.articles)
      return data
    },
  })
  assert.equal(result.ok, false)
  return new Set(result.errors.map((e) => e.code))
}

test('拒绝跨篇重复题号、失联整卷和失效原卷坐标', () => {
  const errors = invalid((rows) => {
    rows[1].readingQuestions[0].number = rows[0].readingQuestions[0].number
    rows[0].paragraphs[0] = '𠮷田'
    rows[0].underlines = [{ p: 0, start: 0, end: 1 }]
    rows[0].annotations = [-1]
    rows.find((a) => a.tables.length).tables[0].columns++
    const last = rows.at(-1).paperId
    while (rows.at(-1).paperId === last) rows.pop()
  })
  for (const code of [
    'QUESTION_KEY_DUPLICATE',
    'RANGE_BAD_OFFSET',
    'FOOTNOTE_INVALID',
    'TABLE_INVALID',
    'PAPER_COVERAGE',
    'UNCOVERED_PLACEHOLDER',
  ])
    assert.ok(errors.has(code), code)
})

test('题目类型错误或缺少选项时仍报告具体位置', () => {
  const errors = invalid((rows) => {
    rows[0].readingQuestions = {}
    rows[1].readingQuestions[0].options = ['一', '二']
    rows[2].readingQuestions[0].answer = 5
  })
  for (const code of ['ARTICLE_QUESTIONS_MISSING', 'QUESTION_OPTIONS_INVALID', 'QUESTION_ANSWER_INVALID'])
    assert.ok(errors.has(code), code)
})
