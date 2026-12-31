import { personalEdition, exampleLabel } from './example-pages.mjs'
import { fullEdition, loadFullArchive } from './reading-pack.mjs'
import { SentenceGuide } from './ReadingInsights.jsx'
import { Collect, Notebook } from './Notebook.jsx'
import { readingNote, listNotes } from './notebook.mjs'
import { Dictionary, ReadingLinks, Tutor, useReadingTerms } from './Library.jsx'
import { nearby, contextNote } from './catalog.mjs'
import { guide, contrast, readingSelection, readingLayers } from './reading-guide.mjs'
import { Practice, startLocalPaper } from './Practice.jsx'
import { passages, registerArchive } from './jlpt.mjs'
import { ExamDirectory } from './ExamDirectory.jsx'
import { Cells, PassageRows } from './Table.jsx'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  library,
  locationLabel,
  entries,
  book,
  usage,
  family,
  example,
  inspect,
  selectionAnchor,
  hints,
  confirm,
  context,
  anchorKey,
} from './lookup.mjs'
import { plan, empty } from './study.mjs'
import { transact } from './store.mjs'
import { exportBackup, previewBackup, MAX_BYTES } from './backup.mjs'
import './reading.css'
import { ReadSeal, Ascent, useMotion } from '../fuji/Journey'
import './summit.css'
import { Home, ThemeSettings, useSpace, Annotation, Shelf, recent, remember, bookmark } from './Spaces.jsx'
import './spaces.css'
import { Teaching } from './Teaching.jsx'
import './teaching.css'
document.documentElement.dataset.season = ['winter', 'spring', 'summer', 'fall'][
  Math.floor(((new Date().getMonth() + 1) % 12) / 3)
]
document.documentElement.toggleAttribute('data-still', localStorage.getItem('fuji.still') === '1')

const tabs = ['精读', '知识库', '笔记', '复习', '练习']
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
function Icon({ name }) {
  const paths = {
    首页: 'M3 11 12 3 21 11 M5 10V21H19V10 M10 21V14H14V21',
    精读: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    知识库: 'M4 4v16M9 4v16M14 5l5-1 3 15-5 1Z',
    笔记: 'M5 4q0-1 1-1h12q1 0 1 1v17l-7-5-7 5Z',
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

// Keep the exam/note anchor stable as the optional sentence preview loads
// and changes. A preview decorates the text inside a segment, never its bounds.
function syntaxText(text, p, start, end, spans) {
  if (!spans) return text.slice(start, end)
  const parts = []
  let cursor = start
  for (const span of spans) {
    if (span.p !== p || span.start >= end || span.end <= cursor) continue
    const a = Math.max(cursor, span.start), b = Math.min(end, span.end)
    if (a > cursor) parts.push(text.slice(cursor, a))
    parts.push(<span key={a} className={span.className}>{text.slice(a, b)}</span>)
    cursor = b
  }
  if (!parts.length) return text.slice(start, end)
  if (cursor < end) parts.push(text.slice(cursor, end))
  return parts
}

function Paragraph({ p, article, focus, visible, onPick, points }) {
  const text = article.snapshot.paragraphs[p]
  const meta = article.layout?.[p]
  const dragged = useRef(false)
  const segments = []
  for (let i = 0; i < text.length;) {
    const ch = String.fromCodePoint(text.codePointAt(i))
    const range = focus?.expanded ?? focus?.raw
    const css = [
      meta?.underlines.some(u => u.start<=i && i<u.end) ? 'jlptOriginalLine' : '',
      meta?.footnote ? 'jlptFootnote' : '',
      visible && points.some((h) => overlaps(h.expanded, p, i)) ? 'hint' : '',
      overlaps(focus?.scope, p, i) ? 'scope' : '',
      overlaps(range, p, i) ? 'picked' : '',
      overlaps(focus?.markers, p, i) ? 'marker' : '',
    ].join(' ')
    if (segments.at(-1)?.css === css) segments.at(-1).text += ch
    else segments.push({ css, text: ch, i })
    i += ch.length
  }
  const render = (a,b) => segments.filter(s=>s.i<b && s.i+s.text.length>a).map(s=>
    <span key={s.i} className={s.css}>
      {syntaxText(text, p, Math.max(a, s.i), Math.min(b, s.i + s.text.length), focus?.syntaxSpans)}
    </span>)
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
        if (e.clientX <= dot.getBoundingClientRect().right && e.clientY <= dot.getBoundingClientRect().bottom)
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
      data-book={article.snapshot.articleId}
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
      {meta?.columns ? <Cells text={text} render={render} /> : render(0,text.length)}
    </p>
  )
}

function Guide({ article, focus, ctx, line, preview }) {
  const { p, start, end, quote: selected } = focus.raw[0]
  const { structure, points, translation } = guide(article, p, start, end)
  if (article.jlpt) return <>
    <SentenceGuide {...{article,focus,ctx,line,preview}} />
    <Collect ctx={ctx} item={readingNote(focus)} />
  </>

  return (
    <>
      <div className="between">
        <small>{locationLabel(article, p)} · 句解</small>
        <Collect ctx={ctx} item={readingNote(focus)} />
      </div>
      {line.status === 'ready' ? <SentenceGuide {...{article,focus,ctx,line,preview}} /> : <blockquote lang="ja">{selected}</blockquote>}
      {translation && <><h3>{selected === article.snapshot.paragraphs[p] ? '参考译文' : '所在段落译文'}</h3>
      <p>{translation}</p></>}

      {structure && (
        <>
          <h3>{line.status === 'ready' ? '原文讲解' : '句子结构'}</h3>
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
    </>
  )
}

function Layers({ focus, ctx, article }) {
  const seed = focus.layerSeed ?? focus.raw[0]
  const choices = useMemo(() => readingLayers(article, seed), [article, seed])
  const first = focus.originalFocus ?? focus
  return (
    <div className="readingLayers" aria-label="讲解范围">
      <button aria-pressed={!focus.originalFocus} onClick={() => ctx.pick(first)}>
        原选区 · {seed.quote.length > 12 ? seed.quote.slice(0, 12) + '…' : seed.quote}
      </button>
      {choices.map(({ label, result }, i) => (
        <button
          key={i}
          aria-pressed={focus.layerIndex === i}
          onClick={() => ctx.pick({ ...result, layerSeed: seed, originalFocus: first, layerIndex: i })}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
function Detail({ focus, ctx, line, preview }) {
  const { pick } = ctx
  if (!focus)
    return (
      <>
        <h2>试着划一划</h2>
        <p>点按带下划线的表达，或选中一部分，查看本句的读音、意思和用法。</p>
      </>
    )
  const article = book(focus.articleId),
    p = focus.raw[0].p
  if (focus.paragraphGuide) return <Guide {...{ article, focus, ctx, line, preview }} />
  if (!focus.target) {
    const gloss = focus.gloss
    const a = { ...focus, expanded: focus.expanded ?? focus.raw }
    const raw = focus.raw[0]
    const token = !gloss && !focus.candidates.length && line.tokens.find((t) =>
      t.start <= raw.start && t.end >= raw.end && t.pos !== '記号' && t.kana)

    return (
      <>
        <small>
          {gloss ? '原文用法 · 仅供本句参考' : focus.candidates.length ? '需要更多语境'
            : token ? '自动分词 · 词义待核' : '暂无对应标注'}
        </small>
        <h2 lang="ja" className={token ? 'tokenHeading' : undefined}>{gloss?.lemma || focus.raw[0].quote}</h2>
        {token && (
          <div className="tokenHint">
            <b lang="ja">{token.quote === raw.quote ? token.kana : token.quote + '（' + token.kana + '）'}</b>
            <p>{[token.pos, token.form, token.base !== token.quote && '原形 ' + token.base].filter(Boolean).join(' · ')}</p>
            {token.quote !== raw.quote && (
              <button onClick={() => pick({
                ...readingSelection(article, p, token.start, token.end), examples: focus.examples,
              })}>选中完整词「{token.quote}」</button>
            )}
          </div>
        )}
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
              (focus.raw[0].start !== c.expanded[0].start || focus.raw[0].end !== c.expanded.at(-1).end) && (
                <button onClick={() => pick(inspect(article, p, c.expanded[0].start, c.expanded.at(-1).end))}>
                  查看「{quote(c)}」
                </button>
              )}
          </div>
        ))}
        {!gloss && !token && !focus.candidates.length && (
          <p>
            {article.labels || article.jlpt
              ? '可在知识库查找相同写法，也可以直接保存选区。'
              : '未找到可确认的用法。试试选中带下划线的词，或先把原句存下来。'}
          </p>
        )}
        <blockquote>
          <Sentence source={a} />
        </blockquote>
        <p>{article.translations[p]}</p>
        <Collect ctx={ctx} item={readingNote(focus)} />
      </>
    )
  }
  const id = tabId(focus),
    entry = usage(id),
    c = focus.candidates[0]
  const comparison = contrast(id)
  const related = entries.filter(
    (x) =>
      (family(id) === 'H' ? x.target.entryId === entry.target.entryId : family(tabId(x)) === family(id)) &&
      tabId(x) !== id,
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
      {article.translations[p] && <details className="usage">
        <summary>对照本段译文</summary>
        <p>{article.translations[p]}</p>
      </details>}
      <Collect ctx={ctx} item={readingNote(focus)} focus={focus} />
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
          {article.title} · {locationLabel(article, p)} · v{focus.articleVersion} · {id}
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
    [size, resize] = useState(() => Number(localStorage.getItem('edition.size')) || 21)
  useEffect(() => {
    localStorage.setItem('edition.size', String(size))
  }, [size])
  const parent = book(article.parentId) ?? article
  const [, refreshPlace] = useState(0)
  const place = bookmark(parent.snapshot)
  function savePlace(p) {
    const { articleId, articleVersion } = parent.snapshot
    const key = 'edition.place.' + articleId
    try {
      if (place === p) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify({ version: articleVersion, p }))
      refreshPlace((n) => n + 1)
      ctx.say(place === p ? '已移除书签' : '已保存书签，可从首页继续阅读')
    } catch {
      ctx.say('浏览器存储不可用，未能保存书签')
    }
  }
  const sequence = parent.jlpt ? passages.filter(a=>a.exam.slice(0,2)===parent.exam.slice(0,2)) : library
  const questions = book(parent.snapshot.articleId + '-questions')
  const [wide, setWide] = useState(
    () => typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1000px)').matches,
  )
  const [together, pair] = useState(true)
  useEffect(()=>{if(parent.jlpt && mode==='双语')setMode('精读')},[parent,mode])
  const split = wide && !!questions && together
  useEffect(() => {
    const m = matchMedia('(min-width: 1000px)')
    const sync = () => setWide(m.matches)
    m.addEventListener('change', sync)
    return () => m.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    remember(parent.snapshot.articleId)
  }, [parent])
  const detailBook = book(focus?.articleId) ?? article
  const lookup = useReadingTerms(detailBook, focus)
  const raw = focus?.raw[0]
  const unannotated = detailBook.jlpt && raw && !focus.gloss && !focus.target && (!focus.paragraphGuide || focus.teaching)
  const containing = (hit) => hit.start <= raw.start && hit.end >= raw.end
  const expression = unannotated && lookup.expressions.find((hit) => hit.markers && containing(hit))
  const full = unannotated && (lookup.words.find(containing) ?? lookup.expressions.find(containing))
  const lesson = lookup.match?.main
  const emphasis = ((unannotated || focus?.teaching) && lesson) || expression || full
  const [syntax, preview] = useState(null)
  const displayed = syntax && syntax.focus === focus ? { ...focus, syntaxSpans: syntax.spans } : emphasis ? {
    ...focus,
    ...(focus.teaching && lesson && { expanded: (lesson.markers || [lesson]).map((s) =>
      ({ p: raw.p, start: s.start, end: s.end, quote: s.quote })) }),
    scope: [{ p: raw.p, start: emphasis.start, end: emphasis.end }],
    markers: emphasis.markers?.map((part) => ({ ...part, p: raw.p })),
  } : focus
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
      setSelected({
        source: book(root.dataset.book),
        p: Number(root.dataset.p),
        a,
        b: a + r.toString().length,
      })
    }
    setSelected(null)
    document.addEventListener('selectionchange', track)
    return () => document.removeEventListener('selectionchange', track)
  }, [article, mode, split])
  function pickRange(range, source = range?.source ?? article) {
    if (!range) return ctx.say('请在同一段中划选')
    const { p, a, b } = range
    try {
      ctx.pick(readingSelection(source, p, a, b))
    } catch {
      ctx.say('选区不完整，请重新划选')
    }
  }
  return (
    <>
      <div className="tools readerBar">
        {ctx.directory && <button onClick={ctx.directory}>N1 / N2 / N3 真题选卷</button>}
        <select
          aria-label="切换文章"
          value={parent.snapshot.articleId}
          onChange={(e) => choose(book(e.target.value))}
        >
          {parent.jlpt && <optgroup label={parent.exam}>{sequence.filter(a=>a.exam===parent.exam).map(a=><option key={a.snapshot.articleId} value={a.snapshot.articleId}>{a.zh} · {a.title.split(' · ').at(-1)}</option>)}</optgroup>}
          {['原创短文', 'N2 阅读样本', '专题精读'].map((label, i) => (
            <optgroup label={label} key={label} hidden={i === 1 && !library.some((a) => a.rows)}>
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
        {questions && (
          <div className="switch" aria-label="精读范围">
            <button
              aria-pressed={!split && !article.parentId}
              onClick={() => {
                pair(false)
                choose(parent)
              }}
            >
              正文
            </button>
            <button
              aria-pressed={!split && !!article.parentId}
              onClick={() => {
                pair(false)
                choose(questions)
              }}
            >
              题目
            </button>
            {wide && (
              <button aria-pressed={split} onClick={() => pair(true)}>
                左右对照
              </button>
            )}
          </div>
        )}
        <div className="switch">
          {(parent.jlpt ? ['原文','精读'] : ['原文', '精读', '双语']).map((m) => (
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
      <div className="readerFrame">
        <div
          className={
            split
              ? 'spread paired' + (focus && mode !== '原文' ? ' withDetail' : '')
              : 'spread ' + (mode === '原文' ? 'solo' : '')
          }
        >
          {(split ? [parent, questions] : [article]).map((article) => {
            const points = hints(article)
            const selectedFocus = focus?.articleId === article.snapshot.articleId ? displayed : null
            const fullLine = (p, t) => pickRange({ p, a: 0, b: t.length }, article)
            return (
              <article
                key={article.snapshot.articleId}
                className={article.labels ? 'paperQuestions' : 'paperBody'}
                aria-label={article.labels ? '题目与选项' : '阅读正文'}
              >
                {article.labels ? (
                  <div className="questionHeader">
                    <b>题目与选项</b>
                    <small>
                      {article.labels.length / 5} 题　{mode !== '原文' && (parent.jlpt ? '点题号或序号精读' : '点题号或序号看译文')}
                    </small>
                  </div>
                ) : (
                  <div className="hero">
                    <small>
                      {parent.source ?? (parent.rows ? 'N2 阅读样本' : '知読原创')}　/　
                      {article.labels
                        ? article.labels.length / 5 + ' 道题'
                        : (article.jlpt ? article.layout.at(-1).p + 1 : article.snapshot.paragraphs.length) + ' 段'}
                    </small>
                    <h1 lang="ja">{article.title}</h1>
                    <span>{article.zh}</span>{" "}
                    {parent.warning && <p role="note">{parent.warning}</p>}
                    {parent.jlpt && <div className="paperActions">
                      <button className="primary" onClick={() => ctx.practice(parent)}>本篇作答</button>
                      {!fullEdition && <a href={'/?view=read&passage=' + parent.snapshot.articleId}>限时训练 ↗</a>}
                    </div>}
                    {!parent.jlpt && !!article.questions?.length && <button onClick={() => ctx.move(4)}>去练习目录</button>}
                  </div>
                )}
                <div className="pages" style={{ '--size': size + 'px' }}>
                  {!article.labels && mode !== '原文' && (
                    <div className="tip">
                      {parent.jlpt
                        ? fullEdition ? '划选词句查词或收藏。点「本篇作答」可标记疑难词句，交卷后复盘。' : '划选查词与收藏。限时训练使用独立的错题记录。'
                        : '点击或划选查词 · '+points.length+' 处关联表达 · 段末可逐词读解'}
                    </div>
                  )}
                  <PassageRows lines={article.snapshot.paragraphs} layout={article.layout}>{(t, p) => (
                    <section
                      className={'passage' + (article.labels ? ' questionLine' : '')}
                      key={p}
                      data-active={selectedFocus?.raw[0].p === p || undefined}
                      id={'para-' + article.snapshot.articleId + '-' + p}
                    >
                      {article.labels ? (
                        <button
                          aria-label={article.labels[p] + (parent.jlpt ? ' 精读' : ' 查看译文与词义')}
                          className="qNumber"
                          disabled={mode === '原文'}
                          onClick={() => fullLine(p, t)}
                        >
                          {p % 5 || article.labels[p].split(' ')[1]}
                        </button>
                      ) : (
                        <small>{String((article.layout?.[p]?.p ?? p) + 1).padStart(2, '0')}</small>
                      )}
                      <Paragraph
                        {...{ p, article, points }}
                        visible={mode !== '原文'}
                        focus={mode === '原文' ? null : selectedFocus}
                        onPick={(r) => {
                          if (mode !== '原文') pickRange(r, article)
                        }}
                      />
                      {mode === '双语' && <div className="zh">{article.translations[p]}</div>}
                      {!article.labels && !article.layout?.[p]?.columns && mode !== '原文' && (
                        <button className="textBtn" onClick={() => fullLine(p, t)}>
                          {locationLabel(article, p)} · {parent.jlpt ? '整段精读' : '句解与逐词标注'}
                        </button>
                      )}
                      {!article.labels && !article.layout?.[p]?.columns && (
                        <button
                          className="textBtn placeBtn"
                          aria-pressed={place === p}
                          aria-label={(place === p ? '移除' : '添加') + '第' + (p + 1) + '段书签'}
                          onClick={() => savePlace(p)}
                        >
                          {place === p ? '已加书签' : '读到这里'}
                        </button>
                      )}
                      <div className="marginSlot" />
                    </section>
                  )}</PassageRows>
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
                  {(!split || !article.labels) && (
                    <>
                      <ReadSeal id={parent.snapshot.articleId} />
                      <div className="between foot">
                        <button
                          onClick={() =>
                            choose(sequence[(sequence.indexOf(parent) + sequence.length - 1) % sequence.length])
                          }
                        >
                          ← 上一篇
                        </button>
                        <button
                          onClick={() => choose(sequence[(sequence.indexOf(parent) + 1) % sequence.length])}
                        >
                          下一篇 →
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </article>
            )
          })}
          {mode !== '原文' && focus && (
            <Annotation theme={ctx.space} focus={focus} split={split}>
              <aside id="detail" className="card">
                {focus && (
                  <div className="between">
                    <small>{locationLabel(detailBook, focus.raw[0].p)}</small>
                    <button onClick={() => ctx.pick(null)}>收起讲解</button>
                  </div>
                )}
                {focus.graphOrigin && <button className="returnExamples" onClick={()=>ctx.learn(focus.graphOrigin)}>← 返回「{focus.graphOrigin.query}」{exampleLabel}对照</button>}
                {focus.examples && (
                  <button className="returnExamples" onClick={() => ctx.learn({
                    id: focus.examples.id, query: focus.examples.query, examples: focus.examples,
                    teachingKey: focus.examples.teachingKey, fromNote: focus.examples.fromNote,
                    source: focus.examples.source, returnTo: focus.examples.returnTo ?? focus.examples.source,
                  })}>← 返回「{focus.examples.query}」{exampleLabel}用例</button>
                )}
                {focus.syntaxParent && <button className="backSyntax" onClick={()=>ctx.pick(focus.syntaxParent)}>← 返回句子结构</button>}
                {focus.unitParent && <button className="backUnits" onClick={()=>ctx.pick(focus.unitParent)}>← 返回逐词精读</button>}
                <Layers article={detailBook} {...{ focus, ctx }} />
                {lookup.line.retry && (
                  <div className="lineRetry" role="status">
                    <small>句子结构未能载入，可继续查词和收藏。{fullEdition && '若重试仍失败，保存编辑后刷新页面检查登录和版本。'}</small>
                    <button onClick={lookup.line.retry}>重试句解</button>
                  </div>
                )}
                <Teaching key={'units-' + JSON.stringify([focus.articleId, focus.raw])}
                  article={detailBook} {...{ focus, ctx, lookup }} />
                {lesson && (focus.target || focus.gloss) ?
                  <details className="unitAnalysis" key={JSON.stringify(focus.raw)}>
                    <summary>{focus.target ? '查看本句用法、易混辨析与复习' : '查看篇内注解'}</summary>
                    <Detail preview={preview} line={lookup.line} {...{ focus, ctx }} />
                  </details> : !(unannotated && (full || lesson)) &&
                  <Detail preview={preview} line={lookup.line} key={'detail-' + JSON.stringify([focus.articleId, focus.raw])} {...{ focus, ctx }} />}
                <ReadingLinks key={'links-' + JSON.stringify([focus.articleId, focus.raw])}
                  article={detailBook} {...{ focus, ctx, lookup }} />
                {unannotated && (full || lesson) && (
                  <details className="rawNote">
                    <summary>只保存我划的「{raw.quote}」</summary>
                    <Collect ctx={ctx} item={readingNote(focus)} />
                  </details>
                )}
                <Tutor key={'tutor-' + JSON.stringify([focus.articleId, focus.raw])}
                  article={detailBook} focus={focus} />
                {focus && (
                  <button
                    className="return"
                    onClick={() =>
                      document
                        .getElementById('para-' + focus.articleId + '-' + focus.raw[0].p)
                        ?.scrollIntoView({ block: 'center' })
                    }
                  >
                    ↑ 返回{locationLabel(detailBook, focus.raw[0].p)}
                  </button>
                )}
              </aside>
            </Annotation>
          )}
        </div>
      </div>
    </>
  )
}

function Empty({ ctx }) {
  return (
    <section className="card empty">
      <h2>从一句原文开始</h2>
      <p>精读中已确认用法的收藏会进入今日复习。普通笔记单独保留。</p>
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
                        },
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
      <p>复习卡 {cards.length} 项　·　FSRS 6</p>
      {ctx.space === 'fuji' && (
        <Ascent
          waiting={queue.length}
          late={queue.filter((c) => c.due && c.due < now).length}
          hasCards={!!cards.length}
        />
      )}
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
    if (panel.closest('.marginSlot')) {
      const line = panel.closest('.passage')
      if (panel.getBoundingClientRect().top > innerHeight * 0.72) line.scrollIntoView({ block: 'start' })
    } else if (getComputedStyle(panel).position === 'fixed') {
      const word =
        document.querySelector('.passage[data-active] .picked') ??
        document.querySelector('.passage[data-active]')
      if (word) {
        const r = word.getBoundingClientRect()
        if (r.bottom > panel.getBoundingClientRect().top - 12 || r.top < 0)
          window.scrollBy(0, r.top - innerHeight * 0.24)
      }
    } else if (matchMedia('(max-width: 830px)').matches && getComputedStyle(panel).position !== 'fixed')
      panel.scrollIntoView({ block: 'start' })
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
        备份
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
          包含已保存的收藏、笔记、出处、暂存原句和复习历史。答卷和存疑标记请在「练习 →
          最近练习」单独备份。文件未加密，请妥善保管，只导入自己的备份。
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
                    notebook: '分类笔记',
                    favorites: '原有学习卡',
                    paused: '其中暂停',
                    sources: '出处',
                    notes: '学习卡批注',
                    clips: '旧版暂存',
                    rows: '回忆评分',
                  }).map(([k, v]) => (
                    <tr key={k}>
                      <th scope="row">{v}</th>
                      <td>{preview.before[k] ?? 0}</td>
                      <td>{preview.incoming[k] ?? 0}</td>
                      <td>{preview.after[k] ?? 0}</td>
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
  const motion = useMotion()
  const [space, changeSpace] = useSpace()
  const initialBook = book(location.hash.slice(1)) ?? book(recent()[0]) ?? library[0]
  useEffect(() => {
    function route() {
      const a = book(location.hash.slice(1))
      setTab(
        !location.hash || location.hash === '#home'
          ? 5
          : location.hash === '#review'
            ? 3
            : location.hash === '#practice'
              ? 4
              : location.hash === '#library'
                ? 1
                : location.hash === '#notes'
                  ? 2
                  : 0,
      )
      if (a) choose(a)
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  const [tab, setTab] = useState(
      !location.hash || location.hash === '#home'
        ? 5
        : location.hash === '#review'
          ? 3
          : location.hash === '#practice'
            ? 4
            : location.hash === '#library'
              ? 1
              : location.hash === '#notes'
                ? 2
                : 0,
    ),
    [article, chooseBook] = useState(initialBook),
    [focus, setFocus] = useState(null)
  const [directory, showDirectory] = useState(false)
  const [practiceVersion, remount] = useState(0)
  const [attempt, setAttempt] = useState(null)
  function practice(a) {
    const id = startLocalPaper(a)
    showDirectory(false)
    setAttempt(id)
    remount(n=>n+1)
    move(4)
  }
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
      return true
    } catch (e) {
      fail('保存失败。' + e.message)
    } finally {
      busy.current = false
    }
  }
  function move(t) {
    history.replaceState(
      null,
      '',
      location.pathname +
        location.search +
        (t === 5
          ? '#home'
          : t === 3
            ? '#review'
            : t === 4
              ? '#practice'
              : t === 1
                ? '#library'
                : t === 2
                  ? '#notes'
                  : '#' + article.snapshot.articleId),
    )
    setTab(t)
    setCurrent(null)
    window.scrollTo(0, 0)
  }
  function choose(a) {
    history.replaceState(null, '', location.pathname + location.search + '#' + a.snapshot.articleId)
    chooseBook(a)
    setFocus(null)
    window.scrollTo(0, 0)
  }
  function jump(a) {
    try {
      const replayed = confirm(a)
      const { p, start, end } = a.raw[0]
      const note =
        (a.cardId || a.readingClip) &&
        nearby(book(a.articleId), p, start, end).find(
          (h) =>
            (!a.cardId || h.card.id === a.cardId) &&
            a.expanded.length === 1 &&
            h.span.start === a.expanded[0].start &&
            h.span.end === a.expanded[0].end,
        )
      const hit = note
        ? contextNote(note, a.raw)
        : replayed.target && !a.readingClip
          ? replayed
          : readingSelection(book(a.articleId), p, start, end)
      move(0)
      history.replaceState(null, '', location.pathname + location.search + '#' + a.articleId)
      chooseBook(book(a.articleId))
      const rememberSurface = book(a.articleId).jlpt && a.cardId && a.expanded?.length && !hit.target
      setFocus(a.teaching ? { ...hit, teaching: a.teaching, expanded: hit.target ? hit.expanded : a.expanded, examples: a.examples } :
        a.graphOrigin ? {...hit, graphOrigin:a.graphOrigin, markers:a.markers??hit.markers} : rememberSurface ? {
        ...hit, expanded: a.expanded, examples: a.examples, markers: a.markers ?? hit.markers,
      } : a.examples ? { ...hit, examples: a.examples } : hit)
      requestAnimationFrame(() => {
        document.getElementById('para-' + a.articleId + '-' + a.raw[0].p)?.scrollIntoView({ block: 'center' })
        showPanel()
      })
    } catch {
      say('原文版本已变化，未自动定位')
    }
  }
  const notes = useMemo(() => listNotes(data), [data])
  const ctx = {
    directory: passages.length ? () => showDirectory(true) : null,
    practice: a => { try { practice(a) } catch(e) { say(e.message) } },
    attempt,
    setAttempt,
    space,
    ...state,
    notes,
    data,
    ready,
    now,
    save,
    say,
    move,
    jump,
    pick: (r) => {
      if (r && r.articleId !== article.snapshot.articleId) chooseBook(book(r.articleId))
      setFocus(r)
      showPanel()
    },
    openNote: (id) => {
      move(2)
      setCurrent(id)
    },
    learn: (id) => {
      const lookup = typeof id === 'string' ? { query: usage(id)?.lemma ?? id } : id
      const target = lookup?.returnTo ? { ...lookup, returnTo: {
        ...selectionAnchor(lookup.returnTo), teaching: lookup.returnTo.teaching,
      } } : lookup
      move(1)
      setCurrent(target)
    },
  }
  return (
    <>
      <header>
        <div className="shell">
          <div className="brand">
            {space === 'fuji' ? (
              <svg width="48" height="36" viewBox="0 0 52 36" aria-hidden>
                <circle fill="#f15b40" cx="35" cy="10" r="7" />
                <path
                  d="M1 30Q13 25 21 10L28 10Q36 25 51 30H1M13 24L21 19 24 22 28 18 38 24"
                  stroke="white"
                  strokeWidth="1.8"
                  fill="none"
                />
              </svg>
            ) : (
              <Icon name="精读" />
            )}
            知読
          </div>
          <nav aria-label="学习导航">
            {[5, 0, 1, 2, 3, 4].map((i) => {
              const t = tabs[i] ?? '首页'
              return (
                <button key={t} aria-current={tab === i ? 'page' : undefined} onClick={() => move(i)}>
                  <Icon name={t} />
                  {t}
                  {i === 3 && !!state.queue.length && <sup>{state.queue.length}</sup>}
                </button>
              )
            })}
          </nav>
          {space === 'desk' && (
            <Shelf
              parent={book(article.parentId) ?? article}
              choose={(a) => {
                move(0)
                choose(a)
              }}
            />
          )}
          <ThemeSettings {...{ space, changeSpace, motion }} />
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
      <main className="shell" data-screen={tab}>
        {error && (
          <div role="alert">
            {error} <button onClick={reload}>重新读取</button>
          </div>
        )}
        {attempt && tab !== 4 && (
          <button className="backAttempt" onClick={() => move(4)}>
            ← 返回练习答卷
          </button>
        )}
        {tab === 5 ? (
          <Home
            {...{ ctx, article }}
            open={(a) => {
              move(0)
              choose(a)
              const p = bookmark(a.snapshot)
              if (p !== null)
                requestAnimationFrame(() => {
                  document
                    .getElementById('para-' + a.snapshot.articleId + '-' + p)
                    ?.scrollIntoView({ block: 'center' })
                })
            }}
          />
        ) : tab === 0 ? (
          <Reader {...{ article, focus, ctx, choose }} />
        ) : tab === 1 ? (
          <Dictionary ctx={ctx} initial={current} {...{ Sentence, showPanel }} />
        ) : tab === 2 ? (
          <Notebook ctx={ctx} Sentence={Sentence} initial={current} />
        ) : tab === 3 ? (
          <Review ctx={ctx} />
        ) : (
          <Practice key={practiceVersion} ctx={ctx} />
        )}
        {directory && <ExamDirectory current={book(article.parentId) ?? article} close={()=>showDirectory(false)}
          read={a=>{ showDirectory(false); move(0); choose(a) }} practice={practice} />}
        <footer>知読 · v1.3{personalEdition ? " 个人版" : ""}　/　记录仅保存在此浏览器，与原账户分开。清理网站数据会移除记录。</footer>
      </main>
      {notice && <div className="editionNotice" role="status">{notice}</div>}
    </>
  )
}
const root = import.meta.hot?.data.root ?? createRoot(document.getElementById('root'))
if (import.meta.hot) import.meta.hot.data.root = root
async function mount() {
  // The static preview on 4194 has no API. Its original articles work offline.
  const local = library.some((a) => a.rows) && ['localhost', '127.0.0.1'].includes(location.hostname) &&
    location.port !== '4194'
  // Validate saved anchors only after their reference texts are available.
  // The standalone personal edition never contacts either archive endpoint.
  if (fullEdition || local) {
    root.render(<main className="archiveLoad" role="status">正在载入 N1 / N2 / N3 真题目录和原文…</main>)
    try {
      let payload
      if (fullEdition) payload = await loadFullArchive()
      else {
        const response = await fetch('/api/edition-jlpt', { signal: AbortSignal.timeout(10000) })
        if (!response.ok) throw Error()
        payload = await response.json()
      }
      if (!payload.audit) throw Error()
      registerArchive(payload)
      document.title = '知読 · v1.3 · 日语精读'
    } catch (error) {
      root.render(
        <main className="archiveLoad">
          <h1 role="alert">{error.message === '登录已过期' ? '登录已过期' : '真题目录未能载入'}</h1>
          <p>为避免原文错位，已暂停读取笔记和答卷。本机记录仍保留。</p>
          <button className="primary" onClick={mount}>重试加载</button>
          {fullEdition && <button onClick={() => location.reload()}>刷新并检查登录</button>}
        </main>,
      )
      return
    }
  }
  root.render(<App />)
}
mount()
