import React, { useEffect, useState } from 'react'
import { addMark, chunks, fields, markAnchor, markFor } from './exam-marks.mjs'

import { Cells } from './Table.jsx'

export function ExamText({ field, text, marks, table }) {
  const selected = marks.filter((m) => m.field === field)
  function render(start, end) {
    const spans = selected
      .filter((m) => m.start < end && m.end > start)
      .map((m) => ({ start: Math.max(0, m.start - start), end: Math.min(m.end, end) - start }))
    let offset = start
    return chunks(text.slice(start, end), spans).map((c) => {
      const pos = offset
      offset += c.text.length
      return c.marked ? (
        <mark key={pos} data-start={pos}>
          {c.text}
        </mark>
      ) : (
        c.text
      )
    })
  }
  return (
    <span data-exam={field} style={table ? { display: 'contents' } : undefined}>
      {table ? <Cells text={text} render={render} /> : render(0, text.length)}
    </span>
  )
}
function selectedMark(paper) {
  const s = window.getSelection()
  if (!s?.rangeCount || s.isCollapsed) return null
  const r = s.getRangeAt(0)
  const el = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer
  const line = el.closest('[data-exam]')
  if (!line) return null
  if (!line.contains(r.endContainer)) throw Error('请在单个段落、题干或选项内划选')
  const pre = document.createRange()
  pre.selectNodeContents(line)
  pre.setEnd(r.startContainer, r.startOffset)
  const start = pre.toString().length
  return markFor(paper, line.dataset.exam, start, start + r.toString().length)
}

export function ExamMarks({ paper, marks, done, update, ctx }) {
  const [selection, set] = useState(null)
  const [warning, warn] = useState('')
  useEffect(() => {
    if (done) return
    function sync() {
      try {
        set(selectedMark(paper))
        warn('')
      } catch (e) {
        set(null)
        warn(e.message)
      }
    }
    document.addEventListener('selectionchange', sync)
    return () => document.removeEventListener('selectionchange', sync)
  }, [paper, done])
  const rows = fields(paper)
  function locate(m) {
    const line = document.querySelector('[data-exam="' + m.field + '"]')
    line?.scrollIntoView({ block: 'center' })
    const match = line?.querySelector('mark[data-start="' + m.start + '"]')
    if (match) {
      match.scrollIntoView({ block: 'center', inline: 'nearest' })
      match.tabIndex = -1
      match.focus({ preventScroll: true })
    }
  }
  function study(m) {
    try {
      const a = markAnchor(paper, m)
      if (a) ctx.jump(a)
      else ctx.learn({ query: m.quote })
    } catch (e) {
      warn(e.message)
    }
  }
  return (
    <div className="examMarks">
      {!done && selection && (
        <button
          className="primary selected"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            const next = addMark(paper, marks, selection)
            if (next === marks || update({ marks: next })) {
              window.getSelection()?.removeAllRanges()
              set(null)
              ctx.say(next === marks ? '已标记过这段文字' : '已存为考后复盘标记')
            }
          }}
        >
          标记存疑 · {selection.quote.slice(0, 14)}
          {selection.quote.length > 14 ? '…' : ''}
        </button>
      )}
      {warning && <p role="alert">{warning}</p>}
      <details open={done && marks.length > 0}>
        <summary>
          {done ? '词句复盘' : '存疑词句'} · {marks.length} 处
          {!done && !marks.length ? '　划选正文、题干或选项即可标记' : ''}
        </summary>
        {!marks.length && <p>本次还没有词句标记。</p>}
        {marks.map((m, i) => (
          <div className="examMark" key={m.field + ':' + m.start + ':' + m.end}>
            <button onClick={() => locate(m)}>
              <small>{rows.find((r) => r.field === m.field).label}</small>
              <span lang="ja">{m.quote}</span>
            </button>
            {done ? (
              <button onClick={() => study(m)}>{paper.source ? '精读原句' : '查知识库'}</button>
            ) : (
              <button onClick={() => update({ marks: marks.filter((_, j) => i !== j) })}>取消标记</button>
            )}
          </div>
        ))}
      </details>
    </div>
  )
}
