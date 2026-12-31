import { buildFamilies } from './families.mjs'
import { WordMap } from './WordMap.jsx'
import { neighborhood } from './neighbors.mjs'
import { Compare, AuditBar } from './KnowledgeCompare.jsx'
import { classify } from './taxonomy.mjs'
import React, { useState, useEffect, useMemo, useDeferredValue } from 'react'
import {
  core,
  filters,
  wordClasses,
  findCards,
  forms,
  nearby,
  contextNote,
  groupHeads,
  heading,
  normalize,
} from './catalog.mjs'
import { alignWord, readingTerms, sourceOf, formGuide, searchableQuote } from './reading-terms.mjs'
import { segmentLine, teachingAt } from './teaching-units.mjs'
import { examples as archive, personalEdition } from './example-pages.mjs'
import { passages } from './jlpt.mjs'
import { fullEdition } from './reading-pack.mjs'
import { Cue, useLine } from './ReadingInsights.jsx'
import { contextCue, rankedGroups, rankedSenses } from './context-cues.mjs'
import { PaperExamples, TeachingExamples } from './PaperExamples.jsx'
import { linkedNotes, mentions } from './note-routing.mjs'
import { Collect } from './Notebook.jsx'
import { fromCard, senseOptions } from './notebook.mjs'
import { book, hints, usage } from './lookup.mjs'
import { tutorAllowed } from './tutor.mjs'
import './library.css'

import { loadIndex, localLibrary } from './load-index.mjs'
function origin(c) {
  return c.id.startsWith('db:')
    ? '本地词典'
    : c.id.startsWith('sample:')
      ? 'N2 篇内标注'
      : c.id.startsWith('text:') || c.id.startsWith('part:')
        ? '文章原句'
        : '篇内用法'
}
function evidenceLabel(c) {
  if (c.reason) return '来源待核'
  if (c.id.startsWith('db:')) return c.refs?.length ? '词典 + 原句' : '词典条目'
  if (c.refs?.length) return '有原句坐标'
  return '待补证据'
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

function Connections({ record: r, query, compact = false }) {
  if (!r) return null
  return (
    <section className="connections">
      <div className="traits">
        {[...r.tags]
          .filter((t) => !compact || !/待定|来源待核|有分类建议|候选|无独立释义/.test(t))
          .map((t) => (
            <span key={t}>{t}</span>
          ))}
      </div>
      {r.functions.length > 0 && <small>语法功能按形式和释义推荐，待核对。</small>}
      {!!r.suggestions?.length && <p>同形同读记录建议 · {r.suggestions.join('、')}（待核对）</p>}
      {r.frames.map((f) => (
        <div key={f.phrase} className="comparison">
          <b>{f.phrase}</b>　{f.meaning}
          {f.others.map((w) => (
            <button key={w} onClick={() => query(w)}>
              {w}
            </button>
          ))}
        </div>
      ))}
      {r.parts
        .filter((x) => !compact || !x.sure)
        .map(({ a, b, stem, sure }) => (
          <div className="decompose" key={a + b}>
            <small>{sure ? '复合动词 · 前项连用形 + 后项' : '可能的构词方式 · 未核实'}</small>
            <div>
              <button onClick={() => query(a)}>
                {a} → {stem}
              </button>{' '}
              ＋ <button onClick={() => query(b)}>{b}</button>
            </div>
          </div>
        ))}
      {!compact && r.relations.length > 0 && (
        <div className="related">
          {r.relations.map((x) => (
            <button key={x.type + x.title} onClick={() => query(x.title)}>
              {x.type} · {x.title}
            </button>
          ))}
        </div>
      )}
      {r.loans.map((x, i) => (
        <p key={i}>
          {x.origin}　{x.rule}
        </p>
      ))}
      {r.groups.map((g) => (
        <details key={g.id}>
          <summary>{g.title}</summary>
          <small>203 词汇带背 · 按词形与读音关联</small>
          <p>{g.contrast}</p>
          {g.members.map((m, i) => (
            <div className="comparison" key={i}>
              <button onClick={() => query(m.title)}>
                {m.title}　{m.reading}
              </button>{' '}
              {m.pos}　{m.usage}
              <div lang="ja">{m.example}</div>
            </div>
          ))}
          <p>{g.tip}</p>
        </details>
      ))}
      {!compact && !!r.sounds.length && (
        <details>
          <summary>有相同读音的词 · {r.sounds.length}</summary>
          {r.sounds.map((t) => (
            <button key={t} onClick={() => query(t)}>
              {t}
            </button>
          ))}
        </details>
      )}
    </section>
  )
}
function SensePicker({ card, ctx, sources = [], cue }) {
  const options = senseOptions(card)
  if (!options.length) return <Collect ctx={ctx} item={{ ...fromCard(card), sources }} />
  return (
    <details className="sensePicker" open={options.length === 1 || !!card.meanings}>
      <summary>选择要收藏的释义 · {options.length}</summary>
      {rankedSenses(options, cue).map(({ item: n, suggested }, i) => (
        <div key={n.id} className="comparison">
          <b>
            {suggested ? <span className="likely">本句可考虑</span> : (i + 1) + '. '}{n.meaning}
          </b>{' '}
          <small>
            {n.reading}　{n.pos}
          </small>
          {n.text && <p>{n.text}</p>}
          <Collect ctx={ctx} item={{ ...n, sources }} />
        </div>
      ))}
      {options.length > 1 && (
        <details>
          <summary>收藏整个词条</summary>
          <Collect ctx={ctx} item={{ ...fromCard(card), sources }} />
        </details>
      )}
    </details>
  )
}
function Card({ card, ctx, Sentence, select, query, index, families, solo, initial, term }) {
  const source = initial?.source
  const passage = source && book(source.articleId)
  const extent = source?.expanded?.[0]
  const line = useLine(passage, extent?.p)
  const cue = extent && passage?.snapshot.articleVersion === source.articleVersion &&
    contextCue(passage.snapshot.paragraphs[extent.p], { ...extent, cards: [card] }, line.tokens)
  const form = formGuide(card, extent?.quote ?? term.trim())
  const saved = linkedNotes(ctx.notes, card)
  const backlinks = useMemo(
    () => mentions(ctx.notes, card.title).filter((n) => !saved.includes(n)),
    [ctx.notes, card],
  )
  const peers = useMemo(
    () => index.filter((x) => x.card.id !== card.id && heading(x.card) === heading(card)),
    [index, card],
  )
  return (
    <>
      <div className="cardMeta">
        <small>{origin(card)}　/　{card.kind}　{card.levels?.join('、')}</small>
        <span className={card.reason ? 'sourceBadge pending' : 'sourceBadge'}>{evidenceLabel(card)}</span>
      </div>
      <h2 lang="ja">{card.title}</h2>
      <div className="kana">
        {card.reads?.join(' · ')} {card.acc?.join(' ')}
      </div>
      <p>{learnerLabels(card, index)}</p>
      <Cue cue={cue || initial?.cue} />
      {form && (
        <div className="formGuide">
          <span lang="ja">{form.path.join(' → ')}</span>
          {form.note && <small>{form.note}</small>}
        </div>
      )}
      {card.reason && <p className="pending">待核对 · {card.reason}</p>}
      {card.meanings?.length ? null : card.patterns?.length ? (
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
      {!!saved.length && (
        <section className="noteRouting">
          <h3>我的关联笔记 · {saved.length}</h3>
          {saved.map((n) => (
            <button key={n.id} onClick={() => ctx.openNote(n.id)}>
              {n.title}　{(n.meaning || n.text || n.category).slice(0, 50)} ↗
            </button>
          ))}
        </section>
      )}
      {backlinks.length > 0 && (
        <section className="noteRouting">
          <h3>笔记中提到这个词头</h3>
          {backlinks.map((n) => (
            <button key={n.id} onClick={() => ctx.openNote(n.id)}>
              {n.title}　↗
            </button>
          ))}
        </section>
      )}
      {!initial?.teachingKey && <PaperExamples key={card.id} {...{ ctx, card, Sentence }} initial={initial?.examples} origin={initial} />}
      <Compare review={families.byId.get(card.id)} record={classify(index).get(card.id)} card={card} />
      {!solo && <WordMap {...{ card, index, select, initial, Sentence, ctx }} />}
      <Connections compact record={classify(index).get(card.id)} query={query} />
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
      {initial?.source && <p className="attachedQuote">收藏将附上本句　<Sentence source={initial.source} /></p>}
      <SensePicker card={card} ctx={ctx} cue={cue || initial?.cue} sources={initial?.source ? [initial.source] : []} />
      {!!peers.length && (
        <div className="related">
          <small>同一词头下的其他释义与原句</small>
          {peers.map(({ card: c }) => (
            <button key={c.id} onClick={() => select(c.id)}>
              {origin(c)} · {c.pos?.join(' / ') || c.kind} {c.reads?.[0]} {c.senses?.[0] || c.title} ↗
            </button>
          ))}
        </div>
      )}
      <Sources {...{ card, ctx, Sentence }} />
      {peers
        .filter((x) => x.card.refs?.length)
        .map(({ card: c }) => (
          <details key={c.id}>
            <summary>
              原文用法 · {c.reads?.[0]} {c.pos?.join('、')} {c.senses?.[0]}（{c.refs.length}）
            </summary>
            <Sources card={c} ctx={ctx} Sentence={Sentence} />
          </details>
        ))}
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
    if (localLibrary) load()
  }, [])

  const term = useDeferredValue(q)
  const taxonomy = classify(index)
  const [snapshot, setSnapshot] = useState(null)
  const [family, setFamily] = useState('')
  const [trail, trace] = useState([])
  const [audit, setAudit] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function refresh() {
    setBusy(true)
    try {
      const response = await fetch('/api/knowledge-preview', {
        headers: { 'X-Chidoku': 'library' },
        redirect: 'error',
      })
      if (!response.ok) throw Error()
      setSnapshot(await response.json())
      setError(false)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const families = useMemo(() => buildFamilies(index, taxonomy, snapshot), [index, taxonomy, snapshot])
  const [selected, setTags] = useState([])
  const results = useMemo(() => findCards(index, term, kind, level, pos), [index, term, kind, level, pos])
  const hits = useMemo(
    () =>
      results.filter(
        (c) =>
          (!family || families.labelsById.get(c.id).has(family)) &&
          (!audit || families.labelsById.get(c.id)?.has(audit)) &&
          selected.every((t) => taxonomy.get(c.id).tags.has(t)),
      ),
    [results, selected, taxonomy, families, audit, family],
  )
  const counts = useMemo(() => {
    const counts = new Map()
    for (const c of hits) for (const t of taxonomy.get(c.id).tags) counts.set(t, (counts.get(t) ?? 0) + 1)
    return counts
  }, [hits, taxonomy])
  const groups = useMemo(() => groupHeads(hits), [hits])
  const linked =
    !family &&
    !audit &&
    !selected.length &&
    !!id &&
    initial?.id === id &&
    !kind &&
    !pos &&
    !level &&
    q === initial?.query
  const teaching = initial?.teachingKey && initial.query === q && q === term &&
    !kind && !pos && !level && !family && !audit && !selected.length && id === (initial.id ?? null)
  const active =
    hits.find((c) => c.id === id) ??
    (linked ? index.find((x) => x.card.id === id)?.card : undefined) ??
    (teaching ? hits.find((card) =>
      normalize(card.title) === normalize(term) &&
      (initial.teachingKey.startsWith('语法:') ? card.kind === '语法' : card.kind !== '语法')) : groups[0]?.[0])
  useEffect(() => {
    if (initial?.id && active?.id === initial.id) showPanel()
  }, [initial, active?.id])
  const missingLink =
    linked && (!import.meta.env.DEV || index !== core || failed) && !index.some((x) => x.card.id === id)
  const literal = term.trim()
  const canLookUp = !active && archive.size > 0 && q === term && searchableQuote(literal) &&
    !kind && !level && !pos && !family && !audit && !selected.length &&
    (!localLibrary || index !== core || failed)
  // A jump from the reader is already an explicit lookup. For manual input,
  // wait for a click so the entire corpus isn't searched on every keystroke.
  const fromReader = initial?.returnTo && initial.query?.trim() === literal
  const savedExamples = initial?.examples?.query === literal ? initial.examples : null
  useEffect(() => {
    if (teaching || (canLookUp && (fromReader || savedExamples))) showPanel()
  }, [canLookUp, fromReader, savedExamples, teaching])
  const solo = active && groups.length === 1 && (neighborhood(index)(active).length > 0 || (archive.size > 0 && active.kind !== '活用'))
  const positions = filters
  function reset(value = '') {
    trace([])
    setFamily('')
    setAudit('')
    setTags([])
    search(value)
    choose(null)
    filter('')

    setPos('')
    setLevel('')
    more(40)
  }
  function select(key) {
    const item = index.find((x) => x.card.id === key)
    if (!item) return
    reset(item.card.title)
    if (active && active.id !== key)
      trace(
        [
          ...trail,
          { id: active.id, title: active.title, q, kind, level, pos, selected, limit, family, audit },
        ].slice(-20),
      )
    choose(key)
    showPanel()
  }
  return (
    <div className="lexicon">
      <h1>知识库</h1>
      <p className="sourceLegend" aria-label="知识库来源说明">
        {fullEdition
          ? '词条来自原创精读标注，可在 N1、N2、N3 共 ' + passages.length + ' 篇真题中查找用例。'
          : personalEdition
            ? '词条和用例来自本版原创精读材料。'
            : index === core ? '词条来自篇内标注和文章原句。' : '词条来自本地词典、篇内标注和文章原句。'}
        关联图只显示带来源证据的关系。
      </p>
      {index === core && import.meta.env.DEV && !failed && localLibrary && <small>正在载入词典…</small>}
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
            trace([])
            search(e.target.value)
            choose(null)
            more(40)
          }}
        />
        <select
          aria-label="按类别筛选"
          value={kind}
          onChange={(e) => {
            setTags([])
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
        {index !== core && (!kind || ['语法', '词汇'].includes(kind)) && (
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
      {import.meta.env.DEV && location.host === '127.0.0.1:4196' && index !== core && (
        <AuditBar
          {...{ snapshot, refresh, error, busy }}
          value={audit}
          close={() => {
            setAudit('')
            setSnapshot(null)
            setError(false)
          }}
          onChange={(v) => {
            setAudit(v)
            choose(null)
            more(40)
          }}
        />
      )}
      <div className="lexMore">
        {families.family.size > 0 && (
          <details className="familyIndex" open={family ? true : undefined}>
            <summary>复合动词 {family && ' / ' + family}</summary>
            <small>选择一个构词成分查看整词。只列已确认的组合，数字按词头去重。</small>
            {['前项', '后项'].map((side) => (
              <div key={side}>
                <b>{side}</b>
                <div>
                  {[...families.family]
                    .filter(([key]) => key.startsWith(side))
                    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0], 'ja'))
                    .map(([key, members]) => (
                      <button
                        key={key}
                        aria-pressed={family === key}
                        onClick={() => {
                          reset()
                          setFamily(family === key ? '' : key)
                        }}
                      >
                        <span lang="ja">{key.slice(3)}</span> <small>{members.size}</small>
                      </button>
                    ))}
                </div>
              </div>
            ))}
          </details>
        )}
        <details className="facets" open={selected.length > 0 || undefined}>
          <summary>更多筛选 {selected.length ? ' · ' + selected.join(' / ') : ''}</summary>
          <small>
            多选取交集，数字按来源记录统计。标签只用于检索，不会合并义项。复合候选与语法功能需核对。
          </small>
          {Object.entries({
            核查: ['已分义', '来源待核', '无独立释义'],
            动词: [
              '一类 · 五段',
              '二类 · 一段',
              '三类 · 不规则',
              '自动词',
              '他动词',
              '自他均有记录',
              '自他对应',
              'サ变名词',
              '有分类建议',
              '活用待定',
              '自他待定',
            ],
            构词: [
              '复合动词',
              '复合候选',
              '参与构词',
              '外来语',
              '片假名表记',
              '叠词形式',
              '多词性',
              '多读音',
            ],
            辨析: [
              '反义',
              '辨析',
              '搭配与呼应',
              '易混辨析',
              '同音',
              '近音',
              '近义',
              '同形异读',
              '同读音词头',
            ],
            语法: [
              '条件',
              '原因',
              '转折让步',
              '推测判断',
              '时间顺序',
              '变化习惯',
              '比较程度',
              '目的',
              '限定强调',
              '义务禁止',
              '敬语',
              '许可请求',
              '引用传闻',
              '功能待定',
            ],
          }).map(([name, options]) => {
            const visible = options.filter((t) => counts.has(t) || selected.includes(t))
            return visible.length ? (
              <div key={name}>
                <b>{name}</b>
                {visible.map((t) => (
                  <button
                    key={t}
                    aria-pressed={selected.includes(t)}
                    onClick={() => {
                      setTags(selected.includes(t) ? selected.filter((x) => x !== t) : [...selected, t])
                      choose(null)
                      more(40)
                    }}
                  >
                    {t} {counts.get(t) ?? 0}
                  </button>
                ))}
              </div>
            ) : null
          })}
        </details>
      </div>
      {!q && !selected.length && !family && !kind && !pos && !level && !audit && (
        <div className="wordTrail examples">
          <small>试着查</small>
          {(index === core ? ['図書室', 'ある', '風邪'] : ['湧き出る', '書き直す', 'お得', 'ようになる']).map(
            (t) => (
              <button
                key={t}
                onClick={() => {
                  reset(t)
                  showPanel()
                }}
              >
                {t}
              </button>
            ),
          )}
        </div>
      )}
      {initial?.fromNote && (
        <div className="wordTrail">
          <button onClick={() => ctx.openNote(initial.fromNote)}>← 回到笔记</button>
        </div>
      )}
      {missingLink && <p>当前设备没有原关联条目，以下仅为搜索结果。</p>}
      <p className="headCount" aria-live="polite">
        <small>{groups.length.toLocaleString()} 个词头　同形词保留不同读音与义项</small>
      </p>
      {active ? (
        <div className={'spread' + (solo ? ' singleHead' : '')}>
          {!solo && (
            <div
              className="card list"
              key={'list:' + term + kind + level + pos + family + audit + selected.join('/')}
            >
              {groups.slice(0, limit).map((group) => {
                const c = group[0]
                return (
                  <button
                    className="row"
                    key={c.id}
                    aria-pressed={heading(active) === heading(c)}
                    onClick={() => {
                      trace([])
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
                        {group.length > 1 ? '含 ' + group.length + ' 条释义或标注' : origin(c)}　{c.kind}　
                        {c.levels?.join(' / ')}
                      </small>
                    </span>
                  </button>
                )
              })}
              {limit < groups.length && <button onClick={() => more(limit + 40)}>再看 40 条</button>}
            </div>
          )}
          <aside className="card" id="detail" key={active.id}>
            {(trail.length > 0 || initial?.returnTo) && (
              <div className="wordTrail">
                {trail.length > 0 && (
                  <button
                    onClick={() => {
                      const prev = trail.at(-1)
                      search(prev.q)
                      filter(prev.kind)
                      setLevel(prev.level)
                      setPos(prev.pos)
                      setTags(prev.selected)
                      setFamily(prev.family)
                      setAudit(prev.audit)
                      choose(prev.id)
                      more(prev.limit)
                      trace(trail.slice(0, -1))
                      showPanel()
                    }}
                  >
                    ← {trail.at(-1).title}
                  </button>
                )}
                {initial?.returnTo && <button onClick={() => ctx.jump(initial.returnTo)}>回到原句</button>}
              </div>
            )}
            {teaching && <TeachingExamples key={initial.teachingKey} origin={initial} {...{ctx, Sentence}} />}
            <Card {...{ ctx, Sentence, select, index, families, solo, term }} card={active} query={reset}
              initial={initial?.id === active.id ? initial : teaching ? { teachingKey: initial.teachingKey } : null} />
          </aside>
          {solo && <WordMap key={'map:' + active.id} card={active} initial={initial?.id===active.id?initial:null} {...{index,select,Sentence,ctx}} />}
        </div>
      ) : (
        <div className="card literalResults" id="detail">
          {initial?.returnTo && <button onClick={() => ctx.jump(initial.returnTo)}>← 回到原句</button>}
          {teaching ? <TeachingExamples key={initial.teachingKey} origin={initial} {...{ctx, Sentence}} /> : canLookUp ? (
            <>
              <p>没有匹配的词条。可以查找含「<span lang="ja">{literal}</span>」的原句。</p>
              <PaperExamples key={literal} {...{ ctx, literal, Sentence }} origin={initial}
                initial={savedExamples} startOpen={fromReader} />
            </>
          ) : <p>没有匹配项。试试原形，或重置筛选后再查。</p>}
        </div>
      )}
    </div>
  )
}

function learnerLabels(card, index) {
  if (card.kind !== '词汇') return card.kind
  const tags = classify(index).get(card.id)?.tags ?? []
  const labels = wordClasses(card).filter((x) => x !== '其他或待定')
  const attrs = [...tags].filter((x) => /五段|一段|不规则|^自动词$|^他动词$|^复合动词$|^サ变名词$/.test(x))
  const result = attrs.length ? labels.filter((x) => x !== '动词') : labels
  return [...new Set([...result, ...attrs])].join(' · ') || card.pos?.join(' · ') || '词性待定'
}

function TermDetails({ summary, initial, children }) {
  const [shown, setShown] = useState(initial)
  return (
    <details className="termEntry" open={shown} onToggle={(e) => setShown(e.currentTarget.open)}>
      {summary}
      {shown && children()}
    </details>
  )
}

function CandidateList({ hits, name, focus, ctx, article, index, line }) {
  if (!hits.length) return null
  const raw = focus.raw[0]
  return (
    <section className="termList">
      <h3>
        {name} <small>· {hits.length} 处</small>
      </h3>
      {hits.map((hit, i) => {
        const source = sourceOf(article.snapshot, raw.p, hit, raw)
        const cue = contextCue(article.snapshot.paragraphs[raw.p], hit, line.tokens)
        const groups = rankedGroups(hit, cue)
        const [first] = groups[0]
        const label = hit.labels.get(first)
        const guide = formGuide(first, hit.quote)
        const expanded = source.raw[0].quote !== hit.quote
        function row(card) {
          return (
            <div className="termSource" key={card.id}>
              <button
                className="wordline"
                onClick={() =>
                  ctx.learn({
                    id: card.id,
                    query: card.title,
                    returnTo: focus,
                    cue: card === first ? cue : null,
                    source,
                  })
                }
              >
                <span lang="ja">
                  {card.title} ↗
                  <small>
                    {card.reads?.join(' / ')}　{learnerLabels(card, index)}
                  </small>
                </span>
                <span>
                  {(card === first && cue?.meaning) || (card.meanings?.length>1 ? card.meanings.length+' 个义项，展开选择' : card.senses?.[0] || card.patterns?.[0]?.[1] || '查看释义')}
                  <small>
                    {origin(card)}
                    {card.reason ? ' · 待核对' : ''}
                  </small>
                </span>
              </button>
              <SensePicker card={card} ctx={ctx} sources={[source]} cue={card === first ? cue : null} />
            </div>
          )
        }
        return (
          <TermDetails
            initial={hits.length === 1 || (!focus.paragraphGuide && i === 0)}
            key={hit.start + '-' + hit.end}
            summary={
              <summary>
                <span lang="ja">
                  {hit.quote}
                  {hit.quote !== heading(first) && ' → ' + first.title}
                </span>
                <small>
                  {[expanded && '补全选区', label, groups.length > 1 && groups.length + ' 个候选词头']
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </summary>
            }
          >
            {() => (
              <>
                <Cue cue={cue} />
                {!cue && (groups.length>1||first.meanings?.length>1) && <small>{line.status==='loading'?'正在核对本句词形…':'本句线索不足，保留各项供选择。'}</small>}
                {guide && guide.path.length > 2 && (
                  <div className="formGuide">
                    <span lang="ja">{guide.path.join(' → ')}</span>
                    {guide.note && <small>{guide.note}</small>}
                  </div>
                )}
                {hit.markers && <p>「ば」和「ほど」前后呼应，表示程度随前项一起变化。</p>}
                {groups.map(([primary, ...other]) => (
                  <React.Fragment key={primary.id}>
                    {row(primary)}
                    {!!other.length && (
                      <details className="otherForms">
                        <summary>同一词头的其他来源 · {other.length}</summary>
                        {other.map(row)}
                      </details>
                    )}
                  </React.Fragment>
                ))}
              </>
            )}
          </TermDetails>
        )
      })}
    </section>
  )
}

export function useReadingTerms(article, focus) {
  const [index, setIndex] = useState(core)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!focus) return
    let current = true
    loadIndex()
      .then((data) => {
        if (current) {
          setIndex(data)
          setFailed(false)
        }
      })
      .catch(() => {
        if (current) setFailed(true)
      })
    return () => {
      current = false
    }
  }, [article, !!focus])
  const raw = focus?.raw[0]
  const line = useLine(article, raw?.p)
  const teaching = useMemo(() => {
    if (!article.jlpt || raw?.p == null || !line.tokens.length) return null
    return segmentLine(article.snapshot.paragraphs[raw.p], line.tokens, article.snapshot.articleVersion, raw.p)
  }, [article, raw?.p, line.tokens])
  const terms = useMemo(() => {
    if (!raw || !(article.jlpt || article.labels || (!focus.paragraphGuide && !focus.target)))
      return { words: [], expressions: [] }
    const result = readingTerms(index, article.snapshot.paragraphs[raw.p], raw.start, raw.end, line.tokens)
    if (!teaching || (focus.paragraphGuide && !focus.teaching)) return result
    const match = teachingAt(teaching, raw, focus.teaching)
    return { ...result, match, words: alignWord(index, result.words, match.unit) }
  }, [article, raw, index, focus?.paragraphGuide, focus?.target, focus?.teaching, line.tokens, teaching])
  return { index, failed, line, teaching, ...terms }
}
export function ReadingLinks({ article, focus, ctx, lookup }) {
  const { p, start, end, quote } = focus.raw[0]
  const { index, words, expressions, failed, line } = lookup
  const hits = nearby(article, p, start, end).sort((a, b) => a.span.start - b.span.start)
  const points = hints(article).filter(
    (h) =>
      h.expanded.some((x) => x.p === p && x.start < end && x.end > start) &&
      h.target.usageId !== focus.target?.usageId,
  )
  const exact =
    hits.find((x) => x.card.id === focus.cardId) ?? hits.find((x) => x.card.title === focus.gloss?.lemma)
  const primary =
    !exact &&
    !focus.target &&
    !focus.gloss &&
    !focus.paragraphGuide &&
    [...words, ...expressions].find((h) => h.start <= start && h.end >= end)
  const selected = primary && rankedGroups(primary, contextCue(article.snapshot.paragraphs[p], primary, line.tokens))[0][0]
  const relatedCard = exact?.card ?? selected
  const related = relatedCard && !focus.paragraphGuide ? neighborhood(index)(relatedCard).slice(0, 3) : []
  const title = focus.target ? usage(focus.target.usageId).lemma : focus.gloss?.lemma || quote
  return (
    <div className="readingLinks">
      {failed && <small role="status">本地词典未连接，仅显示已载入的篇内资料。</small>}
      <CandidateList line={line} index={index} hits={words} name="词汇与搭配" {...{ focus, ctx, article }} />
      <CandidateList line={line} index={index} hits={expressions} name="语法候选" {...{ focus, ctx, article }} />
      {!focus.paragraphGuide && !primary && !lookup.match?.main && (
        <button
          onClick={() =>
            ctx.learn({ id: focus.target ? undefined : relatedCard?.id, query: title, returnTo: focus })
          }
        >
          查知识库 · {title} ↗
        </button>
      )}
      {related.length > 0 && (
        <div className="wordTrail">
          {related.map(({ card, type }) => (
            <button
              key={card.id}
              onClick={() => ctx.learn({ id: card.id, query: card.title, returnTo: focus })}
            >
              {type} · {card.title} ↗
            </button>
          ))}
        </div>
      )}
      {relatedCard && !focus.paragraphGuide && (
        <details>
          <summary>查看构词与关联</summary>
          <Connections
            record={classify(index).get(relatedCard.id)}
            query={(query) => ctx.learn({ query, returnTo: focus })}
          />
        </details>
      )}
      {relatedCard && <Forms card={relatedCard} onQuery={(query) => ctx.learn({ query, returnTo: focus })} />}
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
                  <span className={card.reason ? 'sourceBadge pending' : 'sourceBadge'}>
                    {evidenceLabel(card)}
                  </span>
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
