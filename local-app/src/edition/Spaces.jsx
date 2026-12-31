import React, { useState, useLayoutEffect, useRef } from 'react'
import license from './OFL.txt?raw'
import { createPortal } from 'react-dom'
import { library, book } from './lookup.mjs'
import { passages, audit } from './jlpt.mjs'
import { fullEdition } from './reading-pack.mjs'

const spaces = {
  study: ['书房', '页边批注'],
  desk: ['工作台', '篇目索引与对照栏'],
  journal: ['杂志', '段落内讲解'],
  fuji: ['富士山', '四季山景与登山进度'],
}
const key = 'chidoku.edition.theme'
export function recent() {
  try {
    const ids = JSON.parse(localStorage.getItem('edition.recent'))
    return Array.isArray(ids) ? ids.filter(id => book(id)) : []
  } catch {
    return []
  }
}
export function remember(id) {
  try {
    localStorage.setItem(
      'edition.recent',
      JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 8)),
    )
  } catch {}
}
function revealSelection() {
  // The mobile sheet must leave the selected text visible above its top edge.
  const sheet = document.querySelector('.annotationRail #detail')
  const selected = document.querySelector('.passage[data-active] .picked')
  if (sheet && selected && getComputedStyle(sheet).position === 'fixed') {
    const rect = selected.getBoundingClientRect()
    if (rect.bottom > sheet.getBoundingClientRect().top - 10 || rect.top < 0)
      window.scrollBy(0, rect.top - innerHeight * 0.24)
  }
}
export function useSpace() {
  const [space, set] = useState(() =>
    Object.hasOwn(spaces, localStorage.getItem(key)) ? localStorage.getItem(key) : 'study',
  )
  const position = useRef()
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = space
    try {
      localStorage.setItem(key, space)
    } catch {}
    const saved = position.current
    if (saved) {
      const shift = saved.node.getBoundingClientRect().top - saved.y
      const panel = saved.node.closest('.paired article')
      if (panel) panel.scrollTop += shift
      else window.scrollBy(0, shift)
      position.current = null
    }
    revealSelection()
  }, [space])
  return [
    space,
    (next) => {
      if (next === space) return revealSelection()
      const lines = [...document.querySelectorAll('.passage')].filter((el) => {
        const r = el.getBoundingClientRect()
        return r.bottom > 0 && r.top < innerHeight
      })
      const node = lines.find((el) => el.dataset.active) || lines[0]
      if (node) position.current = { node, y: node.getBoundingClientRect().top }
      set(next)
    },
  ]
}
export function ThemeSettings({ space, changeSpace, motion }) {
  const dialog = useRef()
  return (
    <>
      <button className="spaceOpen" aria-label="阅读设置与主题" onClick={() => dialog.current.showModal()}>
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden
        >
          <path d="M3 7h5m4 0h9M3 17h10m4 0h4" />
          <circle cx="10" cy="7" r="2" />
          <circle cx="15" cy="17" r="2" />
        </svg>
        {spaces[space][0]}
      </button>
      <dialog ref={dialog} className="spaceDialog" aria-label="阅读设置">
        <div className="between">
          <h2>阅读空间</h2>
          <button onClick={() => dialog.current.close()}>关闭</button>
        </div>
        {Object.entries(spaces).map(([id, [title, body]]) => (
          <button
            key={id}
            className={'look ' + id}
            aria-pressed={space === id}
            onClick={() => {
              dialog.current.close()
              changeSpace(id)
            }}
          >
            <i aria-hidden />
            <span>
              <b>{title}</b>
              <small>{body}</small>
            </span>
            {space === id && '✓'}
          </button>
        ))}
        <label>
          <input type="checkbox" checked={!motion.still} disabled={motion.reduce} onChange={motion.toggle} />
          {motion.reduce ? '系统已启用减少动效' : '界面动效'}
        </label>
        {!!passages.length && !fullEdition && <div className="examRoutes">
          <h3>其他学习入口</h3>
          <a href="/?view=jlpt">限时训练与错题本</a>
          <a href="/?view=203">考研日语 203</a>
          <small>这两个入口使用原账户或游客记录，与四主题笔记分开保存。</small>
        </div>}
        <details>
          <summary>日文字体许可</summary>
          <pre>{license}</pre>
        </details>
      </dialog>
    </>
  )
}
// Keep a single portal container while relocating the explanation. Remounting Tutor loses drafts.
export function Annotation({ theme, focus, split, children }) {
  const [host] = useState(() => document.createElement('div'))
  const rail = useRef()
  useLayoutEffect(() => {
    const line = document.getElementById('para-' + focus.articleId + '-' + focus.raw[0].p)
    const slot = theme === 'journal' && line?.querySelector('.marginSlot')
    const target = slot || rail.current
    const top = host.firstElementChild?.scrollTop
    target.append(host)
    if (top) host.firstElementChild.scrollTop = top
    return () => host.remove()
  }, [theme, focus, split, host])
  return (
    <>
      <div className="annotationRail" ref={rail} />
      {createPortal(children, host)}
    </>
  )
}
export function Shelf({ parent, choose }) {
  return (
    <div className="sideIndex">
      <small>篇目索引 · {parent.jlpt ? parent.exam : library.length}</small>
      {(parent.jlpt ? passages.filter(a=>a.exam===parent.exam) : library).map((a) => (
        <button
          key={a.snapshot.articleId}
          aria-current={a === parent ? 'true' : undefined}
          onClick={() => choose(a)}
        >
          {a.title}
        </button>
      ))}
    </div>
  )
}
export function bookmark({ articleId, articleVersion, paragraphs }) {
  try {
    const saved = JSON.parse(localStorage.getItem('edition.place.' + articleId))
    if (saved?.version === articleVersion && Number.isInteger(saved.p) && paragraphs[saved.p]) return saved.p
  } catch {}
  return null
}

export function Home({ ctx, article, open }) {
  const history = recent().map(book).filter(Boolean)
  const a = book(article.parentId) ?? article
  const place = bookmark(a.snapshot)
  const rows = [...new Set([...history, ...library])].filter((x) => x !== a)
  return (
    <div className="spaceHome">
      <section className="cover">
        <div className="intro">
          <small>
            {place !== null
              ? '书签 · 第 ' + (place + 1) + ' 段'
              : history.includes(a)
                ? '最近阅读'
                : '今日精读'}
            　/　{a.snapshot.paragraphs.length} 段
          </small>
          <h1 lang="ja">{a.title}</h1>
          <span>{a.zh}</span>
          <p lang="ja">{a.snapshot.paragraphs[place ?? 0]}</p>
          <button className="primary" onClick={() => open(a)}>
            {history.includes(a) ? '继续阅读' : '开始阅读'}　→
          </button>
        </div>
        <div className="print" aria-hidden />
      </section>
      <section className="shelfList">
        {ctx.directory && audit && (
          <div className="directoryTitle archiveEntry">
            <div>
              <h2>真题阅读</h2>
              <small>{audit.exams.total} 场 · {passages.length} 篇 · {audit.reading.totalQuestions.toLocaleString('zh-CN')} 题</small>
            </div>
            <button onClick={ctx.directory} aria-haspopup="dialog">N1 / N2 / N3 真题选卷</button>
          </div>
        )}
        <h2>{ctx.directory ? (history.length ? '最近阅读与精选' : '精选阅读') : '阅读目录'}</h2>
        {rows.slice(0, 5).map((x, i) => (
          <button key={x.snapshot.articleId} onClick={() => open(x)}>
            <i>{String(i + 1).padStart(2, '0')}</i>
            <b lang="ja">{x.title}</b>
            <span>{x.zh}</span>
            <small>
              {localStorage.getItem('fuji.read.edition.' + x.snapshot.articleId)
                ? '已读'
                : history.includes(x)
                  ? '最近读过'
                  : x.snapshot.paragraphs.length + ' 段'}
            </small>
          </button>
        ))}
        {rows.length > 5 && (
          <details>
            <summary>其余 {rows.length - 5} 篇</summary>
            {rows.slice(5).map((x, i) => (
              <button key={x.snapshot.articleId} onClick={() => open(x)}>
                <i>{String(i + 6).padStart(2, '0')}</i>
                <b lang="ja">{x.title}</b>
                <span>{x.zh}</span>
                <small>{x.snapshot.paragraphs.length} 段</small>
              </button>
            ))}
          </details>
        )}
      </section>
      <section className="today">
        <h2>今日复习</h2>
        <strong>{ctx.queue.length}</strong> 项待复习
        <p>
          {ctx.notes.length} 条笔记　·　{ctx.cards.length} 张复习卡
        </p>
        <button onClick={() => ctx.move(ctx.queue.length ? 3 : 2)}>
          {ctx.queue.length ? '开始复习' : '打开笔记'}　→
        </button>
      </section>
    </div>
  )
}
