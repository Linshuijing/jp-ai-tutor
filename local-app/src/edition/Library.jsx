import React, { useState, useEffect, useMemo, useDeferredValue } from 'react'
import { core, filters, findCards, forms, nearby, contextNote, normalize } from './catalog.mjs'
import { Collect } from './Notebook.jsx'
import { fromCard } from './notebook.mjs'
import { book, hints, usage } from './lookup.mjs'
import { tutorAllowed } from './tutor.mjs'
import './library.css'

import { loadIndex } from './load-index.mjs'
function origin(c) {
  return c.id.startsWith('db:')
    ? '本地词典'
    : c.id.startsWith('sample:')
      ? 'N2 词注'
      : c.id.startsWith('text:') || c.id.startsWith('part:')
        ? '原创词注'
        : '篇内词注'
}
function Forms({ card, onQuery }) {
  const items = Object.entries(forms(card))
  if (!items.length) return null
  return (
    <details>
      <summary>活用表 · {card.title}</summary>
      <small>按词类推导，点词形反查</small>
      <div className="formRows">
        {items.map(([label, value]) => (
          <button key={label} onClick={() => onQuery(value)}>
            <small>{label}</small>
            <b lang="ja">{value}</b>
          </button>
        ))}
      </div>
    </details>
  )
}
function Sources({ card, ctx, Sentence }) {
  const refs = card.refs ?? []
  return refs.length ? (
    <section className="citations">
      <h3>原文出处 · {refs.length}</h3>
      {refs.map(({ anchor, meaning, note }, i) => {
        const a = book(anchor.articleId),
          p = anchor.raw[0].p
        return (
          <div key={i}>
            <button className="source" onClick={() => ctx.jump({ ...anchor, cardId: card.id })}>
              <small>
                {a.title} · 第 {p + 1} 段 ↗
              </small>
              <Sentence source={anchor} />
            </button>
            {meaning && <b>{meaning}</b>}
            {note && <p>{note}</p>}
            <details>
              <summary>本段译文</summary>
              {a.translations[p]}
            </details>
          </div>
        )
      })}
    </section>
  ) : null
}

function Card({ card, ctx, Sentence, select, query, index }) {
  const peers = useMemo(
    () => index.filter((x) => x.card.id !== card.id && normalize(x.card.title) === normalize(card.title)),
    [index, card],
  )
  return (
    <>
      <small>
        {origin(card)}　/　{card.kind}　{card.levels?.join('、')}
      </small>
      <h2 lang="ja">{card.title}</h2>
      <div className="kana">
        {card.reads?.join(' · ')} {card.acc?.join(' ')}
      </div>
      <p>{card.pos?.join(' · ')}</p>
      {card.reason && <p className="pending">待核对 · {card.reason}</p>}
      {card.patterns?.length ? (
        card.patterns.map(([level, meaning, formation, ja, note], i) => (
          <div className="explain" key={i}>
            <small>{level}</small>
            <h3>{meaning}</h3>
            <p>{formation}</p>
            <p lang="ja">{ja}</p>
            {note && <small>{note}</small>}
          </div>
        ))
      ) : card.senses?.length ? (
        <ol>
          {card.senses.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      ) : (
        <p>暂无独立释义，请结合原句核对。</p>
      )}
      <Forms card={card} onQuery={query} />
      {!!card.examples?.length && (
        <details open={!card.patterns?.length}>
          <summary>词典例句 · {card.examples.length}</summary>
          {card.examples.map((x, i) => (
            <p key={i} lang="ja">
              {Array.isArray(x) ? (
                <>
                  {x[0]}
                  <br />
                  <small>{x[1]}</small>
                </>
              ) : (
                x
              )}
            </p>
          ))}
        </details>
      )}
      <Collect ctx={ctx} item={fromCard(card)} />
      {!!card.links?.length && (
        <div className="related">
          <small>相关知识 · {card.links.length}</small>
          {card.links.map((l) => (
            <div key={l.id + l.type}>
              <button onClick={() => select(l.id)}>
                {l.type} · {l.title} ↗
              </button>
              <p>{l.note}</p>
            </div>
          ))}
        </div>
      )}
      {!!peers.length && (
        <div className="related">
          <small>同名条目 · 请按语境辨义</small>
          {peers.map(({ card: c }) => (
            <button key={c.id} onClick={() => select(c.id)}>
              {origin(c)} · {c.reads?.[0]} {c.senses?.[0] || c.title} ↗
            </button>
          ))}
        </div>
      )}
      <Sources {...{ card, ctx, Sentence }} />
    </>
  )
}
export function Dictionary({ ctx, initial, Sentence, showPanel }) {
  const [index, setIndex] = useState(core),
    [failed, fail] = useState(false)
  const [q, search] = useState(initial?.query ?? ''),
    [kind, filter] = useState(''),
    [level, setLevel] = useState(''),
    [pos, setPos] = useState('')
  const [id, choose] = useState(typeof initial === 'object' ? (initial?.id ?? null) : initial),
    [limit, more] = useState(40)
  function load() {
    fail(false)
    loadIndex()
      .then(setIndex)
      .catch(() => fail(true))
  }
  useEffect(() => {
    if (import.meta.env.DEV && location.host === '127.0.0.1:4195') load()
  }, [])

  const [source, setSource] = useState('')
  const term = useDeferredValue(q)
  const hits = useMemo(() => {
    const results = findCards(index, term, kind, level, pos)
    if (source) return results.filter((c) => c.id.startsWith('db:') === (source === '词典'))
    if (!term.trim() && index !== core)
      return [
        ...results.filter((c) => c.id.startsWith('db:')),
        ...results.filter((c) => !c.id.startsWith('db:')),
      ]
    return results
  }, [index, term, kind, level, pos, source])
  const linked = !source && !!id && initial?.id === id && !kind && !pos && !level && q === initial?.query
  const active =
    hits.find((c) => c.id === id) ??
    (linked ? index.find((x) => x.card.id === id)?.card : undefined) ??
    hits[0]
  const missingLink =
    linked && (!import.meta.env.DEV || index !== core || failed) && !index.some((x) => x.card.id === id)
  const positions = filters
  function reset(value = '') {
    search(value)
    choose(null)
    filter('')
    setSource('')

    setPos('')
    setLevel('')
    more(40)
  }
  function select(key) {
    const item = index.find((x) => x.card.id === key)
    if (!item) return
    reset(item.card.title)
    choose(key)
    showPanel()
  }
  return (
    <div className="lexicon">
      <h1>知识库</h1>
      <p>
        <small>
          篇内词注 {core.length} 条
          {index !== core
            ? '　/　本地词典 ' + (index.length - core.length).toLocaleString('zh-CN') + ' 条'
            : import.meta.env.DEV && location.host === '127.0.0.1:4195' && !failed
              ? '　正在载入本地词典…'
              : ''}
        </small>
      </p>
      {failed && (
        <p>
          本地词典未连接，仍可查篇内标注。<button onClick={load}>重试</button>
        </p>
      )}
      <div className="tools">
        <input
          value={q}
          type="search"
          aria-label="搜索知识库"
          placeholder="查原形、活用、假名或中文释义"
          onChange={(e) => {
            search(e.target.value)
            choose(null)
            more(40)
          }}
        />
        {index !== core && (
          <select
            aria-label="知识来源"
            value={source}
            onChange={(e) => {
              setSource(e.target.value)
              setLevel('')
              more(40)
            }}
          >
            <option value="">全部来源</option>
            <option value="词典">本地词典</option>
            <option value="篇内">篇内词注</option>
          </select>
        )}
        <select
          aria-label="按类别筛选"
          value={kind}
          onChange={(e) => {
            filter(e.target.value)

            setLevel('')
            setPos('')
            more(40)
          }}
        >
          <option value="">全部类别</option>
          {['词汇', '搭配', '语法', '活用'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {(!kind || kind === '词汇') && (
          <select
            aria-label="按词性筛选"
            value={pos}
            onChange={(e) => {
              setPos(e.target.value)
              more(40)
            }}
          >
            <option value="">全部词性</option>
            {positions.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        {index !== core && source !== '篇内' && (!kind || ['语法', '词汇'].includes(kind)) && (
          <select
            aria-label="按级别筛选"
            value={level}
            onChange={(e) => {
              setLevel(e.target.value)
              more(40)
            }}
          >
            <option value="">全部级别</option>
            {['N5', 'N4', 'N3', 'N2', 'N1'].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        )}
        <button onClick={() => reset()}>重置</button>
      </div>
      {missingLink && <p>当前设备没有原关联条目，以下仅为搜索结果。</p>}
      <p aria-live="polite">
        <small>{hits.length} 条结果　按词头、原文词形、活用和释义排序</small>
      </p>
      {active ? (
        <div className="spread">
          <div className="card list" key={source + term + kind + level + pos}>
            {hits.slice(0, limit).map((c) => (
              <button
                className="row"
                key={c.id}
                aria-pressed={active.id === c.id}
                onClick={() => {
                  choose(c.id)
                  showPanel()
                }}
              >
                <b lang="ja">
                  {c.title}
                  <small>{c.reads?.join(' / ')}</small>
                </b>
                <span>
                  {c.senses?.[0] || '待补释义'}
                  <small>
                    {origin(c)}　{c.kind}　{c.levels?.join(' / ')}
                  </small>
                </span>
              </button>
            ))}
            {limit < hits.length && <button onClick={() => more(limit + 40)}>再看 40 条</button>}
          </div>
          <aside className="card" id="detail" key={active.id}>
            <Card {...{ ctx, Sentence, select, index }} card={active} query={reset} />
          </aside>
        </div>
      ) : (
        <p>没有匹配项。试试原形，或重置筛选后再查。</p>
      )}
    </div>
  )
}

export function ReadingLinks({ article, focus, ctx }) {
  const { p, start, end, quote } = focus.raw[0]
  const hits = nearby(article, p, start, end).sort((a, b) => a.span.start - b.span.start)
  const points = hints(article).filter(
    (h) =>
      h.expanded.some((x) => x.p === p && x.start < end && x.end > start) &&
      h.target.usageId !== focus.target?.usageId,
  )
  const exact =
    hits.find((x) => x.card.id === focus.cardId) ?? hits.find((x) => x.card.title === focus.gloss?.lemma)
  const title = focus.target ? usage(focus.target.usageId).lemma : focus.gloss?.lemma || quote
  return (
    <div className="readingLinks">
      {!focus.paragraphGuide && (
        <button onClick={() => ctx.learn({ id: focus.target ? undefined : exact?.card.id, query: title })}>
          查知识库 · {title} ↗
        </button>
      )}
      {exact && <Forms card={exact.card} onQuery={(query) => ctx.learn({ query })} />}
      {!focus.paragraphGuide &&
        points.map((h) => (
          <button key={h.target.usageId + JSON.stringify(h.expanded)} onClick={() => ctx.pick(h)}>
            关联表达 · {h.expanded.map((x) => x.quote).join('…')} ↗
          </button>
        ))}
      {!!hits.length && (
        <details open={focus.paragraphGuide || hits.length > 1}>
          <summary>
            {focus.paragraphGuide ? '逐词读解' : '本句相关标注'} · {hits.length}
          </summary>
          {hits.map(({ card, span, ref }, i) => (
            <button
              className="wordline"
              key={i}
              aria-pressed={card.id === focus.cardId}
              onClick={() => ctx.pick(contextNote({ card, span, ref }))}
            >
              <span lang="ja">
                {span.quote}
                <small>{ref.reading || card.reads?.[0]}</small>
              </span>
              <span>
                {ref.meaning}
                <small>
                  {card.kind}　{card.title !== span.quote ? '← ' + card.title : card.pos?.[0]}
                </small>
              </span>
            </button>
          ))}
        </details>
      )}
    </div>
  )
}

export function Tutor({ article, focus }) {
  const [turns, setTurns] = useState([]),
    [draft, write] = useState(''),
    [busy, wait] = useState(false),
    [error, fail] = useState('')
  if (!tutorAllowed(article)) return <small>本篇仅供本地精读，未开放 AI 发送。</small>
  async function send(e) {
    e.preventDefault()
    const question = draft.trim()
    if (!question || busy) return
    const { articleId, articleVersion, raw } = focus
    wait(true)
    fail('')
    try {
      const response = await fetch('/api/edition-practice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'tutor',
          articleId,
          articleVersion,
          raw,
          question,
          history: turns.slice(-3).map(({ question, answer }) => ({ question, answer })),
        }),
      })
      const result = await response.json()
      if (!response.ok || !result.answer) throw Error(result.error || '暂时无法获取讲解')
      setTurns([...turns, { question, ...result }])
      write('')
    } catch (err) {
      fail(err.message)
    } finally {
      wait(false)
    }
  }
  return (
    <details className="tutor">
      <summary>问 AI · 结合本段追问</summary>
      <p lang="ja">「{focus.raw[0].quote}」</p>
      <small>AI 讲解仅供参考。发送本段、选区、问题与最近三轮对话。切换选区后清空，不写入学习记录。</small>
      <div aria-live="polite">
        {turns.map((turn, i) => (
          <div key={i}>
            <b>{turn.question}</b>
            <blockquote>{turn.quote}</blockquote>
            <p>{turn.answer}</p>
          </div>
        ))}
      </div>
      <form onSubmit={send}>
        {['拆解本句结构', '解释这里的活用和接续', '换个说法有什么区别？'].map((q) => (
          <button type="button" key={q} onClick={() => write(q)}>
            {q}
          </button>
        ))}
        <textarea
          aria-label="向 AI 提问"
          placeholder="例如，这里的「と」连接了哪两部分？"
          maxLength={400}
          value={draft}
          disabled={busy}
          onChange={(e) => write(e.target.value)}
        />
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy || !draft.trim()}>
          {busy ? '正在分析…' : turns.length ? '继续追问' : '发送问题'}
        </button>
      </form>
    </details>
  )
}
