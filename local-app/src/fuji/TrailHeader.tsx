import { useEffect, useRef, useState, type ReactNode } from 'react'
import './fuji.css'
type Page =
  | '203'
  | 'map'
  | 'read'
  | 'quiz'
  | 'notes'
  | 'review'
  | 'analysis'
  | 'exam'
  | 'library'
  | 'settings'
  | 'home'
  | 'jlpt'
  | 'n2'
  | 'insights'
export const season = ['winter', 'spring', 'summer', 'fall'][
  Math.floor(((new Date().getMonth() + 1) % 12) / 3)
]
import { useMotion } from './Journey'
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
export function Icon({ i }: { i: keyof typeof icons }) {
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
const mainNav: [Page, string][] = [
  ['203', '首页'],
  ['read', '真题精读'],
  ['map', '考点地图'],
  ['quiz', '专项刷题'],
  ['notes', '笔记'],
]
const extraNav: [Page, string][] = [
  ['exam', '整卷批改'],
  ['analysis', '考情分析'],
  ['library', '知识库'],
  ['review', '复习'],
  ['settings', '学习设置'],
]

export function TrailHeader({
  track,
  active,
  go,
  extra,
  noteCount,
}: {
  noteCount?: number
  track: boolean
  active: string
  go: (k: Page) => void
  extra?: ReactNode
}) {
  const ref = useRef<HTMLElement>(null),
    [menu, set] = useState(false)
  const { still, off, toggle, reduce } = useMotion()
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) set(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  const nav: [Page, string][] = track
    ? mainNav
    : [
        ['home', '首页'],
        ['n2', 'N2 精读'],
        ['library', '知识库'],
        ['notes', '笔记'],
        ['review', '复习'],
      ]
  const more: [Page, string][] = track
    ? extraNav
    : [
        ['jlpt', '分级精读'],
        ['insights', '学情诊断'],
        ['settings', '学习设置'],
      ]
  return (
    <header
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape') set(false)
      }}
    >
      <button className="fbrand" onClick={() => go(track ? '203' : 'home')}>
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
            aria-current={k === active ? 'page' : undefined}
            data-testid={k === 'notes' ? 'notes-chip' : 'view-' + k}
            onClick={() => {
              set(false)
              go(k)
            }}
          >
            {k === 'notes' && noteCount ? v + ' ' + noteCount : v}
          </button>
        ))}
      </nav>
      <div className="fhead">
        <button
          onClick={() => {
            toggle()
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
              className={i < nav.length ? 'compact' : ''}
              key={k}
              data-testid={i < nav.length ? undefined : 'view-' + k}
              onClick={() => {
                set(false)
                go(k)
              }}
            >
              {k === 'notes' && noteCount ? v + ' ' + noteCount : v}
            </button>
          ))}
          {extra}
        </div>
      )}
    </header>
  )
}
