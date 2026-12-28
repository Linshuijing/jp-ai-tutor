import { importNotes, changeNotebook, validateNotebook } from './notebook.mjs'
import { fsrs, createEmptyCard, FSRSVersion } from 'ts-fsrs'
import { replay, memoryStatus } from '../../prototypes/r2/review/review.mjs'
import { validateAnchor, validateApplyMemory } from '../../prototypes/r2/contracts/validate.mjs'
import { isDeepStrictEqual as same } from './equal.mjs'
import { library, questionPages, book, usage, entries, confirm, ref, anchorKey } from './lookup.mjs'

const scheduler = fsrs({ enable_fuzz: false })
const snapshots = library.concat(questionPages).map((a) => a.snapshot)
const usages = entries.map((e) => e.target)
const ownerId = 'local-edition'
export const empty = () => ({ version: 1, scheduler: FSRSVersion, favorites: [], clips: [], rows: [] })
function requireTrue(ok, message) {
  if (!ok) throw Error(message)
}
function schedule(previous, request) {
  validateApplyMemory(request, book(request.event.anchor.articleId).snapshot)
  const now = new Date(request.event.occurredAtMs)
  const { card } = scheduler.next(
    previous?.native ?? createEmptyCard(now),
    now,
    request.event.evidence.grade,
  )
  return { native: card, dueMs: card.due.getTime() }
}
export function rebuild(data) {
  validateNotebook(data)
  requireTrue(data.version === 1 && data.scheduler === FSRSVersion, '记录版本不一致，已保留原记录')
  const ids = new Set()
  for (const f of data.favorites) {
    const id = f.target.usageId
    requireTrue(!ids.has(id) && same(f.target, usage(id)?.target) && f.sources.length > 0, '收藏身份异常')
    ids.add(id)
    for (const a of f.sources) {
      const source = confirm(a)
      requireTrue(
        same(source.target, f.target) && same(source.expanded, a.expanded),
        '原文已变化，暂停关联',
      )
    }
  }
  for (const a of data.clips) validateAnchor(a, book(a.articleId).snapshot)
  for (const { event } of data.rows) {
    const source = confirm(event.anchor)
    requireTrue(
      ids.has(event.target.usageId) &&
        same(source.target, event.target) &&
        same(source.expanded, event.anchor.expanded),
      '复习来源与义项不一致',
    )
  }
  return replay({ ownerId, usages, snapshots, rows: data.rows, schedule })
}
export function plan(data, now) {
  const built = rebuild(data)
  const cards = data.favorites
    .filter((f) => f.active)
    .map((f) => {
      const id = f.target.usageId,
        state = built.targets.get(id)
      const due = state?.card?.dueMs ?? 0
      const status = memoryStatus(built, id, Math.max(now, state?.memory.at(-1)?.occurredAtMs ?? 0))
      return { ...f, id, due, status, revision: state?.revision ?? 0 }
    })
    .sort((a, b) => a.due - b.due)
  return { cards, queue: cards.filter((c) => c.due <= now), built }
}
export function transition(data, action) {
  const next = structuredClone(data)
  if(action.type==='importNotes')importNotes(next,action.items)
  else if (['collect', 'editNote', 'discard'].includes(action.type)) changeNotebook(next, action)
  else if (action.type === 'clip') {
    const a = ref({ ...action.result, expanded: action.result.expanded ?? action.result.raw })
    validateAnchor(a, book(a.articleId).snapshot)
    const key = anchorKey(a)
    next.clips = next.clips.some((x) => anchorKey(x) === key)
      ? next.clips.filter((x) => anchorKey(x) !== key)
      : [a, ...next.clips]
  } else if (action.type === 'save') {
    const result = confirm(action.result)
    requireTrue(
      result.status === 'matched' &&
        same(result.target, action.result.target) &&
        same(result.expanded, action.result.expanded),
      '未确认唯一义项，请重新划选',
    )
    const a = ref(result)
    const f = next.favorites.find((x) => same(x.target, result.target))
    if (!f) {
      const card = { target: result.target, sources: [a], active: true, note: '' }
      if (action.fields) {
        const { text, ...meta } = action.fields
        card.note = text
        card.meta = meta
      }
      next.favorites.unshift(card)
    } else {
      f.active = true
      if (!f.sources.some((x) => anchorKey(x) === anchorKey(a))) f.sources.push(a)
    }
  } else {
    const f = next.favorites.find((x) => x.target.usageId === action.id)
    requireTrue(f?.active, '收藏已变化，请刷新')
    if (action.type === 'remove') f.active = false
    else if (action.type === 'note') {
      requireTrue(typeof action.text === 'string' && action.text.length <= 2000, '笔记最多 2000 字')
      requireTrue(action.previous === f.note, '笔记已在其他窗口更改，请重新打开')
      f.note = action.text
    } else if (action.type === 'rate') {
      requireTrue(action.phase === 'grade', '请先独立回忆。查看提示后不能评分')
      const { attempt, revision, at, grade } = action
      const prior = next.rows.find((x) => x.event.attemptId === attempt)
      if (prior) {
        requireTrue(
          same(prior.event.target, f.target) &&
            prior.event.evidence.grade === grade &&
            (!action.source || same(prior.event.anchor, action.source)) &&
            prior.expectedRevision === revision &&
            prior.event.occurredAtMs === at,
          '重复评分冲突',
        )
        return data
      }
      const source = f.sources[revision % f.sources.length]
      requireTrue(!action.source || same(action.source, source), '例句已变化，请重新回忆')
      const state = rebuild(data).targets.get(action.id)
      requireTrue(revision === (state?.revision ?? 0), '已在另一窗口评分，请刷新')
      requireTrue(!state || state.card.dueMs <= at, '尚未到期')
      const event = {
        schemaVersion: 1,
        policyVersion: 1,
        eventId: 'recall-' + attempt,
        attemptId: attempt,
        ownerId,
        occurredAtMs: at,
        target: f.target,
        anchor: source,
        evidence: {
          kind: 'memory',
          mode: 'flash',
          grade,
          exposure: {
            demo: 'no',
            hint: 'no',
            translation: 'no',
            answer: 'no',
            repeat: revision ? 'yes' : 'no',
          },
        },
      }
      const row = { event, expectedRevision: revision }
      validateApplyMemory(row, book(event.anchor.articleId).snapshot)
      next.rows.push(row)
    } else throw Error('不支持的操作')
  }
  rebuild(next)
  return next
}
