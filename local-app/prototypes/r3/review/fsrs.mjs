import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { replay } from '../../r2/review/review.mjs'
import { ownerId, rows, snapshots, usages } from '../../r2/review/fixtures.mjs'

async function json(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

// Explicit dependency root: never search another checkout or fall back to R2's test double.
export async function loadFsrs(nodeModules) {
  if (!nodeModules?.trim()) throw new Error('Supply a node_modules path or set R3_NODE_MODULES')
  const project = await json(new URL('../../../package.json', import.meta.url))
  const pinned = project.devDependencies['ts-fsrs']
  const root = resolve(nodeModules, 'ts-fsrs')
  const pkg = await json(resolve(root, 'package.json'))
  if (pkg.name !== 'ts-fsrs' || pkg.version !== pinned) {
    throw new Error(`Expected ts-fsrs ${pinned}, found ${pkg.name} ${pkg.version}`)
  }
  const entry = resolve(root, pkg.exports['.'].import)
  const { fsrs, createEmptyCard, FSRSVersion } = await import(pathToFileURL(entry).href)
  if (!FSRSVersion.startsWith('v' + pinned + ' ')) throw new Error('FSRS runtime version mismatch')
  const scheduler = fsrs({ enable_fuzz: false })
  if (scheduler.parameters.enable_fuzz !== false) throw new Error('FSRS fuzz must be disabled')

  // R2 owns admission, deduplication and revision checks. Carry every FSRS state
  // field across transitions, not just dueMs. This adapter has no persistence.
  function schedule(previous, { event }) {
    const { evidence, occurredAtMs } = event
    if (evidence.kind !== 'memory') throw new Error('Only memory events may schedule')
    const now = new Date(occurredAtMs)
    const { card } = scheduler.next(previous?.native ?? createEmptyCard(now), now, evidence.grade)
    return { native: card, dueMs: card.due.getTime() }
  }
  return {
    version: FSRSVersion,
    fuzz: scheduler.parameters.enable_fuzz,
    run(events = rows) {
      return replay({ ownerId, snapshots, usages, rows: events, schedule })
    }
  }
}
