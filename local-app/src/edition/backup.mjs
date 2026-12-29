import { nearby } from './catalog.mjs'
import { readingSelection } from './reading-guide.mjs'
import { empty, rebuild } from './study.mjs'
import { anchorKey, book, confirm, usage } from './lookup.mjs'
import { isDeepStrictEqual as same } from './equal.mjs'
import { validateApplyMemory } from '../../prototypes/r2/contracts/validate.mjs'

export const MAX_BYTES = 16 * 1024 * 1024
const format = 'chidoku.edition'
const version = 1
const encoder = new TextEncoder()
const check = (ok, reason = '备份结构不完整或包含不支持的字段') => {
  if (!ok) throw new Error(reason)
}
function shape(value, keys) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  check(Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k)))
}
function unique(list, key, message) {
  check(Array.isArray(list))
  check(new Set(list.map(key)).size === list.length, message)
}
const id = (f) => f.target.usageId
function validate(data) {
  shape(data, [
    'version',
    'scheduler',
    'favorites',
    'clips',
    'rows',
    ...(Object.hasOwn(data, 'notebook') ? ['notebook'] : []),
  ])
  if (Object.hasOwn(data, 'notebook')) check(Array.isArray(data.notebook))
  const current = empty()
  check(
    data.version === current.version && data.scheduler === current.scheduler,
    '学习记录或 FSRS 版本不兼容',
  )
  unique(data.favorites, id, '备份中有重复的收藏')
  unique(data.clips, anchorKey, '备份中有重复的暂存原句')
  unique(data.rows, (r) => r.event.attemptId, '复习尝试编号重复')
  const favorites = new Map()
  for (const f of data.favorites) {
    shape(f, ['target', 'sources', 'note', 'active', ...(Object.hasOwn(f, 'meta') ? ['meta'] : [])])
    check(
      typeof f.active === 'boolean' && typeof f.note === 'string' && f.note.length <= 2000,
      '收藏状态或笔记异常',
    )
    unique(f.sources, anchorKey, '收藏出处重复')
    favorites.set(id(f), f)
  }
  for (const a of data.clips) {
    const hit = confirm(a)
    // A sentence clip can retain the exact user range even when the legacy resolver picks a word.
    const { p, start, end } = a.raw[0]
    const exactGuide =
      same(a.raw, a.expanded) && readingSelection(book(a.articleId), p, start, end).paragraphGuide
    const contextual = nearby(book(a.articleId), p, start, end).some(
      ({ span }) => span.start <= start && span.end >= end && same([span], a.expanded),
    )
    check(contextual || exactGuide || same(a.expanded, hit.expanded ?? hit.raw), '暂存原句与本机文章不一致')
  }
  const revisions = new Map()
  for (const row of data.rows) {
    const e = row.event
    validateApplyMemory(row, book(e.anchor.articleId).snapshot)
    check(e.evidence.mode === 'flash' && e.eventId === 'recall-' + e.attemptId, '复习事件格式不匹配')
    const key = id(e)
    check(
      favorites.get(key)?.sources.some((a) => anchorKey(a) === anchorKey(e.anchor)),
      '复习记录缺少对应的收藏出处',
    )
    check(row.expectedRevision === (revisions.get(key) ?? 0), '复习历史不连续')
    revisions.set(key, row.expectedRevision + 1)
  }
  // Re-resolve every source and replay the original events with the pinned scheduler.
  rebuild(data)
}

export async function checksum(payload) {
  const bytes = encoder.encode(JSON.stringify(payload))
  check(globalThis.crypto?.subtle, '请使用本机地址或 HTTPS 打开知読以校验备份')
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
function sizeCheck(text) {
  check(
    typeof text === 'string' && encoder.encode(text).length <= MAX_BYTES,
    '请选择不超过 16 MB 的备份文件',
  )
}
export async function exportBackup(data) {
  const payload = { format, version, exportedAt: new Date().toISOString(), data: structuredClone(data) }
  validate(payload.data)
  const text = JSON.stringify({ ...payload, checksum: await checksum(payload) })
  sizeCheck(text)
  return text
}
export async function readBackup(text) {
  sizeCheck(text)
  let file
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw Error('无法读取 JSON，请选择知読导出的完整文件')
  }
  check(file?.format === format && file.version === version, '文件类型或备份版本不兼容')
  shape(file, ['format', 'version', 'exportedAt', 'data', 'checksum'])
  const { checksum: digest, ...payload } = file
  check(typeof file.exportedAt === 'string' && Number.isFinite(Date.parse(file.exportedAt)))
  check(digest === (await checksum(payload)), '完整性校验失败，文件可能被修改或损坏')
  try {
    validate(file.data)
  } catch (e) {
    throw Error('无法恢复，请核对文章、义项和复习版本。' + e.message)
  }
  return file
}

function appendDistinct(list, incoming) {
  const seen = new Set(list.map(anchorKey))
  for (const a of incoming) if (!seen.has(anchorKey(a))) list.push(a)
}
function counts(data) {
  return {
    ...(data.notebook?.length ? { notebook: data.notebook.length } : {}),
    favorites: data.favorites.length,
    paused: data.favorites.filter((f) => !f.active).length,
    notes: data.favorites.filter((f) => f.note).length,
    sources: data.favorites.reduce((n, f) => n + f.sources.length, 0),
    clips: data.clips.length,
    rows: data.rows.length,
  }
}
// Union independent cards. Never resolve forked histories by date or rewrite revisions.
export function mergeBackup(current, incoming, expected) {
  check(same(current, expected), '本机记录在预检后发生变化，请重新选择文件')
  validate(current)
  validate(incoming)
  const merged = structuredClone(current)
  const byUsage = new Map(merged.favorites.map((f) => [id(f), f]))
  for (const f of incoming.favorites) {
    const local = byUsage.get(id(f))
    if (!local) {
      merged.favorites.push(structuredClone(f))
      continue
    }
    const label = usage(id(f)).lemma + ' · ' + usage(id(f)).meaningZh
    check(local.active === f.active, label + ' 的收藏状态冲突')
    check(!local.note || !f.note || local.note === f.note, label + ' 有两份不同的笔记')
    check(!local.meta || !f.meta || same(local.meta, f.meta), label + ' 的笔记分类或内容冲突')
    if (f.meta && !local.meta) local.meta = structuredClone(f.meta)
    local.note ||= f.note
    appendDistinct(local.sources, f.sources)
  }
  const notes = new Map((merged.notebook ?? []).map((n) => [n.id, n]))
  for (const n of incoming.notebook ?? []) {
    const prior = notes.get(n.id)
    if (!prior) (merged.notebook ??= []).push(structuredClone(n))
    else {
      const { sources, ...fields } = n
      const { sources: localSources, ...localFields } = prior
      check(same(fields, localFields), n.title + ' 有两份不同的笔记')
      appendDistinct(localSources, sources)
    }
  }
  appendDistinct(merged.clips, incoming.clips)
  const histories = new Map()
  for (const row of current.rows) {
    const key = id(row.event)
    if (!histories.has(key)) histories.set(key, [])
    histories.get(key).push(row)
  }
  for (const row of incoming.rows) {
    const key = id(row.event)
    const local = histories.get(key)?.[row.expectedRevision]
    if (!local) merged.rows.push(row)
    else check(same(local, row), usage(key).lemma + ' 的复习历史发生分歧')
  }
  validate(merged)
  return same(current, merged) ? current : merged
}
export async function previewBackup(current, text) {
  const expected = structuredClone(current)
  const file = await readBackup(text)
  const merged = mergeBackup(expected, file.data, expected)
  return {
    exportedAt: file.exportedAt,
    before: counts(expected),
    after: counts(merged),
    incoming: counts(file.data),
    action: merged === expected ? null : { type: 'restore', text, expected },
  }
}
