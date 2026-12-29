import React, { useState, useEffect } from 'react'
import { library, usage, book } from './lookup.mjs'
import { evaluate, paperFor, practiceStats, recent, eligible } from './practice.mjs'
import './practice.css'
import { ExamText, ExamMarks } from './ExamMarks.jsx'
import { storyLines, checkMark } from './exam-marks.mjs'

import { practiceKey as key } from './practice-backup.mjs'
import { PracticeBackup } from './PracticeBackup.jsx'
const label = (id) => usage(id).lemma + ' · ' + usage(id).meaningZh
const papers = library.filter((a) => a.questions?.length)
const score = (h) => evaluate(h.paper, h.answers).filter((r) => r.correct).length + '/' + h.paper.items.length
function read() {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(list)) throw Error()
    for (const h of list) {
      if (!h.paper.items.length || !Array.isArray(h.answers) || !Array.isArray(h.flags)) throw Error()
      if (h.marks !== undefined) h.marks.forEach((m) => checkMark(h.paper, m))
      if (h.done) evaluate(h.paper, h.answers)
      if (h.paper.source && book(h.paper.source)?.snapshot.articleVersion !== h.paper.version) throw Error()
    }
    return list
  } catch {
    return null
  }
}
async function request(body) {
  const res = await fetch('/api/edition-practice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('AI 服务未响应，请检查登录状态和服务配置。')
  const data = await res.json()
  if (!res.ok) throw Error(data.error)
  return data
}

export function Practice({ ctx }) {
  const [list, setList] = useState(read)
  const { attempt: active, setAttempt: open } = ctx
  const [connection, report] = useState('')
  const [available, show] = useState(null)
  useEffect(() => {
    fetch('/api/edition-practice')
      .then((r) => r.json())
      .then((r) => show(!!r.configured))
      .catch(() => show(false))
  }, [])
  const [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [topic, edit] = useState('日常生活')
  const ids = recent(ctx.data).filter(eligible)
  const [selected, pick] = useState(null)
  const chosen = (selected ?? ids.slice(0, 3)).filter((id) => ids.includes(id))
  const [now, tick] = useState(Date.now)
  const h = list?.find((x) => x.id === active)
  useEffect(() => {
    if (!h || h.done) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active, h?.done])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [active, h?.done])
  if (!list) return <p role="alert">练习记录无法读取或材料已换版，原记录已保留。收藏与复习仍可使用。</p>
  function store(item) {
    const saved = read()
    if (
      !saved ||
      JSON.stringify(saved.find((x) => x.id === item.id)) !==
        JSON.stringify(list.find((x) => x.id === item.id))
    ) {
      fail('当前答卷已在其他窗口更改，请刷新后再试。')
      return false
    }
    const next = [item, ...saved.filter((x) => x.id !== item.id)].slice(0, 40)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setList(next)
      return true
    } catch {
      fail('浏览器无法写入，未保存本次更改。请检查可用空间。')
    }
  }
  function start(paper) {
    const id = crypto.randomUUID(),
      at = Date.now()
    tick(at)
    if (store({ id, paper, at, answers: [], flags: [], marks: [], draft: '', done: false })) open(id)
  }
  async function run(work) {
    wait(true)
    fail('')
    try {
      await work()
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  const stats = practiceStats(list)
  function downloadReport() {
    const report = {
      version: 1,
      createdAt: new Date().toISOString(),
      independent: stats,
      sessions: list
        .filter((x) => x.done)
        .map((x) => ({
          type: x.paper.verified ? 'generated' : 'original',
          elapsedMs: x.end - x.at,
          markedSpans: x.marks?.length ?? 0,
          assisted: !!x.helped,
          items: evaluate(x.paper, x.answers).map(({ id, correct }, i) => ({
            id,
            correct,
            guessed: !!x.guesses?.[i],
            flagged: x.flags.includes(i),
          })),
        })),
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    link.download = 'chidoku-practice-report.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  if (!h)
    return (
      <div className="practice">
        <h1>阅读练习</h1>
        <div className="desk">
          <div className="card">
            <h2>从一篇短文开始</h2>
            {papers.map((a) => (
              <div className="booklet" key={a.snapshot.articleId}>
                <small>原创阅读　{a.questions.length} 题</small>
                <h2 lang="ja">{a.title}</h2>
                <p>
                  {a.zh}　·　{a.snapshot.paragraphs.length} 段
                </p>
                <button disabled={busy} className="primary" onClick={() => start(paperFor(a))}>
                  开始计时
                </button>
              </div>
            ))}
            <div className="between">
              <h2>最近练习</h2>
              {list.some((x) => x.done) && <button onClick={downloadReport}>导出作答统计</button>}
            </div>
            {list.some((x) => x.done) && <small>统计不含原文、笔记或译文，仅供分析，无法恢复答卷。</small>}
            <PracticeBackup {...{ list, setList }} />
            {!list.length && <p>开始后自动保存进度，本机保留最近 40 篇。</p>}
            {list.map((item) => (
              <button
                className="history"
                disabled={busy}
                key={item.id}
                onClick={() => {
                  tick(Date.now())
                  open(item.id)
                }}
              >
                <span>
                  {item.paper.title}
                  <small>{new Date(item.at).toLocaleString('zh-CN')}</small>
                </span>
                <b>{item.done ? score(item) + ' 复盘' : '继续作答'}</b>
              </button>
            ))}
          </div>
          <div className="card">
            <h2>AI 语境阅读</h2>
            {available === false && <p>模型配置缺失或服务不可用。可先用原创题练习。</p>}
            {available && (
              <div>
                <button
                  disabled={busy}
                  onClick={() => {
                    report('')
                    run(async () => {
                      const result = await request({ action: 'ping' })
                      report(result.ok ? '连接成功，模型已响应。' : '模型响应异常。')
                    })
                  }}
                >
                  测试模型连接
                </button>
                <small role="status">{connection || '发送一次固定测试请求，可能产生少量费用。'}</small>
              </div>
            )}
            {ids.length ? (
              <>
                <p>最近复习的用法排在前面，最多选 5 个。</p>
                <div className="senses">
                  {ids.map((id) => (
                    <label key={id}>
                      <input
                        type="checkbox"
                        disabled={busy || (!chosen.includes(id) && chosen.length >= 5)}
                        checked={chosen.includes(id)}
                        onChange={(e) =>
                          pick(e.target.checked ? [...chosen, id] : chosen.filter((x) => x !== id))
                        }
                      />
                      {label(id)}
                    </label>
                  ))}
                </div>
                <label>
                  文章主题 <input value={topic} maxLength={40} onChange={(e) => edit(e.target.value)} />
                </label>
                <p className="muted">生成和复核会向已配置的模型发送所选用法和主题。笔记与原文不会发送。</p>
                <button
                  className="primary"
                  disabled={busy || !available || !chosen.length || !topic.trim()}
                  onClick={() =>
                    run(async () => start(await request({ action: 'generate', ids: chosen, topic })))
                  }
                >
                  {busy ? '正在生成与复核…' : '生成并独立审题'}
                </button>
              </>
            ) : (
              <>
                <p>先从原创精读中收藏一个可用于 AI 练习的用法，复习后可优先用它生成新短文。</p>
                <button onClick={() => ctx.move(0)}>去精读</button>
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <h3>新语境中的表现</h3>
            <p className="muted">
              只统计最近 40 篇中每篇 AI
              短文的首次作答。猜题和参考资料后作答的记录除外。翻译反馈单列，均不改变复习排期。
            </p>
            {stats.map((s) => (
              <button className="history" key={s.id} onClick={() => ctx.learn(s.id)}>
                {label(s.id)}
                <b>
                  {s.correct}/{s.total}
                </b>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  const { paper, answers, flags, marks = [], done } = h
  const seconds = Math.max(0, Math.floor(((h.end ?? now) - h.at) / 1000))
  const count = paper.items.filter((_, i) => Number.isInteger(answers[i])).length
  const update = (fields) => store({ ...h, ...fields })
  return (
    <div className="practice">
      <div className="between">
        <button
          disabled={busy}
          onClick={() => {
            fail('')
            open(null)
          }}
        >
          ‹ 练习目录
        </button>
        <b>
          {done ? '答对 ' + score(h) : '已答 ' + count + '/' + paper.items.length}
          {' · '}
          {Math.floor(seconds / 60)} 分 {seconds % 60} 秒
        </b>
      </div>
      {error && <p role="alert">{error}</p>}
      <ExamMarks key={h.id} {...{ paper, marks, done, update, ctx }} />
      <div className="desk">
        <article className="card">
          <small>{paper.source ? '知読原创' : 'AI 生成 · 已独立复核，仍可能有误'}</small>
          <h1 lang="ja">{paper.title}</h1>
          {storyLines(paper).map((p, i) => (
            <p className="story" lang="ja" key={i}>
              <ExamText field={'p' + i} text={p} marks={marks} />
            </p>
          ))}
          {done && (
            <>
              <h2>翻译自测</h2>
              <textarea
                aria-label="我的译文"
                placeholder="写下你的中文译文，再对照参考译文。"
                maxLength={2400}
                disabled={busy}
                value={h.draft}
                onChange={(e) => update({ draft: e.target.value, feedback: null })}
              />
              {paper.verified && (
                <button
                  disabled={!h.draft.trim() || busy}
                  onClick={() =>
                    run(async () =>
                      update({
                        feedback: await request({
                          action: 'translate',
                          text: paper.text,
                          answer: h.draft,
                          ids: paper.items.map((q) => q.id),
                        }),
                      }),
                    )
                  }
                >
                  {busy ? '批改中…' : '发送短文和译文给 AI 批改'}
                </button>
              )}
              {h.feedback && (
                <div>
                  <p>{h.feedback.feedback}</p>
                  {h.feedback.items.map((x) => (
                    <p key={x.id}>
                      <b>
                        {label(x.id)} · {x.ok ? '符合' : '需核对'}
                      </b>
                      　{x.reason}
                    </p>
                  ))}
                </div>
              )}
              <details>
                <summary>参考译文</summary>
                <p style={{ whiteSpace: 'pre-line' }}>{paper.zh}</p>
              </details>
            </>
          )}
        </article>
        <div className="card">
          {!done && paper.verified && (
            <label>
              <input
                type="checkbox"
                checked={!!h.helped}
                onChange={(e) => update({ helped: e.target.checked })}
              />
              本次查阅过资料，只留作练习
            </label>
          )}
          {paper.items.map((q, i) => (
            <section key={i} className="question">
              <div className="between">
                <b>第 {i + 1} 题</b>
                {done && (
                  <strong>
                    {flags.includes(i) ? '旧版题目标记 · ' : ''}
                    {answers[i] === q.answer ? '正确' : '需复盘'}
                  </strong>
                )}
              </div>
              <h3 lang="ja">
                <ExamText field={'q' + i + '-0'} text={q.stem} marks={marks} />
              </h3>
              {!done && q.id && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!h.guesses?.[i]}
                    onChange={(e) => update({ guesses: { ...h.guesses, [i]: e.target.checked } })}
                  />
                  这题是猜的，不计入独立表现
                </label>
              )}
              {q.options.map((o, j) => (
                <div key={j} className="choice" data-chosen={answers[i] === j || undefined}>
                  <button
                    disabled={done}
                    aria-label={'第 ' + (i + 1) + ' 题选项 ' + (j + 1)}
                    aria-pressed={answers[i] === j}
                    onClick={() => {
                      const next = [...answers]
                      next[i] = j
                      update({ answers: next })
                    }}
                  >
                    {j + 1}
                  </button>
                  <span
                    lang="ja"
                    onClick={(e) => {
                      if (!done && !window.getSelection()?.toString() && e.detail === 1)
                        e.currentTarget.previousElementSibling.click()
                    }}
                  >
                    <ExamText field={'q' + i + '-' + (j + 1)} text={o} marks={marks} />
                  </span>
                  {done && (
                    <small>
                      {q.answer === j ? '正解 ' : ''}
                      {answers[i] === j ? '所选' : ''}
                    </small>
                  )}
                </div>
              ))}
              {done && (
                <>
                  <blockquote lang="ja">{q.quote}</blockquote>
                  <p>{q.reason}</p>
                  {q.id ? (
                    <button onClick={() => ctx.learn(q.id)}>{label(q.id)}</button>
                  ) : (
                    <button
                      onClick={() =>
                        ctx.jump({
                          articleId: paper.source,
                          articleVersion: paper.version,
                          raw: [q.evidence],
                          expanded: [q.evidence],
                        })
                      }
                    >
                      回原段精读
                    </button>
                  )}
                </>
              )}
            </section>
          ))}
          {!done && (
            <button
              className="primary"
              disabled={count !== paper.items.length}
              onClick={() => update({ done: true, end: Date.now() })}
            >
              交卷并复盘
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
