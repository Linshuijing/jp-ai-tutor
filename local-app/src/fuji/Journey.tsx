import { useEffect, useState } from 'react'
import type { Article } from '../types'
import type { ExamRecords, ExamItem } from '../lib/exam'
import './journey.css'

export function useMotion() {
  const [off, toggle] = useState(() => localStorage.getItem('fuji.still') === '1')
  const [reduce, pref] = useState(matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)'),
      change = () => pref(media.matches),
      sync = () => toggle(localStorage.getItem('fuji.still') === '1')
    media.addEventListener('change', change)
    window.addEventListener('fuji-motion', sync)
    return () => {
      media.removeEventListener('change', change)
      window.removeEventListener('fuji-motion', sync)
    }
  }, [])
  useEffect(() => {
    document.documentElement.toggleAttribute('data-still', off || reduce)
  }, [off, reduce])
  return {
    off,
    reduce,
    still: off || reduce,
    toggle: () => {
      localStorage.setItem('fuji.still', off ? '0' : '1')
      window.dispatchEvent(new Event('fuji-motion'))
    },
  }
}
function key(id: string, owner: string | number) {
  return 'fuji.read.' + owner + '.' + id
}
function finished(id: string, owner: string | number) {
  try {
    return !!localStorage.getItem(key(id, owner))
  } catch {
    return false
  }
}
export function ReadSeal({ id, owner = 'edition' }: { id: string; owner?: string | number }) {
  const [change, set] = useState(0),
    [error, warn] = useState(false)
  const done = finished(id, owner)
  return (
    <div className="readFinish">
      <button
        type="button"
        aria-pressed={done}
        title="仅记录在本机，点击可撤销"
        onClick={() => {
          try {
            if (done) localStorage.removeItem(key(id, owner))
            else localStorage.setItem(key(id, owner), new Date().toISOString())
            set(change + 1)
            warn(false)
          } catch {
            warn(true)
          }
        }}
      >
        {done ? (
          <>
            <b key={change} lang="ja">
              読了
            </b>
            已读完 · 撤销
          </>
        ) : (
          '标记本篇已读'
        )}
      </button>
      {error && <small>本机未能保存阅读标记</small>}
    </div>
  )
}

export function Passages({
  articles,
  items,
  records,
  open,
  owner,
}: {
  articles: Article[]
  items: ExamItem[]
  records: ExamRecords
  open: (a: Article) => void
  owner: string | number
}) {
  const all = articles.filter((a) => !a.isDemo)
  const years = [...new Set(all.map((a) => a.year))].sort((a, b) => b - a)
  const [y, set] = useState<number>()
  const year = y ?? years[0]
  if (!year) return null
  const line = all
    .filter((a) => a.year === year)
    .sort((a, b) => a.section.localeCompare(b.section) || a.passageIndex - b.passageIndex)
  return (
    <details className="stations">
      <summary>
        历年真题线{' '}
        <span>
          {years.length} 年 · {all.length} 篇
        </span>
      </summary>
      <div className="railYears">
        {years.map((n) => (
          <button key={n} aria-pressed={year === n} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </div>
      <div className="stops">
        {line.map((a) => {
          const questions = items.filter((i) => i.article.id === a.id)
          const revisit = questions.some(
            (i) => records[i.id] && records[i.id].result !== 'right' && records[i.id].streak < 2,
          )
          const complete = questions.length > 0 && questions.every((i) => !!records[i.id]) && !revisit
          const read = finished(a.id, owner)
          return (
            <button
              key={a.id}
              className={revisit ? 'again' : complete || read ? 'arrived' : ''}
              onClick={() => open(a)}
            >
              <i />
              {a.section === 'reading'
                ? '阅读' + '一二三四'[a.passageIndex - 1]
                : a.section === 'cloze'
                  ? '完型'
                  : '翻译'}
              <small>{revisit ? '待回访' : complete ? '已完成' : read ? '已读' : '未读'}</small>
            </button>
          )
        })}
      </div>
    </details>
  )
}

export function Ascent({ waiting, late, hasCards }: { waiting: number; late: number; hasCards: boolean }) {
  const [start, setStart] = useState(waiting)
  if (waiting > start) setStart(waiting)
  const stage = !hasCards
    ? 0
    : waiting === 0
      ? 5
      : Math.max(0, Math.floor(((start - waiting) * 5) / Math.max(1, start)))
  return (
    <div className="ascent">
      <div>
        <strong>{!hasCards ? '登山口' : stage === 5 ? '登顶' : '五六七八九'[stage] + '合目'}</strong>
        <p>
          {hasCards
            ? waiting
              ? '本轮还有 ' + waiting + ' 项'
              : '当前到期项已清空'
            : '收藏后，从五合目出发'}
        </p>
        {late > 0 && <span>逾期 {late} 项</span>}
      </div>
      <svg viewBox="0 0 390 120" role="img" aria-label="按进入本轮时的到期队列分五段显示进度">
        <path d="M0 110 Q140 91 235 59 L302 15 L332 15 L390 69 V120 H0Z" fill="#a7b7bb" opacity=".14" />
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            d={
              'M0 ' +
              (112 + i * 6) +
              ' Q140 ' +
              (92 + i * 6) +
              ' 235 ' +
              (60 + i * 7) +
              ' L302 ' +
              (16 + i * 9) +
              ' L332 ' +
              (16 + i * 8) +
              ' L390 ' +
              (70 + i * 8)
            }
            stroke="currentColor"
            strokeOpacity=".2"
            fill="none"
          />
        ))}
        <path
          d="M23 104 L79 95 L137 82 L192 65 L249 42 L307 15"
          stroke="currentColor"
          strokeDasharray="4 4"
          fill="none"
        />
        {[104, 95, 82, 65, 42, 15].map((y, i) => (
          <circle
            key={i}
            cx={[23, 79, 137, 192, 249, 307][i]}
            cy={y}
            r={i === stage ? 7 : 4}
            stroke="currentColor"
            fill={i === stage ? '#dd5039' : i < stage ? 'currentColor' : '#263a4c'}
          />
        ))}
      </svg>
    </div>
  )
}
export function Ticket({
  index,
  total,
  wrong,
  done,
}: {
  index: number
  total: number
  wrong: number
  done: number
}) {
  return (
    <div className="ticket">
      <span>
        本轮　第 {index + 1} / {total} 题
      </span>
      <progress value={done} max={total} />
      <span>{wrong ? '错题 ' + wrong + ' 道' : '已答 ' + done + ' 道'}</span>
    </div>
  )
}
