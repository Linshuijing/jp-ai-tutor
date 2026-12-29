import React, { useState, useEffect } from 'react'
import { fillNote } from './note-routing.mjs'
import { categories, noteKey } from './notebook.mjs'

async function compress(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 * 1024)
    throw Error('请选 16 MB 以内的 JPG、PNG 或 WebP 图片。')
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    const g = canvas.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, canvas.width, canvas.height)
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.9, 0.78, 0.64]) {
      const url = canvas.toDataURL('image/jpeg', quality)
      if (url.length <= 2600000) return url
    }
    throw Error('图片内容太大，请裁剪后再试。')
  } finally {
    bitmap.close()
  }
}

export function ImageNotes({ routing, active, notes, save, close, busy, wait }) {
  const [images, setImages] = useState([]),
    [rows, setRows] = useState([]),
    [instruction, write] = useState(''),
    [error, fail] = useState(''),
    [status, setStatus] = useState('')
  async function run(message, fn) {
    if (busy) return
    wait(true)
    fail('')
    setStatus(message)
    try {
      await fn()
    } catch (e) {
      fail(e.message || '操作失败，请重试。')
    } finally {
      wait(false)
      setStatus('')
    }
  }
  function add(files) {
    if (!files.length || rows.length) return
    run('正在本机处理图片…', async () => {
      if (files.length + images.length > 4) throw Error('每次最多选择四张图片。')
      const next = [...images]
      for (const file of files) next.push(await compress(file))
      setImages(next)
    })
  }
  function recognize() {
    run('正在识别，请核对识别结果后再保存…', async () => {
      const r = await fetch('/api/edition-practice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Chidoku-Input': 'images' },
        body: JSON.stringify({ action: 'images', images, instruction }),
      })
      const data = await r.json()
      if (!r.ok) throw Error(data.error || '识图失败，请确认模型支持图片。')
      if (!data.notes?.length) throw Error('没有识别到笔记，请换一张更清晰的图片。')
      const seen = new Set(notes.map(noteKey))
      setRows(
        data.notes.map((source) => {
          const n = fillNote(routing, source)
          const key = noteKey(n),
            checked = !seen.has(key)
          seen.add(key)
          return { id: 'manual:' + crypto.randomUUID(), checked, n }
        }),
      )
      if (data.skipped || data.notes.length === 24) fail('已达数量上限或有条目不完整，请核对是否漏项。')
    })
  }
  const seen = new Set(notes.map(noteKey))
  const preview = rows.map((r) => {
    const key = noteKey(r.n),
      duplicate = seen.has(key)
    if (r.checked) seen.add(key)
    return { ...r, duplicate }
  })
  const selected = preview.filter((r) => r.checked)
  const invalid = selected.some((r) => r.duplicate || !r.n.title.trim())
  useEffect(() => {
    if (!active) return
    function paste(e) {
      const files = Array.from(e.clipboardData.files)
      if (files.length) {
        e.preventDefault()
        add(files)
      }
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  })
  return (
    <section
      className="imageNotes"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        add(Array.from(e.dataTransfer.files))
      }}
    >
      <fieldset disabled={busy}>
        {!rows.length && (
          <>
            <label className="imageDrop">
              选择、拖入或粘贴截图
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  add(Array.from(e.target.files))
                  e.target.value = ''
                }}
              />
            </label>
            <small>
              最多 4 张，每张不超过 16
              MB。点「开始识别」后，压缩图片和整理要求会发送给当前模型。请先遮住隐私信息。
            </small>
          </>
        )}
        <div className="imageStrip">
          {images.map((url, i) => (
            <div key={i}>
              <button
                type="button"
                aria-label="切换预览大小"
                className="previewImage"
                onClick={(e) => {
                  e.preventDefault()
                  e.currentTarget.closest('.imageStrip').classList.toggle('zoom')
                }}
              >
                <img alt={'预览图片 ' + (i + 1)} src={url} />
              </button>
              {!rows.length && (
                <button onClick={() => setImages(images.filter((_, j) => i !== j))}>移除</button>
              )}
            </div>
          ))}
        </div>
        {!rows.length ? (
          <label>
            整理要求（可选）
            <textarea
              maxLength={400}
              rows={2}
              placeholder="例如，只整理画线的语法和固定搭配"
              value={instruction}
              onChange={(e) => write(e.target.value)}
            />
          </label>
        ) : (
          <>
            <div className="between">
              <b>
                已选 {selected.length} / {rows.length}
              </b>
              <button onClick={() => setRows(rows.map((r) => ({ ...r, checked: selected.length === 0 })))}>
                {selected.length ? '取消全选' : '全选'}
              </button>
            </div>
            <small>可修改分类和内容。完全重复的笔记默认不选，同形异义可分别保存。</small>
            {preview.map(({ id, n, checked, duplicate }, i) => {
              const patch = (change) =>
                setRows((old) => old.map((r) => (r.id === id ? { ...r, n: { ...r.n, ...change } } : r)))
              return (
                <div className="scanRow" key={id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setRows(rows.map((r) => (r.id === id ? { ...r, checked: !checked } : r)))
                      }
                    />{' '}
                    第 {i + 1} 条 {duplicate ? ' · 内容重复' : ''}
                  </label>
                  <div className="noteFields">
                    <label>
                      分类
                      <select
                        value={n.category}
                        onChange={(e) => patch({ category: e.target.value, pos: '' })}
                      >
                        {categories.map((c) => (
                          <option key={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                    {n.category === '单词' && (
                      <label>
                        词性
                        <input
                          value={n.pos}
                          maxLength={40}
                          onChange={(e) => patch({ pos: e.target.value })}
                        />
                      </label>
                    )}
                  </div>
                  <label>
                    日文
                    <input
                      value={n.title}
                      maxLength={4000}
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                  </label>
                  <label>
                    读音
                    <input
                      value={n.reading}
                      maxLength={500}
                      onChange={(e) => patch({ reading: e.target.value })}
                    />
                  </label>
                  <label>
                    释义或译文
                    <textarea
                      rows={2}
                      value={n.meaning}
                      maxLength={2000}
                      onChange={(e) => patch({ meaning: e.target.value })}
                    />
                  </label>
                  <label>
                    笔记与例句
                    <textarea
                      rows={2}
                      value={n.text}
                      maxLength={2000}
                      onChange={(e) => patch({ text: e.target.value })}
                    />
                  </label>
                </div>
              )
            })}
            <button
              onClick={() => {
                if (confirm('放弃本次识别和修改，返回选图？')) {
                  setRows([])
                  fail('')
                }
              }}
            >
              重新选图
            </button>
          </>
        )}
        <div className="scanActions">
          {error && <p role="alert">{error}</p>}
          {status && <p role="status">{status}</p>}
          {invalid && <small>请取消勾选重复项，或补全空标题。</small>}
          <div className="between">
            <button onClick={close}>取消</button>
            {rows.length ? (
              <button
                className="primary"
                disabled={!selected.length || invalid}
                onClick={() =>
                  run('正在保存…', async () => {
                    if (!(await save(selected.map(({ id, n }) => ({ id, ...n })))))
                      throw Error('未写入，请检查重复项或其他窗口的更改。')
                  })
                }
              >
                导入 {selected.length} 条笔记
              </button>
            ) : (
              <button className="primary" disabled={!images.length} onClick={recognize}>
                开始识别
              </button>
            )}
          </div>
        </div>
      </fieldset>
    </section>
  )
}
