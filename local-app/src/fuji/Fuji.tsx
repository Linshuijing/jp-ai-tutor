import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Article } from '../types'
import { fetchPointDetail, type PointDetailPayload, type PointListItem } from '../lib/points'
import { loadQbank } from '../lib/qbank'
import { loadQuizRecords } from '../lib/quizStore'
import { position, render, tier, type Peak } from './terrain'
import './fuji.css'

type Page =
  | '203'
  | 'read'
  | 'quiz'
  | 'analysis'
  | 'exam'
  | 'map'
  | 'settings'
  | 'library'
  | 'notes'
  | 'review'
type Props = {
  map: boolean
  articles: Article[]
  points: PointListItem[]
  go: (key: Page) => void
  read: (a: Article) => void
  jump: (id: string, s: number, e: number) => void
  drill: (p: PointListItem) => void
  request?: string
  classic: () => void
  error?: string | null
}
const names = [
  '絵画の東西',
  '臓器移植',
  '情報の波',
  '新人類',
  '思いを伝える',
  '翻訳の力',
  '父の教え',
  '心の力',
  '小学校の授業',
  '幸福と不幸',
  '日本の祝日',
  '電車の中で',
  '日本の風土',
  '人生の分かれ道',
  '帰国のあと',
  '地球の未来',
  '科学者の世界',
  '異国の道具',
  '好きと嫌い',
  '秋の月',
  '人生の山道',
  '祭りと遊び',
  '機械と社会',
  '忙しい日々',
  '若さと失敗',
  '五線紙の上で',
  '馬車の中で',
  '地球の形',
  '就職を前に',
  '人の話を聞く',
  '関西の言葉',
  '文字の誕生',
  '日本の新聞',
  '人生の先生',
  'ソ連の時代',
  '医者と患者',
  '動物の知恵',
  '崖の上の家',
  '海外のお正月',
  '猫の名前',
  '民話と心',
  '流れに逆らう',
  '二つの教室',
  '美しい言葉',
  '敬語と心',
  '春の訪れ',
  '生老病死',
  '入院の日々',
  '自分の道',
  '掃除当番',
  '海外の休日',
  '日本人の返事',
  '電話の作法',
  '畳の暮らし',
  '写真と歴史',
  '日本語の由来',
  '場面と理解',
  '物との関係',
  '食べること',
  '山の七合目',
  '和の思想',
  '災害への備え',
  '賢さと脳',
  '朝顔の鉢',
  '小さなミス',
  '生きる時間',
  '書物と経験',
  '友人の故郷',
  '食と健康',
  '領域の感覚',
  '自然と社会',
  'ヨイの結婚',
]
const icons = {
  next: 'M4 12h16m-7-7 7 7-7 7',
  prev: 'M20 12H4m7-7-7 7 7 7',
  menu: 'M3 6h18M3 12h18M3 18h18',
  close: 'M5 5l14 14M5 19 19 5',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M19 5l-1.5 1.5M5 19l1.5-1.5M19 19l-1.5-1.5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  reset: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
}
function Icon({ i }: { i: keyof typeof icons }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={icons[i]} />
    </svg>
  )
}
const nav: [Page, string][] = [
  ['203', '首页'],
  ['read', '真题精读'],
  ['map', '考点地图'],
  ['quiz', '专项刷题'],
  ['notes', '笔记'],
]
const more: [Page, string][] = [
  ['exam', '整卷批改'],
  ['analysis', '考情分析'],
  ['library', '知识库'],
  ['review', '复习'],
  ['settings', '学习设置'],
]
export default function Fuji(props: Props) {
  const { map, go } = props
  const [menu, set] = useState(false),
    [off, toggle] = useState(() => localStorage.getItem('fuji.still') === '1')
  const [reduce, pref] = useState(matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)'),
      change = () => pref(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  const still = off || reduce
  const month = new Date().getMonth()
  const season = ['winter', 'spring', 'summer', 'fall'][Math.floor(((month + 1) % 12) / 3)]
  const particles = still ? 0 : navigator.hardwareConcurrency <= 4 ? 4 : 12
  const points = useMemo(() => position(props.points), [props.points])
  return (
    <div
      className={'fuji ' + (map ? 'atlas203' : 'morning ' + season) + (still ? ' still' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') set(false)
      }}
    >
      {!map && (
        <div className="weather" aria-hidden>
          {Array.from({ length: particles }, (_, i) => (
            <i
              key={i}
              style={{
                left: (i % 2 ? 95 : 1) + ((i * 7) % 5) + '%',
                top: ((i * 17) % 90) + '%',
                animationDelay: -i * 1.4 + 's',
                animationDuration: 9 + (i % 6) + 's',
              }}
            />
          ))}
        </div>
      )}
      <header>
        <button className="fbrand" onClick={() => go('203')}>
          <svg width="52" height="36" viewBox="0 0 52 36" aria-hidden>
            <circle fill="#f15b40" cx="35" cy="10" r="7" />
            <path
              d="M1 30Q13 25 21 10L28 10Q36 25 51 30H1M13 24L21 19 24 22 28 18 38 24"
              stroke="white"
              strokeWidth="1.8"
              fill="none"
            />
          </svg>
          知読
        </button>
        <nav>
          {nav.map(([k, v]) => (
            <button
              key={k}
              aria-current={k === (map ? 'map' : '203') ? 'page' : undefined}
              onClick={() => go(k)}
            >
              {v}
            </button>
          ))}
        </nav>
        <div className="fhead">
          <button
            onClick={() => {
              localStorage.setItem('fuji.still', off ? '0' : '1')
              toggle(!off)
            }}
            aria-pressed={!still}
            disabled={reduce}
            title={reduce ? '跟随系统减少动态效果' : off ? '开启动效' : '关闭动效'}
            aria-label="动效"
          >
            <Icon i="sun" />
          </button>
          <button aria-expanded={menu} aria-label="更多功能" onClick={() => set(!menu)}>
            <Icon i={menu ? 'close' : 'menu'} />
          </button>
        </div>
        {menu && (
          <div className="fmenu glass">
            {[...nav, ...more].map(([k, v], i) => (
              <button
                className={i < 5 ? 'compact' : ''}
                key={k}
                onClick={() => {
                  set(false)
                  go(k)
                }}
              >
                {v}
              </button>
            ))}
            <button onClick={props.classic}>{map ? '列表版考点地图' : '学习概览与日历'}</button>
          </div>
        )}
      </header>
      {props.error ? (
        <p role="alert">{props.error}</p>
      ) : map ? (
        <Mountain {...props} peaks={points} still={still} />
      ) : (
        <Home {...props} peaks={points} />
      )}
    </div>
  )
}
function Home({ articles, read, go, peaks }: Props & { peaks: Peak[] }) {
  const now = new Date(),
    day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000)
  const pool = articles
    .filter((a) => a.section === 'reading' && !a.isDemo)
    .sort((a, b) => b.year - a.year || b.passageIndex - a.passageIndex)
  const [step, turn] = useState(0),
    mini = useRef<HTMLCanvasElement>(null)
  const a = pool[(day + 4 + step + pool.length) % pool.length]
  useEffect(() => {
    const el = mini.current
    if (!el) return
    const ro = new ResizeObserver(() => render(el, 0, 1, true, new Set(), [], 0))
    ro.observe(el)
    return () => ro.disconnect()
  }, [a])
  if (!a) return <p>正在载入真题…</p>
  const title = names[(a.year - 2009) * 4 + a.passageIndex - 1] || '今日の一篇'
  function enter() {
    if (!document.startViewTransition || document.querySelector('.fuji.still')) return read(a)
    document.documentElement.classList.add('turnPage')
    const transition = document.startViewTransition(() => flushSync(() => read(a)))
    transition.finished.finally(() => document.documentElement.classList.remove('turnPage'))
  }
  const count = a.paragraphs.join('').replace(/\s/g, '').length
  return (
    <main className="fhome">
      <section className="strip glass">
        <div className="eyelet" />
        <div className="stripTop">
          <span>{step ? '真题精读' : '今日精读'}</span>
          <span>
            {now.getMonth() + 1} 月 {now.getDate()} 日
          </span>
        </div>
        <div className="writing" key={a.id}>
          <span className="seal">二〇三</span>
          <h1 lang="ja">{title}</h1>
          <span>
            {a.year} 年　阅读理解第{'一二三四'[a.passageIndex - 1]}篇
          </span>
        </div>
        <div className="length">
          {count} 字　·　{a.readingQuestions?.length ? a.readingQuestions.length + ' 题' : '原文'}　·　约{' '}
          {Math.ceil(count / 100)} 分钟
        </div>
        <button className="begin" onClick={enter}>
          <Icon i="book" />
          开始精读
          <Icon i="next" />
        </button>
      </section>
      <div className="fturn">
        <button aria-label="上一篇" onClick={() => turn((step + pool.length - 1) % pool.length)}>
          <Icon i="prev" />
        </button>
        <button onClick={() => turn(step ? 0 : 1)}>{step ? '回到今日' : '换一篇'}</button>
        <button aria-label="下一篇" onClick={() => turn((step + 1) % pool.length)}>
          <Icon i="next" />
        </button>
      </div>
      <button className="preview glass" onClick={() => go('map')}>
        <canvas ref={mini} />
        <span>
          <b>考点地图</b>
          <small>
            {articles.filter((a) => !a.isDemo).length} 篇真题　{peaks.length} 个考点
          </small>
        </span>
        <Icon i="next" />
      </button>
    </main>
  )
}
type Camera = { rotation: number; zoom: number; lift: number }
const initialCamera: Camera = { rotation: 0, zoom: 1, lift: 0 }
const clamp = (n: number, l: number, r: number) => Math.min(r, Math.max(l, n))
const short = (p: Peak) =>
  p.name
    .replace(/（.+）$/, '')
    .replace('「に」提示的语法结构', 'に 的句型')
    .replace('与「気」相关的词组', '気 词组')
function Mountain({
  peaks,
  still,
  request,
  drill,
  jump,
  classic,
  articles,
}: Props & { peaks: Peak[]; still: boolean }) {
  const [id, choose] = useState(request || new URLSearchParams(location.search).get('point') || '')
  const current = peaks.find((p) => p.id === id) || peaks[0]
  const [bank, setBank] = useState<Record<string, string[]>>({}),
    [detail, show] = useState<PointDetailPayload | null>(null)
  const [failed, fail] = useState(false),
    [filter, setFilter] = useState(''),
    [query, search] = useState(''),
    [list, open] = useState(false)
  const [camera, move] = useState(initialCamera),
    [hit, page] = useState(0)
  const [pins, place] = useState<NonNullable<ReturnType<typeof render>>>([])
  const frame = useRef(0),
    canvas = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; start: Camera } | null>(null)
  useEffect(() => {
    loadQbank().then((b) => b && setBank(b.byPoint))
    return () => cancelAnimationFrame(frame.current)
  }, [])
  const results = useMemo(() => {
    const rows = loadQuizRecords()
    return new Map(
      peaks.map((p) => {
        const ids = bank[p.id] || [],
          done = ids.filter((k) => rows[k]?.n > 0),
          ok = done.filter((k) => !rows[k].w).length
        return [p.id, { done: done.length, ok, mastered: done.length >= 3 && ok / done.length >= 0.8 }]
      }),
    )
  }, [peaks, bank])
  const white = useMemo(
    () => new Set(peaks.filter((p) => results.get(p.id)?.mastered).map((p) => p.id)),
    [peaks, results],
  )
  useEffect(() => {
    if (!current) return
    const ac = new AbortController()
    show(null)
    fail(false)
    page(0)
    fetchPointDetail(current.id, ac.signal)
      .then((v) => {
        if (!ac.signal.aborted) show(v)
      })
      .catch(() => {
        if (!ac.signal.aborted) fail(true)
      })
    const u = new URL(location.href)
    u.searchParams.set('point', current.id)
    history.replaceState(null, '', u)
    return () => ac.abort()
  }, [current?.id])
  const visible = useMemo(
    () => peaks.filter((p) => p.count && (!filter || tier(p.count) === filter)),
    [peaks, filter],
  )
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const paint = () => {
      const items = render(el, camera.rotation, camera.zoom, false, white, peaks, camera.lift) || []
      const w = el.clientWidth,
        h = el.clientHeight,
        placed: typeof items = []
      for (const item of items.sort((a, b) => Number(b.p === current) - Number(a.p === current))) {
        if (!visible.includes(item.p) || item.x < 22 || item.x > w - 22 || item.y < 22 || item.y > h - 22)
          continue
        if (
          placed.some(
            (t) =>
              Math.hypot(item.x - t.x, item.y - t.y) < 44 ||
              (t.p === current && Math.abs(t.x - item.x) < 65 && Math.abs(t.y - item.y - 31) < 25),
          )
        )
          continue
        placed.push(item)
      }
      place(placed)
    }
    paint()
    const ro = new ResizeObserver(paint)
    ro.observe(el)
    return () => ro.disconnect()
  }, [camera, peaks, white, visible, current])
  function fly(to: Camera) {
    cancelAnimationFrame(frame.current)
    if (still) {
      move(to)
      return
    }
    const start = performance.now()
    function tick(t: number) {
      const k = 1 - Math.pow(1 - clamp((t - start) / 440, 0, 1), 3)
      move({
        zoom: camera.zoom + (to.zoom - camera.zoom) * k,
        rotation: camera.rotation + (to.rotation - camera.rotation) * k,
        lift: camera.lift + (to.lift - camera.lift) * k,
      })
      if (k < 1) frame.current = requestAnimationFrame(tick)
    }
    frame.current = requestAnimationFrame(tick)
  }
  function select(p: Peak) {
    choose(p.id)
    open(false)
    search('')
    if (filter !== tier(p.count)) setFilter('')
    const d = -p.angle - camera.rotation
    fly(
      !p.count
        ? initialCamera
        : {
            rotation: camera.rotation + Math.atan2(Math.sin(d), Math.cos(d)),
            zoom: 1.33,
            lift: p.h * 0.72 - 0.26 * (1 - p.h) - 0.18,
          },
    )
  }
  function zoom(n: number) {
    cancelAnimationFrame(frame.current)
    move((c) => ({ ...c, zoom: clamp(c.zoom * n, 0.75, 2.6) }))
  }
  const labelled: typeof pins = []
  const stats = current && results.get(current.id)
  function examplePriority(h: PointDetailPayload['hits'][number]) {
    if (h.kind !== 'body') return 0
    const complete =
      h.sentence.length <= 92 && !h.sentenceClamped && h.sentence.endsWith('。') && h.matches.length
    return 1 + Number(h.section === 'reading') * 2 + (complete ? 4 : 0)
  }
  const examples = useMemo(
    () =>
      detail?.hits.slice().sort((a, b) => examplePriority(b) - examplePriority(a) || b.year - a.year) || [],
    [detail],
  )
  const sample = examples[hit]
  const text = sample?.sentence || ''
  const pivot = sample?.matches[0]?.start ?? 0
  const length = 92
  const left = Math.max(0, Math.min(pivot - 30, text.length - length))
  const right = left + length
  const years = Object.keys(detail?.byYear || {}).filter((y) => detail!.byYear[y] > 0)
  const maxYear = Math.max(1, ...Object.values(detail?.byYear || {}))
  const [missing, late] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => late(true), 7000)
    return () => clearTimeout(t)
  }, [])
  if (!current) return <p role="status">{missing ? '未能获取考点，请刷新重试' : '正在读取考频…'}</p>
  return (
    <main className="fmap">
      <div className="fmapTitle">
        <div>
          <h1>考点地图</h1>
          <small>
            {articles.filter((a) => !a.isDemo).length} 篇真题 · {peaks.filter((p) => p.count).length}{' '}
            个有记录的考点
          </small>
        </div>
        <button className="glass" onClick={() => open(!list)} aria-expanded={list}>
          全部考点　{peaks.length}　{list ? '−' : '＋'}
        </button>
        {list && (
          <div className="flist glass">
            <input
              type="search"
              placeholder="搜索词形或名称"
              aria-label="搜索考点"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {peaks
              .filter((p) => [p.name, ...p.aliases, ...p.patterns].join(' ').includes(query.trim()))
              .map((p) => (
                <button key={p.id} onClick={() => select(p)}>
                  {p.name}
                  <small>{p.count ? p.count + ' 句' : '暂无命中'}</small>
                </button>
              ))}
            <button onClick={classic}>查看完整分类与手册</button>
          </div>
        )}
      </div>
      <div className="fstage">
        <div
          className="land"
          onPointerDown={(e) => {
            if ((e.target as Element).closest('button')) return
            cancelAnimationFrame(frame.current)
            drag.current = { x: e.clientX, y: e.clientY, start: camera }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (drag.current) {
              const { x, y, start } = drag.current
              move({
                ...start,
                rotation: start.rotation + (e.clientX - x) / 140,
                lift: clamp(
                  start.lift + (e.clientY - y) / (e.currentTarget.clientWidth * 0.45 * start.zoom),
                  -0.56,
                  0.75,
                ),
              })
            }
          }}
          onLostPointerCapture={() => (drag.current = null)}
          onWheel={(e) => zoom(Math.exp(-e.deltaY * 0.001))}
        >
          <canvas ref={canvas} aria-label="富士山考频立体图，拖动旋转，滚轮缩放，也可以从全部考点选择" />
          {pins.map((t) => {
            const w = canvas.current!.clientWidth,
              p = t.p,
              selected = p === current
            const clear = !pins.some(
              (v) =>
                v !== t &&
                Math.abs(t.x - v.x) < Math.min(66, short(p).length * 8 + 23) &&
                Math.abs(t.y - 30 - v.y) < 21,
            )
            const label =
              selected ||
              (clear &&
                labelled.length < (w < 500 ? 4 : 9) &&
                t.x > Math.min(65, short(p).length * 8 + 14) &&
                t.x < w - Math.min(65, short(p).length * 8 + 14) &&
                !labelled.some(
                  (v) => Math.abs(t.x - v.x) < (w < 500 ? 80 : 140) && Math.abs(t.y - v.y) < 53,
                ))
            if (label) labelled.push(t)
            return (
              <button
                key={p.id}
                className={
                  'pin ' +
                  (selected ? 'picked ' : '') +
                  (white.has(p.id) ? 'snow' : p.count >= 160 ? 'red' : '')
                }
                aria-label={p.name + ' ' + p.count + '句'}
                title={p.name}
                onClick={() => select(p)}
                style={{ left: t.x, top: t.y }}
              >
                <i />
                {label && (
                  <span
                    style={{
                      transform:
                        'translateX(' + (Math.max(0, 68 - t.x) - Math.max(0, 68 - w + t.x)) + 'px)',
                    }}
                  >
                    {short(p)}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        <div className="ftiers">
          {[
            ['山顶', '≥160'],
            ['山腰', '40–159'],
            ['山脚', '1–39'],
          ].map(([k, n]) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => {
                const f = filter === k ? '' : k
                setFilter(f)
                fly(initialCamera)
                if (f) choose(peaks.find((p) => tier(p.count) === k)!.id)
              }}
            >
              {k}
              <small>{n} 句</small>
            </button>
          ))}
        </div>
        <div className="fzoom glass">
          <button onClick={() => zoom(1.18)} aria-label="放大">
            <Icon i="plus" />
          </button>
          <button onClick={() => zoom(1 / 1.18)} aria-label="缩小">
            <Icon i="minus" />
          </button>
          <button
            aria-label="还原视角"
            onClick={() => {
              setFilter('')
              fly(initialCamera)
            }}
          >
            <Icon i="reset" />
          </button>
        </div>
        <small className="fhint">拖动旋转　·　白色标记为已掌握</small>
      </div>
      <aside className="glass fdetail" key={current.id}>
        <div className="rank">
          <span>
            {tier(current.count)}　
            {current.count ? '第 ' + (peaks.filter((t) => t.count > current.count).length + 1) + ' 位' : ''}
          </span>
          <span>
            {current.articleCount} 篇 / {current.count} 句
          </span>
        </div>
        <h2 lang="ja">{current.name}</h2>
        <p>{current.summary}</p>
        <div className="fstat">
          <span>我的掌握度</span>
          <b>{stats?.done ? stats.ok + ' / ' + stats.done + ' 题最近答对' : '尚无练习记录'}</b>
        </div>
        <details>
          <summary>
            掌握判定　{white.size} / {peaks.length}
          </summary>
          至少练过 3 道关联题，其中最近一次答对的占比达到 80% 时标白。仅供地图展示，不写入复习计划。
        </details>
        {sample ? (
          <>
            <div className="example">
              <b>
                {sample.year} 年 · {sample.kind === 'body' ? '真题原文' : '真题考查'}
              </b>
              <div>
                <button
                  aria-label="上一例"
                  onClick={() => page((hit + examples.length - 1) % examples.length)}
                >
                  <Icon i="prev" />
                </button>
                <button aria-label="下一例" onClick={() => page((hit + 1) % examples.length)}>
                  <Icon i="next" />
                </button>
              </div>
            </div>
            <button
              className="sentence"
              lang="ja"
              onClick={() => jump(sample.articleId, sample.start, sample.end)}
              title="打开原文定位"
            >
              {left > 0 ? '…' : ''}
              {text
                .slice(left, right)
                .split('')
                .map((c, i) =>
                  sample.matches.some((m) => i + left >= m.start && i + left < m.end) ? (
                    <mark key={i}>{c}</mark>
                  ) : (
                    c
                  ),
                )}
              {text.length > right ? '…' : ''}
            </button>
            <div className="fyears">
              {years.map((y) => (
                <i
                  aria-hidden
                  key={y}
                  className={Number(y) === sample.year ? 'thisYear' : ''}
                  style={{ height: Math.max(3, (32 * detail!.byYear[y]) / maxYear) }}
                />
              ))}
              <input
                type="range"
                min={0}
                max={years.length - 1}
                step="1"
                aria-label="切换出现年份"
                aria-valuetext={sample.year + ' 年，命中 ' + detail!.byYear[sample.year] + ' 句'}
                value={years.indexOf(String(sample.year))}
                onChange={(e) => {
                  const idx = examples.findIndex((h) => h.year === Number(years[Number(e.target.value)]))
                  if (idx >= 0) page(idx)
                }}
              />
            </div>
            <div className="rank">
              <small>{years[0]}</small>
              <small>
                {sample.year} 年 · {detail!.byYear[sample.year]} 句
              </small>
              <small>{years.at(-1)}</small>
            </div>
          </>
        ) : (
          <p>
            {failed
              ? '例句载入失败'
              : detail
                ? '当前检索规则没有命中，不能推断真题从未考过。'
                : '载入真题…'}
          </p>
        )}
        <div className="factions">
          {current.quizCount > 0 && (
            <button className="begin" onClick={() => drill(current)}>
              练本考点 · {current.quizCount} 题
            </button>
          )}
          <button onClick={classic}>
            完整考点详解 <Icon i="next" />
          </button>
        </div>
      </aside>
    </main>
  )
}
