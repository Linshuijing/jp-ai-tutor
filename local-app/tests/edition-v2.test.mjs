import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compilePacks } from '../src/edition/packs.mjs'
import packs from '../src/edition/packs.json' with { type: 'json' }
import { book, inspect, example } from '../src/edition/lookup.mjs'
import { empty, transition, plan } from '../src/edition/study.mjs'
import { exportBackup, readBackup } from '../src/edition/backup.mjs'
import { paperFor, evaluate, practiceStats, recent, targets } from '../src/edition/practice.mjs'
import { exercise } from '../scripts/edition-ai.mjs'
const bakery = book('pack-bakery')
test('partial word keeps headword and review identity after backup', async () => {
  const i = bakery.snapshot.paragraphs[0].indexOf('残っ')
  const result = inspect(bakery, 0, i, i + 2)
  assert.equal(result.target.usageId, 'H1')
  assert.equal(result.candidates[0].signals.join(' · '), bakery.source + ' · 売れ残った')
  assert.equal(result.expanded[0].quote, '売れ残った')
  const saved = transition(empty(), { type: 'save', result })
  const data = transition(saved, {
    type: 'rate',
    id: 'H1',
    phase: 'grade',
    attempt: 'test',
    at: Date.now(),
    grade: 3,
    revision: 0,
  })
  assert.equal(plan(data, Date.now()).cards[0].revision, 1)
  await readBackup(await exportBackup(data))
  assert.deepEqual(recent(transition(data, { type: 'save', result: example('D1') })), ['H1', 'D1'])
})
for (const [name, change] of Object.entries({
  rights: (p) => (p.snapshot.rights.uses = []),
  offset: (p) => p.annotations[0].range.start++,
  overlap: (p) => p.annotations.push(structuredClone(p.annotations[0])),
  version: (p) => p.annotations[0].usageVersion++,
  evidence: (p) => (p.questions[0].evidence.quote = '改文'),
  choice: (p) => p.questions[0].options.fill('同一个选项'),
  translation: (p) => p.translations.pop(),
}))
  test('reject package ' + name, () => {
    const p = structuredClone(packs[0])
    change(p)
    assert.throws(() => compilePacks([p], [], []))
  })
test('exam results are separate from memory and generated practice', () => {
  const paper = paperFor(bakery)
  assert.throws(() => evaluate(paper, [1]))
  assert.deepEqual(
    evaluate(paper, [2, 1]).map((r) => r.correct),
    [true, false],
  )
  assert.deepEqual(practiceStats([{ paper, answers: [2, 1], done: true }]), [])
})
const request = { action: 'generate', ids: ['D1'], topic: '天気' }
const lesson = () => ({
  title: '雨',
  text:
    '天気予報によると、夕方まで雨が続くそうだ。' + '朝の駅には、傘を持っていない人も多かった。'.repeat(4),
  zh: '天气预报说雨会持续到傍晚。',
  items: [
    {
      id: 'D1',
      form: 'そうだ',
      quote: '雨が続くそうだ。',
      stem: '情報源は何か。',
      options: ['天気予報', '友人', '姉', '先生'],
      reason: '明确转述天气预报。',
    },
  ],
})
test('review is blind, one per text, no credit for assisted or unfinished work', async () => {
  let calls = 0
  const paper = await exercise(request, async (_, payload) => {
    if (++calls === 1) return lesson()
    assert.deepEqual(Object.keys(payload.items[0]), ['stem', 'options'])
    return {
      translationAccurate: true,
      answers: [
        {
          sense: true,
          relevant: true,
          unique: true,
          index: payload.items[0].options.indexOf('天気予報') + 1,
        },
      ],
    }
  })
  const h = { done: true, paper, answers: [paper.items[0].answer] }
  assert.deepEqual(practiceStats([h, h]), [{ id: 'D1', correct: 1, total: 1 }])
  assert.deepEqual(
    practiceStats([
      { ...h, done: false },
      { ...h, helped: true },
    ]),
    [],
  )
})
test('same spelling can target different senses', () => assert.equal(targets(['D1', 'D2']).length, 2))
test('wrong sense, partial grammar and wrong review cannot publish', async () => {
  for (const id of ['D2', 'G1']) {
    const l = lesson()
    l.items[0].id = id
    if (id === 'G1') {
      l.items[0].form = 'ば'
      l.items[0].quote = '読めば'
      l.text += '読めば分かる。'
    }
    await assert.rejects(
      exercise({ ...request, ids: [id] }, async () => l),
      /用法未核实/,
    )
  }
  let n = 0
  await assert.rejects(
    exercise(request, async () => (n++ ? { translationAccurate: false, answers: [] } : lesson())),
    /复核/,
  )
})
test('translation feedback must cover requested usage in order', async () => {
  const body = { action: 'translate', ids: ['D1'], text: '雨が続くそうだ。', answer: '听说雨还会下。' }
  const answer = { feedback: '保留传闻义', items: [{ id: 'D1', ok: true, reason: '听说' }] }
  assert.deepEqual(await exercise(body, async () => answer), answer)
  await assert.rejects(exercise({ ...body, ids: ['D2'] }, async () => answer))
})

test('two imported articles share the same verified usage and keep both sources', () => {
  let data = empty()
  for (const a of [bakery, book('pack-shelf')]) {
    const { p, start, end } = a.marks.find((m) => m.u.target.usageId === 'H5').range
    data = transition(data, { type: 'save', result: inspect(a, p, start, end) })
  }
  assert.equal(data.favorites.length, 1)
  assert.equal(data.favorites[0].sources.length, 2)
  assert.equal(plan(data, Date.now()).queue.length, 1)
})
test('a guess or a previous exposure cannot be turned into independent evidence', () => {
  const paper = { verified: true, text: '初見', items: [{ id: 'D1', answer: 0, options: ['a', 'b'] }] }
  const h = { paper, answers: [0], done: true, at: 2 }
  for (const partial of [{ helped: true }, { guesses: { 0: true } }, { done: false }]) {
    assert.deepEqual(practiceStats([h, { ...h, ...partial, at: 1 }]), [])
  }
})
test('local AI route checks origin and never exposes the model key', async () => {
  const { editionAI } = await import('../scripts/edition-ai.mjs')
  const api = editionAI({
    MODEL_API_URL: 'https://example.invalid',
    MODEL_NAME: 'test',
    MODEL_API_KEY: 'sensitive',
  })
  let status, body
  const res = {
    writeHead(n) {
      status = n
    },
    end(s) {
      body = s
    },
  }
  const headers = {
    host: '127.0.0.1:4195',
    origin: 'http://other.invalid',
    'content-type': 'application/json',
  }
  await api({ method: 'POST', headers, url: '/api/edition-practice' }, res)
  assert.equal(status, 403)
  await api({ method: 'GET', headers, url: '/api/edition-practice' }, res)
  assert.equal(status, 200)
  assert.deepEqual(JSON.parse(body), { configured: true })
})

test('practice middleware submits a mock completion, independent review and translation over HTTP', async (t) => {
  const { createServer } = await import('node:http')
  const { editionAI } = await import('../scripts/edition-ai.mjs')
  async function listen(handler) {
    const app = createServer(handler)
    await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve))
    t.after(() => app.close())
    return 'http://127.0.0.1:' + app.address().port
  }
  const inputs = []
  const url = await listen(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const input = JSON.parse(JSON.parse(body).messages[1].content)
    inputs.push(input)
    const output = input.answer
      ? { feedback: '正确', items: [{ id: 'D1', ok: true, reason: '听说' }] }
      : input.items
        ? {
            translationAccurate: true,
            answers: [
              {
                unique: true,
                sense: true,
                relevant: true,
                index: input.items[0].options.indexOf('天気予報') + 1,
              },
            ],
          }
        : lesson()
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }))
  })
  const middleware = editionAI({ MODEL_NAME: 'test', MODEL_API_KEY: 'fixture', MODEL_API_URL: url })
  const app = await listen((req, res) => {
    req.headers.host = '127.0.0.1:4195'
    return middleware(req, res)
  })
  async function post(data) {
    const r = await fetch(app + '/api/edition-practice', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:4195', 'content-type': 'application/json' },
      body: JSON.stringify(data),
    })
    assert.equal(r.status, 200)
    return r.json()
  }
  const paper = await post(request)
  assert.equal(paper.verified, true)
  const feedback = await post({ action: 'translate', ids: ['D1'], text: paper.text, answer: '听说下雨。' })
  assert.equal(feedback.items[0].ok, true)
  assert.equal(inputs.length, 3)
  assert.deepEqual(Object.keys(inputs[1].items[0]), ['stem', 'options'])
})
