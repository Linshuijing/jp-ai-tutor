import React from 'react'

// One real tab per cell boundary keeps browser Range offsets identical to the saved row.
export function Cells({ text, render }) {
  let start = 0
  const cells = text.split('\t')
  return cells.map((cell, i) => {
    const end = start + cell.length
    const content = render(start, end)
    start = end + 1
    return (
      <span role="cell" key={i} className="jlptCell">
        {content}
        {i < cells.length - 1 ? '\t' : ''}
      </span>
    )
  })
}

export function PassageRows({ lines, layout, children }) {
  const rows = []
  for (let p = 0; p < lines.length; ) {
    const meta = layout?.[p]
    if (!meta?.columns) {
      rows.push(children(lines[p], p))
      p++
      continue
    }
    const group = []
    while (p < lines.length && layout[p].p === meta.p) {
      group.push(children(lines[p], p))
      p++
    }
    rows.push(
      <div
        role="table"
        tabIndex={0}
        aria-label="原卷表格"
        className="jlptGrid"
        style={{ '--columns': meta.columns }}
        key={'table-' + meta.p}
      >
        {group}
      </div>,
    )
  }
  return rows
}
