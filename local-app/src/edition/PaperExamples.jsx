import React, { useMemo, useState } from 'react'
import { archive } from './jlpt.mjs'
import { book } from './lookup.mjs'
import { concordance, filterExamples } from './reading-terms.mjs'

export function PaperExamples({ card, ctx, Sentence, initial, origin }) {
  const [open, setOpen] = useState(!!initial)
  const [filters, setFilters] = useState(initial?.filters ?? {})
  const [limit, setLimit] = useState(initial?.limit ?? 5)
  const hits = useMemo(() => (open ? concordance(card, archive) : null), [open, card])
  const { rows, units, papers } = useMemo(() => filterExamples(hits ?? [], filters), [hits, filters])
  const surfaces = useMemo(() => {
    const counts = new Map()
    for (const hit of hits ?? []) {
      const text = hit.anchor.raw[0].quote
      counts.set(text, (counts.get(text) ?? 0) + 1)
    }
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [hits])
  if (!archive.size || card.kind === '活用') return null
  function change(key, value) {
    setFilters({ ...filters, [key]: value })
    setLimit(5)
  }
  function visit(hit) {
    ctx.jump({
      ...hit.anchor,
      readingClip: true,
      cardId: card.id,
      markers: hit.markers,
      examples: { id: card.id, query: card.title, filters, limit, source: origin?.source },
    })
  }
  return (
    <section className="paperExamples">
      <button className="openExamples" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>真题用例</span>
        {open ? '收起' : '在 N1、N2 中查找'}
      </button>
      {open &&
        (!hits ? (
          <p>请选含有具体词形的词条。单个假名或未识别的句型暂不支持检索。</p>
        ) : (
          <>
            <div className="exampleFilters">
              {[
                ['level', '全部等级', ['N1', 'N2']],
                ['year', '全部年份', [...new Set(hits.map((h) => h.year))]],
                ['section', '全部位置', ['正文', '题干', '选项', '表格']],
              ].map(([key, name, values]) => (
                <select
                  key={key}
                  value={filters[key] ?? ''}
                  aria-label={'真题用例 · ' + name}
                  onChange={(e) => change(key, e.target.value)}
                >
                  <option value="">{name}</option>
                  {values.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              ))}
              {surfaces.length > 1 && (
                <select
                  value={filters.surface ?? ''}
                  aria-label="真题用例 · 全部词形"
                  onChange={(e) => change('surface', e.target.value)}
                >
                  <option value="">全部词形</option>
                  {surfaces.map(([text, count]) => (
                    <option key={text} value={text}>
                      {text} · {count}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <small role="status">
              {papers} 场 · {units} 篇 · {rows.length} 处　按字面和词形检索，义项需结合原句判断。
            </small>
            {rows.slice(0, limit).map((hit) => {
              const { anchor, exam, location, form } = hit
              return (
                <button
                  className="exampleLine"
                  key={anchor.articleId + ':' + anchor.raw[0].p + ':' + anchor.raw[0].start}
                  onClick={() => visit(hit)}
                >
                  <small>
                    {exam}　{book(hit.unit).zh}　{location} ↗
                  </small>
                  <Sentence source={anchor} />
                  {form && <small>{form}</small>}
                </button>
              )
            })}
            {!rows.length && (
              <p>
                {hits.length ? '当前范围没有匹配项，试试放宽筛选。' : '已载入的阅读材料中未找到这个词形。'}
              </p>
            )}
            {rows.length > limit && (
              <button onClick={() => setLimit(limit + 5)}>再看 {Math.min(5, rows.length - limit)} 处</button>
            )}
          </>
        ))}
    </section>
  )
}
