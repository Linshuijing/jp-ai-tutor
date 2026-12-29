import React, { useEffect, useRef, useState } from 'react'
import { audit, selectPassages } from './jlpt.mjs'
import './exam-directory.css'

const levels = ['N2', 'N1']
const unique = (rows) => [...new Set(rows)]
export function ExamDirectory({ current, close, read, practice }) {
  const modal = useRef(null)
  const [level, setLevel] = useState(current.exam?.slice(0, 2) || 'N2')
  const [year, setYear] = useState(current.exam?.slice(3, 7) || '')
  const [session, setSession] = useState(current.exam || '')
  const [kind, setKind] = useState('')
  const [query, search] = useState('')
  const [error, fail] = useState('')
  const rows = selectPassages({ level, year, session, kind, query })
  const available = selectPassages({ level })
  const years = unique(available.map((a) => a.exam.slice(3, 7)))
    .sort()
    .reverse()
  const sessions = unique(selectPassages({ level, year }).map((a) => a.exam))
    .sort()
    .reverse()
  const flag = audit?.flags?.[session]
  useEffect(() => {
    const el = modal.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog className="examDirectory" ref={modal} onCancel={close} aria-labelledby="examHeading">
      <div className="directoryTitle">
        <h2 id="examHeading">真题阅读</h2>
        <button onClick={close}>关闭</button>
      </div>
      <div className="directoryFields">
        <label>
          等级
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value)
              setSession('')
              setKind('')
            }}
          >
            {levels.map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <label>
          年份
          <select
            value={year}
            onChange={(e) => {
              setYear(e.target.value)
              setSession('')
            }}
          >
            <option value="">全部年份</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label>
          场次
          <select value={session} onChange={(e) => setSession(e.target.value)}>
            <option value="">全部场次</option>
            {sessions.map((s) => (
              <option value={s} key={s}>
                {s.slice(3)}
              </option>
            ))}
          </select>
        </label>
        <label>
          篇型
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">全部篇型</option>
            {unique(available.map((a) => a.kind)).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          查找
          <input
            type="search"
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="标题或题号"
          />
        </label>
      </div>
      <div className="directoryStatus" role="status">
        <span>
          {rows.length} 篇 · {rows.reduce((sum, a) => sum + a.questions.length, 0)} 题
        </span>
        {audit && (
          <span>
            全库 {audit.exams.total} 场 · {audit.flaggedPapers} 场有复核提示
          </span>
        )}
      </div>
      {flag && <small>本场有文字或答案来源差异，遇到疑问请核对原卷。</small>}
      {error && <p role="alert">{error}</p>}
      <div className="directoryRows" key={JSON.stringify([level, year, session, kind, query])}>
        {!rows.length && <p>未找到篇目，请调整年份、题号或篇型。</p>}
        {Object.entries(Object.groupBy(rows, (a) => a.exam))
          .sort(([a], [b]) => b.localeCompare(a))
          .map(([exam, group]) => (
            <section key={exam}>
              <h3>
                {exam.replaceAll('-', ' · ')}
                {audit?.flags?.[exam] && <small>　待复核</small>}
              </h3>
              {group.map((a) => (
                <div className="directoryRow" key={a.snapshot.articleId}>
                  <button aria-current={a === current ? 'true' : undefined} onClick={() => read(a)}>
                    <small>{a.zh}</small>
                    <b lang="ja">{a.title.split(' · ').at(-1)}</b>
                    {a.warning && <small>{a.warning}</small>}
                  </button>
                  <button
                    onClick={() => {
                      try {
                        practice(a)
                      } catch (e) {
                        fail(e.message)
                      }
                    }}
                  >
                    作答
                  </button>
                </div>
              ))}
            </section>
          ))}
      </div>
      <small>点篇名精读，点「作答」可标记词句，交卷后复盘。答卷保存在本机。</small>
    </dialog>
  )
}
