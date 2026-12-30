import React, { useEffect, useMemo, useRef, useState } from 'react'
import { localLibrary } from './load-index.mjs'
import { checkTokens, structureOf } from './sentence-structure.mjs'
import { personalEdition, personalLine } from './example-pages.mjs'
import { readFullLine } from './reading-pack.mjs'
import { inspect } from './lookup.mjs'
import './insights.css'

const lines = new Map()
const missing = Object.freeze({ tokens: [], status: 'unavailable' })
const waiting = Object.freeze({ tokens: [], status: 'loading' })
function loadLine(snapshot, p) {
  const { articleId, articleVersion } = snapshot
  const key = String(new URLSearchParams({ articleId, articleVersion, p }))
  if (lines.has(key)) return lines.get(key)
  const task = fetch('/api/edition-tokens?' + key, {
    headers: { 'X-Chidoku': 'library' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  })
    .then(async (r) => {
      if (!r.ok) throw Error()
      const data = await r.json()
      if (!checkTokens(data, snapshot, p)) throw Error()
      return { tokens: data.tokens, status: 'ready' }
    })
    .catch(() => {
      lines.delete(key)
      return missing
    })
  lines.set(key, task)
  if (lines.size > 64) lines.delete(lines.keys().next().value)
  return task
}
export function useLine(article, p) {
  const remote = p != null && (readFullLine || (localLibrary && article?.jlpt)) ? article : null
  const [data, setData] = useState(null)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!remote) return
    let active = true
    const request = readFullLine
      ? readFullLine(remote, p).then((tokens) => ({ tokens, status: 'ready' }), () => missing)
      : loadLine(remote.snapshot, p)
    request.then((value) => {
      if (active) setData({ remote, p, value, attempt })
    })
    return () => {
      active = false
    }
  }, [remote, p, attempt])
  const embedded = useMemo(() => {
    if (personalEdition && article?.snapshot && p != null) {
      const tokens = personalLine(article.snapshot, p)
      if (tokens) return { tokens, status: 'ready' }
    }
    return missing
  }, [article, p])
  if (!remote) return embedded
  if (data?.remote !== remote || data.p !== p || data.attempt !== attempt) return waiting
  return data.value === missing ? { ...missing, retry: () => retry((n) => n + 1) } : data.value
}

export function Cue({ cue }) {
  if (!cue) return null
  return (
    <div className="contextCue">
      <small>本句线索</small>
      <span lang="ja">
        {cue.head}
        {cue.reading ? '（' + cue.reading + '）' : ''}
      </span>
      {cue.meaning && <b>{cue.meaning}</b>}
      <div>{cue.reason}</div>
    </div>
  )
}

export function SentenceGuide({ article, focus, ctx, line, preview }) {
  const raw = focus.raw[0]
  const [page, turn] = useState(focus.syntaxPage ?? 0)
  const [current, choose] = useState(focus.syntaxPart ?? null)
  const explain = useRef(null)
  useEffect(() => {
    if (current !== null) explain.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  const sentences = useMemo(
    () => (line.status === 'ready' ? structureOf(article.snapshot.paragraphs[raw.p], raw, line.tokens) : []),
    [line, raw, article],
  )
  useEffect(() => {
    if (line.status !== 'ready') return
    if (page >= sentences.length) turn(Math.max(0, sentences.length - 1))
    if (current !== null && !sentences[page]?.parts.some((part) => part.start === current)) choose(null)
  }, [sentences, page, current, line.status])
  const sentence = sentences[page]
  const selected =
    sentence &&
    (sentence.parts.find((part) => part.start === current) ??
      sentence.main ??
      sentence.parts.find((p) => p.role) ??
      sentence.parts[0])
  const relation =
    current !== null &&
    sentence?.relations.find((r) => r.from.start === selected.start || r.to.start === selected.start)
  const neighbor = relation && (relation.from.start === selected.start ? relation.to : relation.from)
  useEffect(() => {
    if (selected)
      preview({
        focus,
        spans: [
          { ...selected, p: raw.p, className: 'syntaxSource' },
          ...(neighbor ? [{ ...neighbor, p: raw.p, className: 'syntaxBound' }] : []),
        ].sort((a, b) => a.start - b.start),
      })
  }, [focus, selected, neighbor, preview, raw.p])
  if (!sentence)
    return (
      <>
        <blockquote lang="ja">{raw.quote}</blockquote>
        {line.status === 'loading' && <small role="status">正在读取句子结构…</small>}
        {!line.retry && line.status === 'unavailable' && <small>暂无句子结构，可继续划词或收藏原句。</small>}
      </>
    )
  const { main, parts, relations, topic, subject } = sentence
  const start = topic ?? subject
  const detail = selected.note || '这个片段没有明确的句法标志，可以单独查词。'
  function lookup(part) {
    const result = inspect(article, raw.p, part.start, part.end)
    ctx.pick({ ...result, syntaxParent: { ...focus, syntaxPage: page, syntaxPart: part.start } })
  }
  function go(i) {
    turn(i)
    choose(null)
  }
  const explanation = (
    <div className="syntaxExplain" ref={explain} aria-live="polite">
      <small>
        {current === null && main
          ? start
            ? topic
              ? '话题与句尾'
              : '主语候选与句尾'
            : '先看句尾'
          : selected.role || '片段'}
      </small>{' '}
      {current === null && start && main && (
        <>
          <button className="syntaxSubject" lang="ja" title={start.role} onClick={() => choose(start.start)}>
            {start.quote}
          </button>{' '}
          …{' '}
        </>
      )}
      <b lang="ja">{relation ? relation.from.quote : selected.quote}</b>
      {relation && (
        <>
          {' → '}
          <b lang="ja">{relation.to.quote}</b>
        </>
      )}
      <p>{detail}</p>
      {(raw.start !== selected.start || raw.end !== selected.end) && (
        <button onClick={() => lookup(selected)}>精读这部分</button>
      )}
    </div>
  )
  return (
    <section className="syntax" aria-label="句子结构">
      <div className="syntaxTop">
        <h3>句子结构</h3>
        {sentences.length > 1 ? (
          <div className="syntaxNav">
            <button aria-label="上一句" disabled={page === 0} onClick={() => go(page - 1)}>
              ‹
            </button>
            <small aria-live="polite">
              {page + 1} / {sentences.length}
            </small>
            <button aria-label="下一句" disabled={page === sentences.length - 1} onClick={() => go(page + 1)}>
              ›
            </button>
          </div>
        ) : (
          <small>自动分析 · 供参考</small>
        )}
      </div>
      {!main && <small>未找到明确的句尾谓语。可点选下方片段。</small>}
      {explanation}
      <div className="syntaxLine" lang="ja">
        {parts.map((part) => {
          if (!part.role && /^[\s\p{P}]+$/u.test(part.quote))
            return <span key={part.start}>{part.quote}</span>
          const on = part.start >= selected.start && part.end <= selected.end
          const related = neighbor && part.start === neighbor.start
          const split = part.marker?.start - part.start
          return (
            <button
              type="button"
              key={part.start}
              className={related ? 'syntaxTarget' : ''}
              aria-pressed={on}
              onClick={() => choose(part.start)}
            >
              <span>
                {part.marker ? (
                  <>
                    {part.quote.slice(0, split)}
                    <u>{part.marker.quote}</u>
                  </>
                ) : (
                  part.quote
                )}
              </span>
              {part.role && <small lang="zh">{part.role}</small>}
            </button>
          )
        })}
      </div>
      {current !== null && main && (
        <button className="toTail" onClick={() => choose(null)}>
          回看句尾 · {main.quote}
        </button>
      )}
      {relations.length > 0 && (
        <div className="syntaxLinks">
          {relations.map(({ from, to, kind }) => (
            <button key={from.start} onClick={() => choose(from.start)}>
              <span lang="ja">{from.quote}</span> <small>{kind}</small> <span lang="ja">{to.quote}</span>
            </button>
          ))}
        </div>
      )}
      {sentences.length > 1 && <small>自动分析 · 点片段看依据。收藏仍保留完整选区。</small>}
    </section>
  )
}
