import React, { useEffect, useRef, useState } from 'react'
import { audit, passages, selectPassages } from './jlpt.mjs'
import './exam-directory.css'

const levels = ['N2', 'N1', 'N3']
const unique = (rows) => [...new Set(rows)]
export function ExamDirectory({ current, close, read, practice }) {
  const modal = useRef(null)
  const [level, setLevel] = useState('')
  const [year, setYear] = useState('')
  const [session, setSession] = useState('')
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
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.exam)) groups.set(row.exam, [])
    groups.get(row.exam).push(row)
  }
  const exams = [...groups.keys()].sort((a, b) => b.slice(3).localeCompare(a.slice(3)) || a.localeCompare(b))
  const filtered = level || year || session || kind || query
  function reset(exam = '') {
    setLevel(exam.slice(0, 2))
    setYear(exam.slice(3, 7))
    setSession(exam)
    setKind('')
    search('')
    fail('')
  }
  useEffect(() => {
    const el = modal.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog className="examDirectory" ref={modal} onCancel={close} aria-labelledby="examHeading">
      <div className="directoryTitle">
        <h2 id="examHeading">真题阅读</h2>
        {current.jlpt && <button className="currentExam" onClick={() => reset(current.exam)}>本场 {current.exam}</button>}
        <button onClick={close}>关闭</button>
      </div>
      <div className="directoryFields">
        <label>
          等级
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value)
              setYear('')
              setSession('')
              setKind('')
            }}
          >
            <option value="">全部</option>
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
            <option value="">全部</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
        <label>
          场次
          <select value={session} onChange={(e) => setSession(e.target.value)}>
            <option value="">全部</option>
            {sessions.map((s) => (
              <option value={s} key={s}>
                {level ? s.slice(3) : s}
              </option>
            ))}
          </select>
        </label>
        <label>
          篇型
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">全部</option>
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
            placeholder="题号、原文或题目"
          />
        </label>
      </div>
      <div className="directoryStatus">
        <span role="status">
          {filtered ? '匹配' : '全库'} {groups.size} 场 · {rows.length} 篇 · {rows.reduce((sum, a) => sum + a.questions.length, 0).toLocaleString('zh-CN')} 题
        </span>
        <button disabled={!filtered} onClick={() => reset()}>全部 {passages.length} 篇</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="directoryRows" key={JSON.stringify([level, year, session, kind, query])}>
        {!rows.length && <p>未找到篇目，请调整筛选条件或更换关键词。</p>}
        {exams.map((exam) => (
          <section key={exam}>
            <h3>
              {exam.replaceAll('-', ' · ')}
              {groups.get(exam)[0].grading && <small>　{groups.get(exam)[0].source}</small>}
              {audit?.flags?.[exam] && <small>　有待复核项</small>}
            </h3>
            {groups.get(exam).map((a) => (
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
