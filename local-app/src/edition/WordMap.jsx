import React, { useState, useMemo, useRef, useEffect } from 'react'
import { neighborhood } from './neighbors.mjs'
import { relationGroup, corpusLinks, compareExamples, edgeEvidence } from './graph-examples.mjs'
import { examples as archive, exampleLabel, personalEdition } from './example-pages.mjs'
import './word-map.css'

function sourceLabel(card) {
  if (card.reason) return '待核'
  if (card.id.startsWith('db:')) return card.refs?.length ? '词典·原句' : '词典'
  if (card.id.startsWith('sample:')) return '篇内标注'
  if (card.refs?.length) return '原句'
  return '待补证据'
}
function Comparisons({ card, edge, Sentence, visit, initial }) {
  const [level, filter] = useState(initial?.level ?? '')
  const [step, turn] = useState(initial?.step ?? 0)
  const rows = useMemo(() => compareExamples(card, edge, archive, level), [card, edge, level])
  const length = Math.max(rows[0].length, rows[1].length)
  return (
    <section aria-label={exampleLabel + '对照'} className="pairRead">
      <div className="pairTools">
        {!personalEdition && (
          <select
            value={level}
            aria-label="对照等级"
            onChange={(e) => {
              filter(e.target.value)
              turn(0)
            }}
          >
            <option value="">全部等级</option>
            <option>N1</option>
            <option>N2</option>
            <option>N3</option>
          </select>
        )}
        {length > 1 && (
          <button onClick={() => turn((step + 1) % length)}>{edge.pairs ? '换一句' : '换一组'}</button>
        )}
      </div>
      <small>
        {edge.pairs ? '同一句中的两处词形，分别点开精读。' : '按词形对照，具体含义请回原句核对。'}
      </small>
      {[card, edge.card].map((side, i) => {
        const list = rows[i],
          n = list.length ? step % list.length : 0,
          h = list[n]
        return (
          <div key={side.id}>
            <div className="pairHead">
              <b lang="ja">{side.title}</b>
              <small>{list.length ? n + 1 + ' / ' + list.length : ''}</small>
            </div>
            {h ? (
              <button className="pairExample" onClick={() => visit(h, side, { level, step })}>
                <small>
                  {h.exam}　{h.location} ↗
                </small>
                <Sentence source={h.anchor} />
              </button>
            ) : (
              <p>当前范围暂无可单独对照的词形。</p>
            )}
          </div>
        )
      })}
    </section>
  )
}
export function WordMap({ card, index, select, Sentence, ctx, initial }) {
  const saved = initial?.graph
  const graph = useRef(null)
  const [filter, change] = useState(saved?.filter ?? '全部')
  const [chosen, choose] = useState(saved?.chosen ?? null)
  const [compare, toggle] = useState(!!saved)
  const [page, turn] = useState(saved?.page ?? 0)
  const [over, set] = useState(null)
  const links = useMemo(() => neighborhood(index)(card).filter((edge) => edgeEvidence(edge).stable), [card, index])
  const groups = [...new Set(links.map((l) => relationGroup(l.type)))]
  const available = archive.size > 0 && card.kind !== '活用'
  const together = filter === '真题同句'
  const [result, store] = useState(null)
  const found = result?.card === card && result.index === index ? result.links : null
  useEffect(() => {
    if (!together || found) return
    const controller = new AbortController()
    corpusLinks(card, index, archive, controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) store({ index, card, links: items })
      })
      .catch(() => {
        if (!controller.signal.aborted) store({ index, card, links: [], failed: true })
      })
    return () => controller.abort()
  }, [together, card, index, found])
  const list = together
    ? (found ?? [])
    : filter === '全部'
      ? links
      : links.filter((l) => relationGroup(l.type) === filter)
  const pages = Math.ceil(list.length / 4)
  const visible = list.slice(page * 4, page * 4 + 4)
  const current = list.find((x) => x.card.id === chosen) ?? visible[0]
  const focus = compare ? current : (visible[over] ?? current)
  const slots = visible.length === 1 ? [3] : visible.length === 2 ? [0, 3] : [0, 3, 1, 2]
  useEffect(() => {
    if (!saved || !current) return
    const id = requestAnimationFrame(() =>
      graph.current?.querySelector('.pairRead')?.scrollIntoView({ block: 'center' }),
    )
    return () => cancelAnimationFrame(id)
  }, [saved, card, !!current])
  if (!links.length && !available) return null
  function reset(type, p = 0) {
    if (result?.failed) store(null)
    set(null)
    turn(p)
    choose(null)
    change(type)
    toggle(type === '真题同句')
  }
  function visit(hit, side, state) {
    ctx.jump({
      ...hit.anchor,
      readingClip: true,
      cardId: side.id,
      markers: hit.markers,
      graphOrigin: {
        id: card.id,
        query: card.title,
        source: initial?.source,
        returnTo: initial?.returnTo,
        cue: initial?.cue,
        graph: { filter, chosen: current.card.id, page, ...state },
      },
    })
  }
  function node(x, i) {
    const { card: c, type, note } = x
    const evidence = edgeEvidence(x)
    return (
      <button
        type="button"
        key={c.id}
        data-slot={slots[i]}
        className={focus === x ? 'mapFocus' : ''}
        onClick={() => select(c.id)}
        onFocus={() => set(i)}
        onBlur={() => set(null)}
        onMouseEnter={() => set(i)}
        onMouseLeave={() => set(null)}
        title={[c.title, note, evidence.label].filter(Boolean).join(' · ')}
      >
        <small>{x.pairs ? exampleLabel + '同句' : type}</small>
        <b lang="ja">{c.title}</b>
        <em>{x.pairs ? x.pairs.length + ' 句 · ' + evidence.label : evidence.label + ' · ' + sourceLabel(c)}</em>
      </button>
    )
  }
  return (
    <section ref={graph} className="wordMap" aria-label="词条关联">
      <div className="mapTools">
        <strong>词条关联</strong>
        {groups.length > 1 && !together && (
          <select
            value={together ? '全部' : filter}
            onChange={(e) => reset(e.target.value)}
            aria-label="关系类型"
          >
            {['全部', ...groups].map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
        {available && (
          <button
            className="findTogether"
            aria-pressed={together}
            onClick={() => reset(together ? '全部' : '真题同句')}
          >
            {together ? '返回词条关联' : personalEdition ? '找篇内同句词' : '找真题同句词'}
          </button>
        )}
      </div>
      {focus ? (
        <>
          <div className="localWeb" data-count={visible.length}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {visible.map((x, i) => {
                const slot = slots[i],
                  left = slot % 2 === 0,
                  top = slot < 2
                return (
                  <path
                    key={slot}
                    className={x === focus ? 'lit' : ''}
                    d={'M50 50 Q ' + (left ? 21 : 79) + ' 50 ' + (left ? 21 : 79) + ' ' + (top ? 17 : 83)}
                  />
                )
              })}
            </svg>
            <strong lang="ja">{card.title}</strong>
            {visible.map(node)}
          </div>
          {pages > 1 && (
            <div className="mapPagination">
              <button aria-label="上组关联" disabled={page === 0} onClick={() => reset(filter, page - 1)}>
                ‹
              </button>
              <small>
                {page + 1} / {pages}　共 {list.length} 个
              </small>
              <button
                aria-label="下组关联"
                disabled={page + 1 === pages}
                onClick={() => reset(filter, page + 1)}
              >
                ›
              </button>
            </div>
          )}
          <div className="linkCaption">
            {!focus.note?.includes(' → ') && <b lang="ja">{focus.card.title}　</b>}
            {focus.note || focus.card.senses?.[0] || focus.card.reads?.[0] || focus.type}
          </div>
          {available && (
            <div className="pairPick">
              <select
                aria-label="对照词条"
                value={current.card.id}
                onChange={(e) => {
                  const id = e.target.value
                  choose(id)
                  turn(Math.floor(list.findIndex((x) => x.card.id === id) / 4))
                  toggle(true)
                  set(null)
                }}
              >
                {list.map((x) => (
                  <option key={x.card.id} value={x.card.id}>
                    {x.pairs ? exampleLabel + '同句' : x.type} · {x.card.title}
                  </option>
                ))}
              </select>
              <button aria-expanded={compare} onClick={() => toggle(!compare)}>
                {compare ? '收起对照' : exampleLabel + '对照'}
              </button>
            </div>
          )}
          {available && compare && (
            <Comparisons
              key={filter + current.card.id}
              {...{ card, Sentence, visit }}
              edge={current}
              initial={saved?.chosen === current.card.id ? saved : null}
            />
          )}
        </>
      ) : (
        <p role="status">
          {!together
            ? '暂无已整理的关联。可在原文里找一起出现的词。'
            : !found
              ? '正在本机检索同句词…'
              : result?.failed
                ? '检索失败，请重试。'
                : '没有找到可分开定位的同句词。'}
        </p>
      )}
    </section>
  )
}
