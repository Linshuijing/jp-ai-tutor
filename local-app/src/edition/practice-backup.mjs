import { checksum, MAX_BYTES } from './backup.mjs'
import { book } from './lookup.mjs'
import { paperFor, eligible, evaluate } from './practice.mjs'
import { checkMark } from './exam-marks.mjs'
import { isDeepStrictEqual as same } from './equal.mjs'
const requireValid = (ok, msg = '答卷内容有误，未写入') => {
  if (!ok) throw Error(msg)
}
const format = 'chidoku.practice'
export const practiceKey = 'chidoku.practice.v1'
function validate(rows) {
  requireValid(
    Array.isArray(rows) && rows.length <= 40 && new Set(rows.map((x) => x.id)).size === rows.length,
  )
  for (const h of rows) {
    const { paper: p, answers, flags, marks = [], feedback } = h
    requireValid(
      typeof h.id === 'string' &&
        h.id.length > 0 &&
        Number.isSafeInteger(h.at) &&
        h.at >= 0 &&
        typeof h.done === 'boolean',
    )
    requireValid(
      typeof h.draft === 'string' &&
        Array.isArray(p.items) &&
        p.items.length > 0 &&
        Array.isArray(answers) &&
        answers.length <= p.items.length,
    )
    if (p.source) {
      const a = book(p.source)
      requireValid(
        a?.questions?.length && same(p, JSON.parse(JSON.stringify(paperFor(a)))),
        '原创材料或答案版本不同，暂不能恢复',
      )
    } else {
      requireValid(
        p.verified === true &&
          [p.text, p.title, p.zh].every((v) => typeof v === 'string' && v.trim()) &&
          p.items.length <= 5,
      )
      for (const q of p.items) {
        requireValid(
          typeof q.id === 'string' &&
            eligible(q.id) &&
            [q.stem, q.reason, q.quote].every((t) => typeof t === 'string') &&
            p.text.includes(q.quote),
        )
        requireValid(
          Array.isArray(q.options) &&
            q.options.length === 4 &&
            q.options.every((o) => typeof o === 'string') &&
            Number.isInteger(q.answer) &&
            q.answer >= 0 &&
            q.answer < 4,
        )
      }
    }
    requireValid(
      answers.every((x, i) => x === null || (Number.isInteger(x) && x >= 0 && x < p.items[i].options.length)),
    )
    requireValid(
      Array.isArray(flags) && flags.every((i) => Number.isInteger(i) && i >= 0 && i < p.items.length),
    )
    requireValid(Array.isArray(marks))
    for (const m of marks) checkMark(p, m)
    if (h.done) {
      requireValid(Number.isSafeInteger(h.end) && h.end >= h.at)
      evaluate(p, answers)
    }
    if (feedback)
      requireValid(
        typeof feedback.feedback === 'string' &&
          Array.isArray(feedback.items) &&
          feedback.items.every(
            (x) =>
              p.items.some((q) => q.id === x.id) && typeof x.reason === 'string' && typeof x.ok === 'boolean',
          ),
      )
  }
}
export async function exportPractice(list) {
  const rows = JSON.parse(JSON.stringify(list))
  validate(rows)
  const payload = { format, version: 1, rows }
  const text = JSON.stringify({ ...payload, checksum: await checksum(payload) })
  requireValid(new TextEncoder().encode(text).length <= MAX_BYTES, '答卷备份超过 16 MB')
  return text
}
export async function previewPractice(list, text) {
  requireValid(typeof text === 'string' && new TextEncoder().encode(text).length <= MAX_BYTES)
  const { checksum: digest, ...file } = JSON.parse(text.replace(/^\uFEFF/, ''))
  requireValid(file.format === format && file.version === 1, '请选择知読答卷备份')
  requireValid((await checksum(file)) === digest, '备份校验失败')
  validate(file.rows)
  const before = JSON.parse(JSON.stringify(list))
  validate(before)
  const existing = new Map(before.map((x) => [x.id, x]))
  const added = []
  for (const row of file.rows) {
    if (!existing.has(row.id)) added.push(row)
    else requireValid(same(existing.get(row.id), row), '同一答卷存在不同内容，已取消整批恢复')
  }
  requireValid(added.length + before.length <= 40, '合并后超过 40 篇，未覆盖本机答卷')
  return { before, added, duplicates: file.rows.length - added.length }
}
export function restorePractice(storage, preview) {
  const current = JSON.parse(storage.getItem(practiceKey) ?? '[]')
  requireValid(same(current, preview.before), '预检后答卷有变化，请重新选择备份')
  const next = [...current, ...preview.added]
  validate(next)
  if (preview.added.length) storage.setItem(practiceKey, JSON.stringify(next))
  return next
}

export function editHistory(saved, list, item, remove = false) {
  const current = saved?.find((x) => x.id === item.id)
  requireValid(
    saved &&
      same(
        current,
        list.find((x) => x.id === item.id),
      ) &&
      (!remove || current),
    '当前答卷已在其他窗口更改，请刷新后再试。',
  )
  const others = saved.filter((x) => x.id !== item.id)
  requireValid(remove || others.length < 40, '已满 40 篇。请先备份，再移除一篇答卷。')
  return remove ? others : [item, ...others]
}
