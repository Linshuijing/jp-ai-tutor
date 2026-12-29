import React, { useState } from 'react'
import { MAX_BYTES } from './backup.mjs'
import { exportPractice, previewPractice, restorePractice } from './practice-backup.mjs'

export function PracticeBackup({ list, setList }) {
  const [preview, set] = useState(null),
    [message, say] = useState(''),
    [busy, wait] = useState(false)
  async function run(fn) {
    set(null)
    say('')
    wait(true)
    try {
      await fn()
    } catch (e) {
      say('操作未完成。' + e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <details className="examBackup">
      <summary>答卷与标记备份</summary>
      <p>
        包含原文、答案、存疑词句、译文与反馈。明文文件请自行保管，未交卷时请勿查看答案。收藏与复习记录请使用顶部备份。
      </p>
      <button
        disabled={busy || !list.length}
        onClick={() =>
          run(async () => {
            const a = document.createElement('a')
            a.href = URL.createObjectURL(new Blob([await exportPractice(list)], { type: 'application/json' }))
            a.download = 'chidoku-practice-' + new Date().toISOString().slice(0, 10) + '.json'
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 1000)
          })
        }
      >
        导出答卷
      </button>
      <label>
        选择答卷并预检
        <input
          type="file"
          accept=".json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files[0]
            e.target.value = ''
            if (file)
              run(async () => {
                if (file.size > MAX_BYTES) throw Error('文件超过 16 MB')
                set(await previewPractice(list, await file.text()))
              })
          }}
        />
      </label>
      {preview && (
        <div>
          <p>
            本机 {preview.before.length} 篇，新增 {preview.added.length} 篇，跳过相同记录 {preview.duplicates}{' '}
            篇。
          </p>
          {!!preview.added.length && (
            <button
              onClick={() =>
                run(() => {
                  setList(restorePractice(localStorage, preview))
                  say('已恢复答卷与标记')
                })
              }
            >
              确认合并答卷
            </button>
          )}
          <button onClick={() => set(null)}>取消</button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
