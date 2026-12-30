import React, { useState } from 'react'
import { Collect } from './Notebook.jsx'
import { readingSelection } from './reading-guide.mjs'
import { teachingNote, teachingSource } from './teaching-units.mjs'
import { teachingKey } from './teaching-index.mjs'

const keyOf = (item) => item.category === '单词' ? 'word' : item.title
const labelOf = (item) => item.category === '单词' ? '整词' : item.category
const idOf = (item) => [item.start, item.end, keyOf(item)].join('-')

function UnitLine({ ctx, article, focus, teaching }) {
  const [basic, toggle] = useState(false)
  const raw = focus.raw[0]
  const text = article.snapshot.paragraphs[raw.p]
  const inside = (s) => s.end > raw.start && s.start < raw.end
  const units = teaching.units.filter(inside)
  const parts = basic ? units.flatMap((u) => u.tokens) : units
  const patterns = teaching.patterns.filter((s) => s.start >= raw.start && s.end <= raw.end)
  function open(hit, layer) {
    const next = readingSelection(article, raw.p, hit.start, hit.end)
    ctx.pick({ ...next, teaching: layer, unitParent: focus, examples: focus.examples })
  }
  return (
    <section className="unitLine" aria-label="逐词精读">
      <div className="unitSwitch">
        <button aria-pressed={!basic} onClick={() => toggle(false)}>按整词读</button>
        <button aria-pressed={basic} onClick={() => toggle(true)}>看基础分词</button>
      </div>
      <div className="unitRun" lang="ja">
        {parts.map((u) => {
          const value = text.slice(Math.max(u.start, raw.start), Math.min(u.end, raw.end))
          if (u.boundary || u.pos === '記号' || u.start < raw.start || u.end > raw.end)
            return <span key={u.start}>{value}</span>
          return <button key={u.start} className={u.teaching ? 'join' : undefined}
            title={u.lemma || u.base} onClick={() => open(u, 'word')}>{value}</button>
        })}
      </div>
      {!!patterns.length && <div className="unitChoices">
        {patterns.map((hit) => <button key={idOf(hit)} onClick={() => open(hit, hit.title)}>
          <small>{hit.category}</small><span lang="ja">{hit.quote}</span>
        </button>)}
      </div>}
    </section>
  )
}

function WordBody({ item, visit }) {
  const { compound, steps, roles, kana, suru, tokens } = item
  return <>
    {item.ambiguous ? <div className="unitParts">
      <button onClick={() => visit('行く')}>行く · 前往 ↗</button>
      <button onClick={() => visit('行う')}>行う · 进行 ↗</button>
      <small>两种原形都能变成这个写法，需结合前文辨别。</small>
    </div> : kana && <div className="unitKana tokenHint" lang="ja"><b>{kana}</b> <small>原文读音</small></div>}
    {!item.ambiguous && !item.isolated && steps.length > 1 && <ol className="unitSteps" lang="ja" aria-label="活用过程">
      {steps.map((step, i) => <li key={i}>{step}</li>)}
    </ol>}
    {item.meaning && !item.isolated && <p className="unitPattern"><small>精读提示　</small>{item.meaning}</p>}
    {item.isolated && (!item.voice || item.paper) && <p className="unitRoles">{item.meaning}</p>}
    {roles.length > 0 && <p className="unitRoles">{roles.join(' · ')}</p>}
    {compound && <div className="unitParts">
      <small>{item.pendingCompound ? '复合候选 · 待核' : ['复合动词', item.verbInfo?.group].filter(Boolean).join(' · ')}</small>
      <button lang="ja" onClick={() => visit(compound[0])}>{compound[0]} ↗</button>
      <span>＋</span>
      <button lang="ja" onClick={() => visit(compound[1])}>{compound[1]} ↗</button>
      <small>前项用「{compound[2]}」接后项</small>
    </div>}
    {suru && <small>サ变动词 · {tokens[0].quote} ＋ する</small>}
    {tokens.length > 1 && (
      <details className="unitAnalysis">
        <summary>查看基础分词 · {tokens.length} 段</summary>
        {tokens.map((t) => <div key={t.start}>
          <b lang="ja">{t.quote}</b>
          <span lang="ja">{t.base}</span>
          <small>{[t.pos, t.form].filter(Boolean).join(' · ')}</small>
        </div>)}
      </details>
    )}
  </>
}

export function Teaching({ ctx, article, focus, lookup }) {
  if (!lookup.teaching) return null
  if (focus.paragraphGuide && !focus.teaching)
    return <UnitLine {...{ ctx, article, focus }} teaching={lookup.teaching} />
  const { main, unit, patterns } = lookup.match || {}
  if (!main) return null
  const raw = focus.raw[0]
  const choices = [unit, ...patterns].filter(Boolean)
  const source = teachingSource(article.snapshot, raw.p, main, raw)
  function visit(query) {
    const head = query === main.title
    const term = head && main.category === '单词' &&
      lookup.words.find((h) => h.start === main.start && h.end === main.end)
    const cards = term ? term.cards.filter((c) => c.title === query) : []
    ctx.learn({ query, source: head ? source : undefined, id: cards.length === 1 ? cards[0].id : undefined,
      teachingKey: head ? teachingKey(main) : main.compound ? '单词:' + query : null,
      returnTo: { ...source, teaching: keyOf(main) } })
  }
  const word = main.category === '单词'
  const note = teachingNote(article.snapshot, raw.p, main, raw)
  const hasMatch = word && lookup.words.some((h) => h.start === main.start && h.end === main.end)
  return (
    <section className="teaching" aria-label="分层精读">
      {choices.length > 1 && <div className="unitChoices">
        {choices.map((hit) => <button key={idOf(hit)} aria-pressed={hit === main}
          onClick={() => ctx.pick({ ...focus, teaching: keyOf(hit) })}>
          <small>{labelOf(hit)}</small><span lang="ja">{hit.ambiguous ? hit.quote : hit.title}</span>
        </button>)}
      </div>}
      <div className="unitHeading">
        <small>{word ? main.label || main.pos : main.category}</small>
        <h2 className={word ? 'tokenHeading' : undefined} lang="ja">{main.quote}</h2>
      </div>
      {word ? <WordBody item={main} visit={visit} /> : <>
        <b className="unitPattern" lang="ja">{main.title}</b>
        <p>{main.meaning}</p>
      </>}
      {word && !main.teaching && main.quote !== raw.quote && <div className="tokenHint">
        <button onClick={() => ctx.pick({ ...readingSelection(article, raw.p, main.start, main.end),
          teaching: 'word', examples: focus.examples, unitParent: focus.unitParent,
        })}>选中完整词「{main.quote}」</button>
      </div>}
      <div className="unitActions">
        {!main.ambiguous && !main.isolated && <button onClick={() => visit(main.title)}>查知识库 · {main.title} ↗</button>}
        {main.isolated && <small>按原文片段保存，附上本句提示。</small>}
        {raw.quote !== main.quote && main.start <= raw.start && main.end >= raw.end &&
          <small>由「{raw.quote}」补全</small>}
      </div>
      {hasMatch ? <details className="unitAnalysis">
        <summary>只记词形，暂不选释义</summary>
        <Collect ctx={ctx} item={note} key={note.id} />
      </details> : <Collect ctx={ctx} item={note} key={note.id} />}
    </section>
  )
}
