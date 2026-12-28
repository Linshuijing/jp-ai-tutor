import { guide, contrast, readingSelection, searchGloss } from './reading-guide.mjs'
import { Practice } from './Practice.jsx'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  library,
  entries,
  book,
  usage,
  groups,
  family,
  example,
  examples,
  inspect,
  hints,
  confirm,
  context,
  anchorKey,
} from './lookup.mjs'
import { plan, empty } from './study.mjs'
import { transact } from './store.mjs'
import { exportBackup, previewBackup, MAX_BYTES } from './backup.mjs'
import './reading.css'

const tabs = ['精读', '知识库', '收藏', '复习', '练习']
const grades = ['忘了', '困难', '记得', '轻松']
const date = (t) =>
  new Date(t).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
const due = (c, t) => (!c.due ? '新卡' : c.due <= t ? '已到期' : date(c.due))
const quote = (a) => a.expanded.map((s) => s.quote).join('…')
const overlaps = (spans, p, i) => spans?.some((x) => x.p === p && x.start <= i && i < x.end)
const tabId = (id) => id.target.usageId
const defaultHit = hints(library[0]).find((h) => tabId(h) === 'D2')
function Icon({ name }) {
  const paths = {
    精读: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    知识库: 'M4 4v16M9 4v16M14 5l5-1 3 15-5 1Z',
    收藏: 'M5 4q0-1 1-1h12q1 0 1 1v17l-7-5-7 5Z',
    练习: 'M4 3h16v18H4zM8 8h8M8 12h8M8 16h4',
    复习: 'M4 10a8 8 0 1 1 1 7M4 4v6h6m2-3v6l3 2',
  }
  return (
    <svg
      aria-hidden="true"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 24 24"
    >
      <path d={paths[name]} />
    </svg>
  )
}

function Sentence({ source, mask = false }) {
  const { text, offset } = context(source)
  const ranges = source.expanded
  let cursor = 0
  const parts = []
  for (const x of ranges) {
    parts.push(text.slice(cursor, x.start - offset), <mark key={x.start}>{mask ? '　　' : x.quote}</mark>)
    cursor = x.end - offset
  }
  return (
    <span lang="ja">
      {parts}
      {text.slice(cursor)}
    </span>
  )
}

function Paragraph({ p, article, focus, visible, onPick, points }) {
  const text = article.snapshot.paragraphs[p]
  const dragged = useRef(false)
  const segments = []
  for (let i = 0; i < text.length; ) {
    const ch = String.fromCodePoint(text.codePointAt(i))
    const range = focus?.expanded ?? focus?.raw
    const css = [
      visible && points.some((h) => overlaps(h.expanded, p, i)) ? 'hint' : '',
      overlaps(focus?.scope, p, i) ? 'scope' : '',
      overlaps(range, p, i) ? 'picked' : '',
      overlaps(focus?.markers, p, i) ? 'marker' : '',
    ].join(' ')
    if (segments.at(-1)?.css === css) segments.at(-1).text += ch
    else segments.push({ css, text: ch, i })
    i += ch.length
  }
  function select(e) {
    const root = e.currentTarget,
      s = window.getSelection()
    if (!s?.rangeCount || !visible) return
    let r = s.getRangeAt(0)
    if (s.isCollapsed) {
      if (e.type !== 'click') return
      const pos = document.caretPositionFromPoint?.(e.clientX, e.clientY)
      r = document.caretRangeFromPoint?.(e.clientX, e.clientY) ?? r
      if (pos) {
        r = document.createRange()
        r.setStart(pos.offsetNode, pos.offset)
        r.collapse(true)
      }
    }
    if (!root.contains(r.commonAncestorContainer)) {
      if (!s.isCollapsed) onPick(null)
      return
    }
    const pre = document.createRange()
    pre.selectNodeContents(root)
    pre.setEnd(r.startContainer, r.startOffset)
    let a = pre.toString().length,
      b = a + r.toString().length
    if (a === b) {
      const dot = document.createRange()
      // Caret at the right half of a glyph belongs to the preceding character.
      if (r.startContainer.nodeType === 3 && r.startOffset > 0) {
        dot.setStart(r.startContainer, r.startOffset - 1)
        dot.setEnd(r.startContainer, r.startOffset)
        if (
          e.clientX <= dot.getBoundingClientRect().right &&
          e.clientY <= dot.getBoundingClientRect().bottom
        )
          a--
      }
      if (a >= text.length) return
      if (/[\uDC00-\uDFFF]/.test(text[a])) a--
      b = a + String.fromCodePoint(text.codePointAt(a)).length
    }
    if (!s.isCollapsed) {
      dragged.current = true
      s.removeAllRanges()
    }
    onPick({ p, a, b })
  }
  return (
    <p
      lang="ja"
      data-p={p}
      className="paragraph"
      onPointerDown={() => {
        dragged.current = false
      }}
      onClick={(e) => {
        if (!dragged.current) select(e)
      }}
      onPointerUp={(e) => {
        if (!window.getSelection()?.isCollapsed) select(e)
      }}
    >
      {segments.map((s) => (
        <span key={s.i} className={s.css}>
          {s.text}
        </span>
      ))}
    </p>
  )
}

function Guide({ article, focus, ctx }) {
  const { p, start, end, quote: selected } = focus.raw[0]
  const { structure, points, translation } = guide(article, p, start, end)
  const saved = ctx.data.clips.some((x) => anchorKey(x) === anchorKey(focus))
  const row = article.rows?.[p]
  const words =
    row?.words.filter((w) => w.entry && w.start - row.start < end && w.end - row.start > start) ?? []
  return (
    <>
      <div className="between">
        <small>第 {p + 1} 段 · 句解</small>
        <button
          disabled={!ctx.ready}
          onClick={() =>
            ctx.save(
              { type: 'clip', result: focus },
              saved ? '已移出暂存' : '已暂存，仅保存选区，不改变复习计划'
            )
          }
        >
          {saved ? '取消暂存' : '暂存选区'}
        </button>
      </div>
      <blockquote lang="ja">{selected}</blockquote>
      <h3>整段译文</h3>
      <p>{translation}</p>
      {structure && (
        <>
          <h3>句子结构</h3>
          <p>{structure}</p>
        </>
      )}
      {!!points.length && (
        <div className="compare">
          <small>选区内的用法 · 选中后可单独收藏</small>
          {points.map((hit) => (
            <button key={anchorKey(hit) + tabId(hit)} onClick={() => ctx.pick(hit)}>
              {quote(hit)}　{usage(tabId(hit)).meaningZh} ↗
            </button>
          ))}
        </div>
      )}
      {!!words.length && (
        <details>
          <summary>原有词注 · {words.length} 处</summary>
          {words.map((w, i) => (
            <p key={i}>
              <b lang="ja">{w.text}</b>　{w.entry.reading}　{w.entry.meaning}
            </p>
          ))}
        </details>
      )}
    </>
  )
}

function Detail({ focus, ctx }) {
  const { data, save, move, pick, ready } = ctx
  if (!focus)
    return (
      <>
        <h2>试着划一划</h2>
        <p>点按带下划线的表达，或选中一部分，查看本句的读音、意思和用法。</p>
      </>
    )
  const article = book(focus.articleId),
    p = focus.raw[0].p
  if (focus.paragraphGuide) return <Guide {...{ article, focus, ctx }} />
  if (!focus.target) {
    const gloss = focus.gloss
    const a = { ...focus, expanded: focus.expanded ?? focus.raw }
    const saved = data.clips.some((x) => anchorKey(x) === anchorKey(a))
    return (
      <>
        <small>
          {gloss ? '原有标注 · 未绑定义项' : focus.candidates.length ? '需要更多语境' : '暂无对应标注'}
        </small>
        <h2 lang="ja">{gloss?.lemma || focus.raw[0].quote}</h2>
        {gloss && (
          <>
            <b>
              {focus.headReading && focus.headReading + ' · '}
              {gloss.pos}
            </b>
            <h3>{gloss.meaning}</h3>
            <div className="explain">
              原文　{gloss.text}　{gloss.reading}
              <p>{gloss.note}</p>
            </div>
          </>
        )}
        {gloss && !!focus.candidates.length && <small>其他候选尚未确认，不加入复习</small>}
        {focus.candidates.map((c, i) => (
          <div className="option" key={i}>
            <b>{c.lemma}</b>
            <p>{c.binding.basis[0]}</p>
            {c.expanded.length > 0 &&
              (focus.raw[0].start !== c.expanded[0].start ||
                focus.raw[0].end !== c.expanded.at(-1).end) && (
                <button
                  onClick={() => pick(inspect(article, p, c.expanded[0].start, c.expanded.at(-1).end))}
                >
                  查看「{quote(c)}」
                </button>
              )}
          </div>
        ))}
        {!gloss && !focus.candidates.length && (
          <p>未找到可确认的用法。试试选中带下划线的词，或先把原句存下来。</p>
        )}
        <blockquote>
          <Sentence source={a} />
        </blockquote>
        <p>{article.translations[p]}</p>
        <button
          disabled={!ready}
          className="primary"
          onClick={() => save({ type: 'clip', result: a }, saved ? '已移出暂存' : '已暂存原句')}
        >
          {saved ? '取消暂存' : '暂存原句'}
        </button>
        <p className="muted">暂存原句不参与复习。</p>
      </>
    )
  }
  const id = tabId(focus),
    entry = usage(id),
    c = focus.candidates[0]
  const f = data.favorites.find((x) => x.active && tabId(x) === id)
  const exists = f?.sources.some((x) => anchorKey(x) === anchorKey(focus))
  const comparison = contrast(id)
  const related = entries.filter(
    (x) =>
      (family(id) === 'H' ? x.target.entryId === entry.target.entryId : family(tabId(x)) === family(id)) &&
      tabId(x) !== id
  )
  return (
    <>
      <div className="between">
        <small>本句用法 · {c.pos}</small>
        <span className="tag">{focus.annotated ? '篇章标注' : '规则匹配'}</span>
      </div>
      <h2 lang="ja">{entry.lemma}</h2>
      <div className="kana">{entry.reading}</div>
      <h3>{entry.meaningZh}</h3>
      <div className="explain">
        <b>{entry.formation}</b>
        <p>{c.binding.basis[0]}</p>
      </div>
      <blockquote>
        <Sentence source={focus} />
      </blockquote>
      <details className="usage">
        <summary>对照本段译文</summary>
        <p>{article.translations[p]}</p>
      </details>
      <button
        disabled={!ready}
        className="primary"
        onClick={() =>
          exists
            ? move(2)
            : save({ type: 'save', result: focus }, f ? '已补充出处，保留原排期' : '已加入收藏和复习队列')
        }
      >
        <Icon name="收藏" />
        {exists ? '已收藏 · 去查看' : f ? '补充这处例句' : '收藏并加入复习'}
      </button>
      {exists && (
        <button className="textBtn" onClick={() => move(3)}>
          去复习 →
        </button>
      )}
      <details>
        <summary>查看划选依据</summary>
        <dl>
          {[
            ['原选区', focus.raw],
            ['补全', focus.expanded],
            ['标志', focus.markers],
            ['结构范围', focus.scope],
          ].map(([name, list]) => (
            <React.Fragment key={name}>
              <dt>{name}</dt>
              <dd>{list.map((x) => x.quote).join(' … ') || '无单独标志'}</dd>
            </React.Fragment>
          ))}
        </dl>
        <p>{c.signals.join(' · ')}</p>
        <small>
          {article.title} · 第 {p + 1} 段 · v{focus.articleVersion} · {id}
        </small>
      </details>
      {comparison && (
        <details>
          <summary>易混辨析 · 对照例句</summary>
          <p>{comparison.explanation}</p>
          {comparison.entries.map((u) => {
            const hit = example(tabId(u))
            return (
              <button className="source" key={tabId(u)} onClick={() => ctx.jump(hit)}>
                <small>
                  {u.lemma}　{u.meaningZh} ↗
                </small>
                <Sentence source={hit} />
              </button>
            )
          })}
        </details>
      )}
      {!comparison && !!related.length && (
        <div className="compare">
          <small>相关用法</small>
          {related.map((x) => (
            <button key={tabId(x)} onClick={() => ctx.learn(tabId(x))}>
              {x.lemma}　{x.meaningZh} ↗
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function Reader({ ctx, article, focus, choose }) {
  const [mode, setMode] = useState('精读'),
    [size, resize] = useState(21)
  const points = hints(article)
  const [selected, setSelected] = useState(null)
  useEffect(() => {
    function track() {
      const s = window.getSelection()
      const r = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null
      const node = r?.startContainer
      const root = (node?.nodeType === 3 ? node.parentElement : node)?.closest?.('.paragraph')
      if (!root || !root.contains(r.endContainer)) return setSelected(null)
      const pre = document.createRange()
      pre.selectNodeContents(root)
      pre.setEnd(node, r.startOffset)
      const a = pre.toString().length
      setSelected({ p: Number(root.dataset.p), a, b: a + r.toString().length })
    }
    setSelected(null)
    document.addEventListener('selectionchange', track)
    return () => document.removeEventListener('selectionchange', track)
  }, [article, mode])
  function pickRange(range) {
    if (!range) return ctx.say('请在同一段中划选')
    const { p, a, b } = range
    try {
      ctx.pick(readingSelection(article, p, a, b))
    } catch {
      ctx.say('选区不完整，请重新划选')
    }
  }
  return (
    <>
      <div className="tools">
        <select
          aria-label="切换文章"
          value={article.snapshot.articleId}
          onChange={(e) => choose(book(e.target.value))}
        >
          {['原创短文', 'N2 阅读样本', '专题精读'].map((label, i) => (
            <optgroup label={label} key={label} hidden={i === 1 && !library.some(a => a.rows)}>
              {library
                .filter((a) => (a.marks ? 2 : a.rows ? 1 : 0) === i)
                .map((a) => (
                  <option key={a.snapshot.articleId} value={a.snapshot.articleId}>
                    {a.title} · {a.zh}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <div className="switch">
          {['原文', '精读', '双语'].map((m) => (
            <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>
              {m}
            </button>
          ))}
        </div>
        <div className="font">
          <button aria-label="减小字号" disabled={size <= 17} onClick={() => resize(size - 2)}>
            A−
          </button>
          <button aria-label="增大字号" disabled={size >= 29} onClick={() => resize(size + 2)}>
            A＋
          </button>
        </div>
      </div>
      {selected && mode !== '原文' && (
        <button
          className="primary selected"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            window.getSelection()?.removeAllRanges()
            pickRange(selected)
          }}
        >
          查选区
        </button>
      )}
      <div className={'spread ' + (mode === '原文' ? 'solo' : '')}>
        <article>
          <div className="hero">
            <small>
              {article.source ?? (article.rows ? 'N2 阅读样本' : '知読原创')}　/　
              {article.snapshot.paragraphs.length} 段
            </small>
            <h1 lang="ja">{article.title}</h1>
            <span>{article.zh}</span>
            {!!article.questions?.length && <button onClick={() => ctx.move(4)}>去练习目录</button>}
          </div>
          <div className="pages" style={{ '--size': size + 'px' }}>
            {mode !== '原文' && <div className="tip">点击或划选日文查用法　·　{points.length} 处重点</div>}
            {article.snapshot.paragraphs.map((t, p) => (
              <section className="passage" key={p} id={'para-' + p}>
                <small>{String(p + 1).padStart(2, '0')}</small>
                <Paragraph
                  {...{ p, article, points }}
                  visible={mode !== '原文'}
                  focus={mode === '原文' ? null : focus}
                  onPick={(r) => {
                    if (mode !== '原文') pickRange(r)
                  }}
                />
                {mode === '双语' && <div className="zh">{article.translations[p]}</div>}
                {mode !== '原文' && (
                  <button className="textBtn" onClick={() => pickRange({ p, a: 0, b: t.length })}>
                    查看第 {p + 1} 段句解
                  </button>
                )}
              </section>
            ))}
            {mode !== '原文' && points.length > 0 && (
              <div className="links">
                <small>篇中用法</small>
                {points.map((x) => (
                  <button key={anchorKey(x) + tabId(x)} onClick={() => ctx.jump(x)}>
                    {quote(x)}
                  </button>
                ))}
              </div>
            )}
            <div className="between foot">
              <button
                onClick={() =>
                  choose(library[(library.indexOf(article) + library.length - 1) % library.length])
                }
              >
                ← 上一篇
              </button>
              <button onClick={() => choose(library[(library.indexOf(article) + 1) % library.length])}>
                下一篇 →
              </button>
            </div>
          </div>
        </article>
        {mode !== '原文' && (
          <aside id="detail" className="card">
            <Detail key={JSON.stringify(focus?.raw)} {...{ focus, ctx }} />
            {focus && (
              <button
                className="return"
                onClick={() =>
                  document.getElementById('para-' + focus.raw[0].p)?.scrollIntoView({ block: 'center' })
                }
              >
                ↑ 返回第 {focus.raw[0].p + 1} 段
              </button>
            )}
          </aside>
        )}
      </div>
    </>
  )
}

function GlossResults({ results, ctx, alone }) {
  const [limit, expand] = useState(8)
  if (!results.length) return null
  return (
    <details className="card" open={alone || undefined}>
      <summary>N2 原文词注 · {results.length} 处</summary>
      <small>按原句分别列出。点选回到原文，只有确认用法后才能加入复习。</small>
      {results.slice(0, limit).map(({ anchor, title, entry }, i) => (
        <button className="source" key={i} onClick={() => ctx.jump(anchor)}>
          <small>
            {title} · 第 {anchor.raw[0].p + 1} 段　{entry.text}（{entry.reading}）　{entry.meaning} ↗
          </small>
          <Sentence source={anchor} />
        </button>
      ))}
      {limit < results.length && <button onClick={() => expand(limit + 12)}>查看更多出处</button>}
    </details>
  )
}

function Dictionary({ ctx, initial }) {
  const [q, search] = useState(''),
    [group, filter] = useState(''),
    [id, choose] = useState(initial || 'D2')
  const norm = (s) => s.normalize('NFKC').toLowerCase().trim()
  const hits = entries.filter(
    (u) =>
      (!group || family(tabId(u)) === group) &&
      norm(
        [
          u.lemma,
          u.reading,
          u.meaningZh,
          u.formation,
          ...examples.filter((x) => tabId(x) === tabId(u)).map(quote),
        ].join(' ')
      ).includes(norm(q))
  )
  const glossResults = useMemo(() => (group ? [] : searchGloss(q)), [q, group])
  const selected = hits.find((u) => tabId(u) === id) ?? hits[0]
  const active = selected && tabId(selected)
  return (
    <>
      <h1>知识库</h1>
      <p>
        {Object.keys(groups).length} 组表达 · {entries.length} 个用法　
        <small>本地规则验证，释义待人工复核</small>
      </p>
      <div className="tools">
        <input
          type="search"
          placeholder="查日文、读音或中文释义"
          aria-label="搜索用法"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select value={group} aria-label="按表达筛选" onChange={(e) => filter(e.target.value)}>
          <option value="">全部表达</option>
          {Object.entries(groups).map(([k, g]) => (
            <option value={k} key={k}>
              {g}
            </option>
          ))}
        </select>
      </div>
      <GlossResults key={q + group} results={glossResults} ctx={ctx} alone={!selected} />
      {selected ? (
        <div className="spread">
          <div className="card list">
            {hits.map((u) => (
              <button
                className="row"
                key={tabId(u)}
                aria-pressed={active === tabId(u)}
                onClick={() => {
                  choose(tabId(u))
                  showPanel()
                }}
              >
                <b lang="ja">{u.lemma}</b>
                <small>{u.reading}</small>
                <span>{u.meaningZh}</span>
                {ctx.cards.some((c) => c.id === tabId(u)) && <Icon name="收藏" />}
              </button>
            ))}
          </div>
          <aside className="card" id="detail" key={active}>
            <Detail
              ctx={{
                ...ctx,
                learn: (id) => {
                  choose(id)
                  search('')
                  filter('')
                  showPanel()
                },
              }}
              focus={example(active)}
            />
            <div className="links">
              <small>回到原创例句</small>
              {examples
                .filter((x) => tabId(x) === active)
                .map((x) => (
                  <button key={anchorKey(x)} onClick={() => ctx.jump(x)}>
                    {book(x.articleId).title} · {x.raw[0].p + 1} ↗
                  </button>
                ))}
            </div>
          </aside>
        </div>
      ) : glossResults.length ? null : (
        <div className="card">
          没有匹配的用法。
          <button
            onClick={() => {
              search('')
              filter('')
            }}
          >
            清除筛选
          </button>
        </div>
      )}
    </>
  )
}

function SavedItem({ c, ctx }) {
  const [text, set] = useState(c.note)
  const [original, remember] = useState(c.note)
  useEffect(() => {
    if (text === original || text === c.note) {
      set(c.note)
      remember(c.note)
    }
  }, [c.note, text, original])
  const u = usage(c.id)
  const [removing, ask] = useState(false)
  return (
    <section className="card saved">
      <div className="between">
        <small>
          {u.reading}　·　{c.sources.length} 处出处
        </small>
        <span className="tag">{due(c, ctx.now)}</span>
      </div>
      <h2 lang="ja">{u.lemma}</h2>
      <p>{u.meaningZh}</p>
      {c.sources.map((a) => (
        <button className="source" key={anchorKey(a)} onClick={() => ctx.jump(a)}>
          <small>
            {book(a.articleId).title} · 第 {a.raw[0].p + 1} 段 ↗
          </small>
          <Sentence source={a} />
        </button>
      ))}
      <details>
        <summary>{c.note ? '我的笔记' : '写一条笔记'}</summary>
        <textarea
          aria-label="个人笔记"
          placeholder="记下你容易混淆的地方…"
          maxLength={2000}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
        {c.note !== original && (
          <p>
            另一个窗口已修改笔记。当前草稿仍保留，可复制后再
            <button
              onClick={() => {
                set(c.note)
                remember(c.note)
              }}
            >
              读取新版
            </button>
          </p>
        )}
        <button
          disabled={!ctx.ready || text === c.note || c.note !== original}
          onClick={() => ctx.save({ type: 'note', id: c.id, text, previous: original }, '笔记已保存')}
        >
          保存笔记
        </button>
      </details>
      <div className="between">
        <button onClick={() => ctx.learn(c.id)}>查看知识卡</button>
        <button onClick={() => ask(!removing)}>{removing ? '保留收藏' : '移出收藏'}</button>
      </div>
      {removing && (
        <div>
          暂停复习并保留笔记与历史。
          <button
            disabled={!ctx.ready}
            onClick={() => ctx.save({ type: 'remove', id: c.id }, '已移出，重新收藏可恢复')}
          >
            确认移出
          </button>
        </div>
      )}
    </section>
  )
}
function Saved({ ctx }) {
  const { cards, data } = ctx
  const [clips, change] = useState(!cards.length && !!data.clips.length)
  return (
    <>
      <h1>收藏</h1>
      <div className="tools">
        <div className="switch">
          <button aria-pressed={!clips} onClick={() => change(false)}>
            知识卡 · {cards.length}
          </button>
          <button aria-pressed={clips} onClick={() => change(true)}>
            暂存原句 · {data.clips.length}
          </button>
        </div>
        <button className="primary" onClick={() => ctx.move(3)}>
          去复习 →
        </button>
      </div>
      {clips ? (
        <>
          <p>未确认义项的片段单独保留，不改变复习安排。</p>
          {!data.clips.length && <p>还没有暂存的句子。</p>}
          {data.clips.map((a) => (
            <div key={anchorKey(a)} className="card saved">
              <button className="source" onClick={() => ctx.jump({ ...a, readingClip: true })}>
                <small>{book(a.articleId).title} ↗</small>
                <Sentence source={a} />
              </button>
              <button onClick={() => ctx.save({ type: 'clip', result: a }, '已移出暂存')}>移出暂存</button>
            </div>
          ))}
        </>
      ) : cards.length ? (
        <div className="grid">
          {cards.map((c) => (
            <SavedItem key={c.id} c={c} ctx={ctx} />
          ))}
        </div>
      ) : (
        <Empty ctx={ctx} />
      )}
    </>
  )
}
function Empty({ ctx }) {
  return (
    <section className="card empty">
      <h2>从一句原文开始</h2>
      <p>收藏一个有明确用法的表达，它会出现在今日复习里。</p>
      <button className="primary" onClick={() => ctx.move(0)}>
        打开精读
      </button>{' '}
      <button onClick={() => ctx.move(1)}>浏览知识库</button>
    </section>
  )
}

function Flash({ c, ctx }) {
  const [phase, advance] = useState('recall')
  const [attempt] = useState(() => crypto.randomUUID())
  const u = usage(c.id),
    source = c.sources[c.revision % c.sources.length]
  return (
    <section className="card flash">
      <small>
        {c.revision ? '到期回忆' : '新卡'}　·　{book(source.articleId).title}
      </small>
      <h2 lang="ja">{quote(source)}</h2>
      <p className="prompt">
        <Sentence source={source} />
      </p>
      <p>试着说出标记部分在句中的读音和含义。</p>
      {phase === 'recall' ? (
        <>
          <button className="primary" onClick={() => advance('grade')}>
            已尝试回忆，核对答案
          </button>
          <button onClick={() => advance('study')}>先学习，不计分</button>
        </>
      ) : (
        <>
          <div className="answer">
            <b>
              {u.lemma}　{u.reading}
            </b>
            <h3>{u.meaningZh}</h3>
            {u.formation}
            {c.note && <p>{c.note}</p>}
          </div>
          {phase === 'study' ? (
            <>
              <p>已查看提示，本次不写入排期。</p>
              <button onClick={() => ctx.jump(source)}>回原文学习 →</button>
            </>
          ) : (
            <>
              <small>按看答案前的回忆打分</small>
              <div className="grades">
                {grades.map((v, i) => (
                  <button
                    key={v}
                    disabled={!ctx.ready}
                    onClick={() =>
                      ctx.save(
                        {
                          type: 'rate',
                          phase,
                          id: c.id,
                          revision: c.revision,
                          source,
                          attempt,
                          at: Date.now(),
                          grade: i + 1,
                        },
                        (next) => {
                          const state = next.built.targets.get(c.id)
                          return u.lemma + ' · 下次复习 ' + date(state.card.dueMs)
                        }
                      )
                    }
                  >
                    {v}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
function Review({ ctx }) {
  const { queue, cards, built, now } = ctx
  return (
    <>
      <div className="between">
        <h1>今日复习</h1>
        <button onClick={() => ctx.move(4)}>AI 语境阅读</button>
      </div>
      <p>
        待复习 {queue.length} 项　·　已收藏 {cards.length} 项　·　FSRS 6
      </p>
      {!cards.length ? (
        <Empty ctx={ctx} />
      ) : (
        <div className="spread">
          {queue.length ? (
            <Flash
              c={queue[0]}
              key={queue[0].id + '-' + queue[0].revision + '-' + queue[0].sources.length}
              ctx={ctx}
            />
          ) : (
            <section className="card empty">
              <h2>暂时没有到期的卡片</h2>
              <p>下一张在 {date(cards[0].due)} 到期。</p>
              <button className="primary" onClick={() => ctx.move(0)}>
                继续精读 →
              </button>
            </section>
          )}
          <aside className="card">
            <h3>复习计划</h3>
            <small>点开查看短期表现与长期状态</small>
            {cards.map((c) => (
              <details key={c.id}>
                <summary>
                  {usage(c.id).lemma}　·　{due(c, now)}
                </summary>
                {!queue.length && <p>{usage(c.id).meaningZh}</p>}
                <p>
                  短期表现　{c.status.short ? '连续三次顺利' : '继续积累'}
                  <br />
                  长期状态　{c.status.due ? '待验证' : c.status.stable ? '跨天稳定' : '证据不足'}
                </p>
                <small>
                  已评 {c.revision} 次 · {c.status.days} 个学习日
                </small>
                {built.targets
                  .get(c.id)
                  ?.memory.slice(-5)
                  .reverse()
                  .map((e) => (
                    <div key={e.eventId}>
                      {date(e.occurredAtMs)}　{grades[e.grade - 1]}
                    </div>
                  ))}
                <button onClick={() => ctx.jump(c.sources[0])}>回到原文 ↗</button>
              </details>
            ))}
          </aside>
        </div>
      )}
    </>
  )
}

function showPanel() {
  requestAnimationFrame(() => {
    const panel = document.getElementById('detail')
    if (!panel) return
    panel.scrollTop = 0
    if (matchMedia('(max-width: 830px)').matches) panel.scrollIntoView({ block: 'start' })
  })
}
function Backup({ ready, restored }) {
  const modal = useRef(null)
  const result = useRef(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [feedback, report] = useState('')
  const [error, fail] = useState('')
  useEffect(() => {
    if (!busy && (preview || error || feedback)) result.current?.focus()
  }, [busy, preview, error, feedback])
  async function run(work) {
    setBusy(true)
    setPreview(null)
    report('')
    fail('')
    try {
      await work()
    } catch (e) {
      fail(e.message + '。本次操作未写入数据。')
    } finally {
      setBusy(false)
    }
  }
  function download() {
    run(async () => {
      const text = await exportBackup(await transact())
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'chidoku-v1-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      report('已请求下载，请在浏览器下载列表中检查文件。')
    })
  }
  function inspectFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    run(async () => {
      if (file.size > MAX_BYTES) throw Error('文件超过 16 MB')
      const text = await file.text()
      setPreview(await previewBackup(await transact(), text))
    })
  }
  function restore() {
    const action = preview.action
    run(async () => {
      const next = await transact(action)
      restored(next)
      report('恢复完成，已保留本机记录。')
    })
  }
  return (
    <>
      <button
        className="local backup-open"
        disabled={!ready}
        onClick={() => {
          setPreview(null)
          report('')
          fail('')
          modal.current.showModal()
        }}
      >
        本机保存 · 备份与恢复
      </button>
      <dialog
        className="backup"
        ref={modal}
        aria-labelledby="backup-title"
        onCancel={(e) => {
          if (busy) e.preventDefault()
        }}
      >
        <div className="between">
          <h2 id="backup-title">学习记录备份</h2>
          <button disabled={busy} onClick={() => modal.current.close()}>
            关闭
          </button>
        </div>
        <p>在新设备用同一版本打开知読，选择导出的 JSON 文件即可预检。请先保存正在编辑的笔记。</p>
        <button className="primary" disabled={busy || !ready} onClick={download}>
          导出备份 · 格式 v1
        </button>
        <p className="muted">
          包含已保存的收藏、笔记、出处、暂存原句和复习历史。练习答卷另存于本机，不在此备份中。文件未加密，请妥善保管，只导入自己的备份。
        </p>
        <label>
          选择备份并预检
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy || !ready}
            onChange={inspectFile}
          />
        </label>
        <small>
          最多 16 MB。预检不会写入数据。已有内容会保留，缺失的原句和笔记会补回。遇到冲突将取消整批导入。
        </small>
        {busy && <p aria-live="polite">正在处理，请稍候…</p>}
        <div ref={result} tabIndex={-1}>
          {error && <p role="alert">{error}</p>}
          {feedback && <p aria-live="polite">{feedback}</p>}
          {preview && (
            <section>
              <h3>预检通过</h3>
              <small>备份时间　{new Date(preview.exportedAt).toLocaleString('zh-CN')}</small>
              <table>
                <thead>
                  <tr>
                    <th>记录</th>
                    <th>本机</th>
                    <th>备份</th>
                    <th>合并后</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries({
                    favorites: '全部收藏',
                    paused: '其中暂停',
                    sources: '出处',
                    notes: '笔记',
                    clips: '暂存原句',
                    rows: '回忆评分',
                  }).map(([k, v]) => (
                    <tr key={k}>
                      <th scope="row">{v}</th>
                      <td>{preview.before[k]}</td>
                      <td>{preview.incoming[k]}</td>
                      <td>{preview.after[k]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.action ? (
                <button className="primary" disabled={busy || !ready} onClick={restore}>
                  确认合并并恢复
                </button>
              ) : (
                <p>本机已包含这些记录，无需恢复。</p>
              )}
            </section>
          )}
        </div>
      </dialog>
    </>
  )
}

function App() {
  const initialBook = book(location.hash.slice(1)) ?? library[0]
  useEffect(() => {
    function route() {
      const a = book(location.hash.slice(1))
      setTab(location.hash === '#practice' ? 4 : 0)
      if (a) choose(a)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  const [tab, setTab] = useState(location.hash === '#practice' ? 4 : 0),
    [article, chooseBook] = useState(initialBook),
    [focus, setFocus] = useState(() =>
      initialBook === library[0] ? defaultHit : (hints(initialBook)[0] ?? null)
    )
  const [current, setCurrent] = useState(null),
    [data, setData] = useState(empty),
    [now, tick] = useState(Date.now)
  const [notice, say] = useState(''),
    [error, fail] = useState(''),
    [ready, enable] = useState(false)
  const channel = useRef(),
    busy = useRef(false)
  const state = useMemo(() => plan(data, now), [data, now])
  async function reload() {
    try {
      setData(await transact())
      enable(true)
      fail('')
      tick(Date.now())
    } catch (e) {
      fail('无法打开本地记录，已暂停写入。' + e.message)
      enable(false)
    }
  }
  useEffect(() => {
    reload()
    const timer = setInterval(() => tick(Date.now()), 15000)
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('chidoku-r4-refresh')
      channel.current.onmessage = reload
    }
    window.addEventListener('focus', reload)
    return () => {
      channel.current?.close()
      clearInterval(timer)
      window.removeEventListener('focus', reload)
    }
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => say(''), 4200)
    return () => clearTimeout(timer)
  }, [notice])
  async function save(action, message) {
    if (!ready || busy.current) return
    busy.current = true
    try {
      const updated = await transact(action),
        at = Date.now()
      setData(updated)
      tick(at)
      fail('')
      channel.current?.postMessage('reload')
      say(typeof message === 'function' ? message(plan(updated, at)) : message)
    } catch (e) {
      fail('保存失败。' + e.message)
    } finally {
      busy.current = false
    }
  }
  function move(t) {
    history.replaceState(null, '', location.pathname + location.search + (t === 4 ? '#practice' : ''))
    setTab(t)
    setCurrent(null)
    window.scrollTo(0, 0)
  }
  function choose(a) {
    history.replaceState(null, '', location.pathname + location.search + '#' + a.snapshot.articleId)
    chooseBook(a)
    setFocus(hints(a)[0] ?? null)
    window.scrollTo(0, 0)
  }
  function jump(a) {
    try {
      const replayed = confirm(a)
      const { p, start, end } = a.raw[0]
      const hit = replayed.target && !a.readingClip ? replayed : readingSelection(book(a.articleId), p, start, end)
      move(0)
      history.replaceState(null, '', location.pathname + location.search + '#' + a.articleId)
      chooseBook(book(a.articleId))
      setFocus(hit)
      requestAnimationFrame(() =>
        document.getElementById('para-' + a.raw[0].p)?.scrollIntoView({ block: 'center' })
      )
    } catch {
      say('原文版本已变化，未自动定位')
    }
  }
  const ctx = {
    ...state,
    data,
    ready,
    now,
    save,
    say,
    move,
    jump,
    pick: (r) => {
      setFocus(r)
      showPanel()
    },
    learn: (id) => {
      move(1)
      setCurrent(id)
    },
  }
  return (
    <>
      <header>
        <div className="shell">
          <div className="brand">
            <strong>読</strong>知読
          </div>
          <nav aria-label="学习导航">
            {tabs.map((t, i) => (
              <button key={t} aria-current={tab === i ? 'page' : undefined} onClick={() => move(i)}>
                <Icon name={t} />
                {t}
                {i === 3 && !!state.queue.length && <sup>{state.queue.length}</sup>}
              </button>
            ))}
          </nav>
          <Backup
            ready={ready}
            restored={(next) => {
              setData(next)
              tick(Date.now())
              fail('')
              channel.current?.postMessage('reload')
            }}
          />
        </div>
      </header>
      <main className="shell">
        {error && (
          <div role="alert">
            {error} <button onClick={reload}>重新读取</button>
          </div>
        )}
        {tab === 0 ? (
          <Reader {...{ article, focus, ctx, choose }} />
        ) : tab === 1 ? (
          <Dictionary ctx={ctx} initial={current} />
        ) : tab === 2 ? (
          <Saved ctx={ctx} />
        ) : tab === 3 ? (
          <Review ctx={ctx} />
        ) : (
          <Practice ctx={ctx} />
        )}
        <footer>知読 · v1.1　/　记录仅保存在此浏览器，与原账户分开。清理网站数据会移除记录。</footer>
      </main>
      {notice && <div role="status">{notice}</div>}
    </>
  )
}
const root = import.meta.hot?.data.root ?? createRoot(document.getElementById('root'))
if (import.meta.hot) import.meta.hot.data.root = root
root.render(<App />)
