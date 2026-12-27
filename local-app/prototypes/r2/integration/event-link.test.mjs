import test from 'node:test'
import assert from 'node:assert/strict'
import { inputs, read } from './reading-link.mjs'
import { response, run } from './event-link.mjs'

const link = key => read(inputs.find(x => x[3] === key), { verified: true })
const heard = link('d-heard'), seems = link('d-seems')

test('pending, stale and event-only cannot mint fresh memory events', () => {
  const links = [read(inputs[0]), read(inputs[0], { reviewed: true }), read(inputs[1], { version: 'old' })]
  for (const l of links) assert.equal(response(l, 'no', { revision: 0 }), null)
  assert.equal(run([]).targets.size, 0)
})

test('same entry, distinct usage queues and independent revisions', () => {
  const rows = [response(heard,'h',{ revision: 0 }), response(seems,'s',{ revision: 0, grade: 1 })]
  const { targets } = run(rows)
  assert.equal(targets.size, 2)
  assert.equal(targets.get('D1').target.entryId, targets.get('D2').target.entryId)
  assert.deepEqual([...targets.values()].map(t => t.revision), [1,1])
  assert.equal(targets.get('D1').memory[0].grade, 3)
  assert.equal(targets.get('D2').memory[0].grade, 1)
})

test('assisted application exposes its family, guesses stay outside StudyEvent', () => {
  const rows = [response(heard,'a',{ exposure:{ translation:'yes' } }), response(heard,'b'),
    response(seems,'c',{ guessed:'yes' })]
  assert.ok(!('guessed' in rows[2].event))
  const { targets, audit } = run(rows)
  assert.deepEqual(audit.map(a => a.result), ['translation','repeat','guess'])
  for (const t of targets.values()) {
    assert.equal(t.revision,0)
    assert.equal(t.card,null)
    assert.equal(t.application.length,0)
  }
})

test('clean application is diagnostic only, explicit repeat is excluded', () => {
  const t = run([response(heard,'a'),response(seems,'b',{ exposure:{ repeat:'yes' } })]).targets
  assert.equal(t.get('D1').application.length,1)
  assert.equal(t.get('D1').revision,0)
  assert.equal(t.get('D2').application.length,0)
})

test('same millisecond reverse arrival follows revision; retries do not reschedule', () => {
  const first = response(heard,'z',{ revision:0 })
  const next = response(heard,'a',{ revision:1, exposure:{ repeat:'yes' } })
  const actual = run([next,first,structuredClone(next)])
  assert.deepEqual(actual,run([first,next]))
  assert.deepEqual(actual.targets.get('D1').memory.map(x => x.eventId), ['z','a'])
  assert.equal(actual.targets.get('D1').revision,2)
  assert.throws(() => run([first,{...next, expectedRevision:0}]), /revision conflict/)
})
