import React, { useEffect, useMemo, useState } from 'react'
import { loadTeachingIndex } from './reading-pack.mjs'
import { teachingHits } from './teaching-index.mjs'
import { readingGloss } from './teaching-lexemes.mjs'
import { localLibrary } from './load-index.mjs'
import { examples as archive, exampleLabel, personalEdition } from './example-pages.mjs'
import { contextCue } from './context-cues.mjs'
import { book } from './lookup.mjs'
import { concordance, filterExamples, literalConcordance } from './reading-terms.mjs'

let pending
function readIndex() {
  if (loadTeachingIndex) return loadTeachingIndex()
  if (!localLibrary) throw Error('当前版本未载入真题')
  return fetch('/api/edition-teaching', {
    headers: { 'X-Chidoku': 'library' }, redirect: 'error', signal: AbortSignal.timeout(45000),
  }).then((r) => {
    if (!r.ok) throw Error()
    return r.json()
  })
}

export function TeachingExamples({ origin, ctx, Sentence }) {
  const [hits, update] = useState(null)
  const [attempt, retry] = useState(0)
  const key = origin.teachingKey
  useEffect(() => {
    let active = true
    update(null)
    pending ??= Promise.resolve().then(readIndex).catch((e) => { pending = null; throw e })
    pending.then((index) => {
      if (active) update(teachingHits(index, archive, key))
    }).catch(() => { if (active) update(false) })
    return () => { active = false }
  }, [key, attempt])
  if (hits === null) return <p role="status">正在查找相关词形的真题原句…</p>
  if (!hits) return <p>原句索引不可用。<button onClick={() => retry(attempt + 1)}>重试查找</button></p>
  const hint = key.startsWith('单词:') && readingGloss(key.slice(3))
  return <>
    {hint && <p className="unitPattern"><small>精读提示　</small>{hint}</p>}
    <PaperExamples key={key} {...{ ctx, Sentence, origin }} literal={origin.query}
      indexed={hits} initial={origin.examples} startOpen />
  </>
}

export function PaperExamples({ card, literal, ctx, Sentence, initial, origin, startOpen = false, indexed }) {
  const [open, setOpen] = useState(!!initial || startOpen)
  const [filters, setFilters] = useState(initial?.filters ?? {})
  const [limit, setLimit] = useState(initial?.limit ?? 5)
  const hits = useMemo(() => {
    if (!open) return null
    if (indexed) return indexed
    if (literal) return literalConcordance(literal, archive)
    const hits = concordance(card, archive)
    if (!hits || !card.meanings?.length) return hits
    return hits.map((h) => {
      const span = h.anchor.raw[0],
        text = archive.get(h.anchor.articleId).snapshot.paragraphs[span.p]
      const cue = contextCue(text, { ...span, cards: [card] })
      const meaning = cue && card.meanings.find((x) => x.key === cue.key)
      return meaning ? { ...h, clue: meaning.key, guide: meaning.meaning + ' · ' + cue.reason } : h
    })
  }, [open, card, literal, indexed])
  const clues = useMemo(
    () => card?.meanings?.filter((x) => hits?.some((h) => h.clue === x.key)) ?? [],
    [hits, card],
  )
  const { rows, units, papers } = useMemo(() => filterExamples(hits ?? [], filters), [hits, filters])
  const surfaces = useMemo(() => {
    const counts = new Map()
    for (const hit of hits ?? []) {
      const text = hit.anchor.raw[0].quote
      counts.set(text, (counts.get(text) ?? 0) + 1)
    }
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [hits])
  if (!archive.size || card?.kind === '活用') return null
  function change(key, value) {
    setFilters({ ...filters, [key]: value })
    setLimit(5)
  }
  function visit(hit) {
    ctx.jump({
      ...hit.anchor,
      readingClip: true,
      cardId: card?.id,
      markers: hit.markers,
      teaching: hit.teaching,
      examples: {
        id: card?.id ?? origin?.id, query: literal || card.title, filters, limit,
        teachingKey: indexed ? origin.teachingKey : null,
        fromNote: origin?.fromNote,
        source: origin?.source, returnTo: origin?.returnTo,
      },
    })
  }
  return (
    <section className="paperExamples">
      <button className="openExamples" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{indexed ? literal + ' · 真题用例' : literal ? '原文检索' : exampleLabel + '用例'}</span>
        {open ? '收起' : personalEdition ? '在原创材料中查找' : '在 N1、N2、N3 中查找'}
      </button>
      {open &&
        (!hits ? (
          <p>请选含有具体词形的词条。单个假名或未识别的句型暂不支持检索。</p>
        ) : (
          <>
            <div className="exampleFilters">
              {[
                ['level', '全部等级', ['N1', 'N2', 'N3']],
                ['year', '全部年份', [...new Set(hits.map((h) => h.year))]],
                [
                  'section',
                  '全部位置',
                  personalEdition ? ['正文', '题干', '选项'] : ['正文', '题干', '选项', '表格'],
                ],
              ]
                .filter(([key]) => !personalEdition || key === 'section')
                .map(([key, name, values]) => (
                  <select
                    key={key}
                    value={filters[key] ?? ''}
                    aria-label={exampleLabel + '用例 · ' + name}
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
                  aria-label={exampleLabel + '用例 · 全部词形'}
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
              {clues.length > 0 && (
                <select
                  value={filters.clue ?? ''}
                  aria-label={exampleLabel + '用例 · 义项线索'}
                  onChange={(e) => change('clue', e.target.value)}
                >
                  <option value="">全部用法线索</option>
                  {clues.map((m) => (
                    <option value={m.key} key={m.key}>
                      {m.reading} · {m.meaning}
                    </option>
                  ))}
                  <option value="unknown">缺少明确线索</option>
                </select>
              )}
            </div>
            <small role="status">
              {!personalEdition && papers + ' 场 · '}
              {units} 篇 · {rows.length} 处　{indexed ? '按教学划分归组，具体词义需看原句。' :
                literal ? '仅匹配原文中的相同写法。' : '按字面和词形检索，义项需结合原句判断。'}
            </small>
            {rows.slice(0, limit).map((hit) => {
              const { anchor, exam, location, form } = hit
              return (
                <button
                  className="exampleLine"
                  key={
                    anchor.articleId + ':' + anchor.raw[0].p + ':' + anchor.raw[0].start + ':' + anchor.raw[0].end
                  }
                  onClick={() => visit(hit)}
                  aria-label={`${exam} ${book(hit.unit).zh} ${location} ${anchor.raw[0].quote}`}
                >
                  <small>
                    {exam}　{book(hit.unit).zh}　{location} ↗
                  </small>
                  <Sentence source={anchor} />
                  {hit.guide && <small>用法线索 · {hit.guide}</small>}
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
