import React, { useState } from 'react'
import { neighborhood } from './neighbors.mjs'
import './word-map.css'

function sourceLabel(card) {
  if (card.reason) return '待核'
  if (card.id.startsWith('db:')) return card.refs?.length ? '词典·原句' : '词典'
  if (card.id.startsWith('sample:')) return '篇内标注'
  if (card.refs?.length) return '原句'
  return '待补证据'
}

export function WordMap({ card, index, select }) {
  const links = neighborhood(index)(card)
  const [over, set] = useState(null)
  if (!links.length) return null
  const visible = links.slice(0, 4)
  const focus = visible[over] ?? visible[0]
  const slots = visible.length === 1 ? [3] : visible.length === 2 ? [0, 3] : [0, 3, 1, 2]
  function node(x, i) {
    const { card: c, type, note } = x
    return (
      <button
        type="button"
        key={c.id}
        data-slot={slots[i]}
        onClick={() => select(c.id)}
        onFocus={() => set(i)}
        onBlur={() => set(null)}
        onMouseEnter={() => set(i)}
        onMouseLeave={() => set(null)}
        title={[c.title, note].filter(Boolean).join(' · ')}
      >
        <small>{type}</small>
        <b lang="ja">{c.title}</b>
        <em>{sourceLabel(c)}</em>
      </button>
    )
  }
  return (
    <section className="wordMap" aria-label="词条关联">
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
      <div className="linkCaption">
        {focus.note?.includes(' → ') ? (
          focus.note
        ) : (
          <>
            <b lang="ja">{focus.card.title}</b>　
            {focus.note || focus.card.senses?.[0] || focus.card.reads?.[0] || focus.type}
          </>
        )}
      </div>
      {links.length > 4 && (
        <details>
          <summary>其余关联 · {links.length - 4}</summary>
          <div>{links.slice(4).map((x) => node(x, -1))}</div>
        </details>
      )}
    </section>
  )
}
