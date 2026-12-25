// How the last turn of a chat ended (cases L3 to L17). The frames here have the
// shapes that tests/last-turn-live.test.mjs records from the real gateways.
import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { find, legacy, local, machineB } from './action-fixtures.mjs'

const NOW = 1_797_340_000_000
const MIN = 60_000
let rows
let sent
beforeEach(() => {
  resetRouteMocks()
  nav.resetCacheWarmth()
  nav.resetLastTurns()
  rows = [{ id: 'rt-1', session_key: 'c1', status: 'idle', last_active: NOW / 1000, message_count: 2 }]
  sent = []
  setRouteMockHandler(async method => { sent.push(method); return { sessions: method === 'session.active_list' ? rows.map(r => ({ ...r })) : [] } })
})

// Desktop puts the profile on each event, and the machine when it has a registry id.
const start = (id = 'rt-1', tag = {}) => nav.recordLastTurn({ type: 'message.start', session_id: id, profile: 'default', ...tag })
const end = (payload, id = 'rt-1', tag = {}) => {
  const event = { type: 'message.complete', session_id: id, payload, profile: 'default', ...tag }
  nav.recordCacheWarmth(event)
  nav.recordLastTurn(event)
}
const usage = minutes => ({ usage: { cache_warm_until: (NOW + minutes * MIN) / 1000 } })
const status = async ({ route = legacy, at = 0, id = 'c1' } = {}) => nav.liveStatusForRow(await nav.fetchLiveActivity(route, undefined, NOW + at * MIN), route, id)
const mark = async options => nav.chatState(await status(options))?.state ?? null
const run = async payload => { nav.resetLastTurns(); start(); end({ ...usage(60), ...payload }); return mark() }

test('L3 L4 L5 L8 L9 L12 L13 the end of a turn, and the mark for it', async () => {
  const table = [
    [{ status: 'complete' }, 'done'],
    [{ status: 'interrupted' }, 'stopped'],
    [{ status: 'error', error: 'Dummy error' }, 'failed'],
    // Not a stop by the user: a program pauses the turn and continues it, or the gateway itself stopped.
    [{ status: 'interrupted', paused: true }, null],
    [{ status: 'interrupted', outcome: 'cancelled', warning: 'Gateway restarting: this turn was interrupted and will not be run again.' }, null],
    // Complete, but not a normal end.
    [{ status: 'complete', unsaved: 'disk' }, null],
    [{ status: 'complete', failure_reason: 'disk_full', warning: 'The disk is full' }, null],
    [{ status: 'complete', warning: 'A note about the history' }, 'done'],
    // No status, or one that Navigator does not know: nothing is guessed.
    [{ text: '' }, null], [{ text: '', outcome: 'cancelled' }, null], [{ status: 'later' }, null]
  ]
  for (const [payload, expected] of table) assert.equal(await run(payload), expected, JSON.stringify(payload))
})

test('L3 done shows only while the flame is tall', async () => {
  for (const [minutes, expected] of [[60, 'done'], [50, null], [49, null], [5, null], [0, null]]) {
    end({ status: 'complete', ...usage(minutes) })
    assert.equal(await mark(), expected, `${minutes} min`)
  }
  end({ status: 'complete', ...usage(60) })
  assert.deepEqual([await mark({ at: 9 }), await mark({ at: 10 }), await mark({ at: 61 })], ['done', null, null], 'it ages with the poll')
  end({ status: 'complete', usage: {} })
  nav.resetCacheWarmth()
  assert.equal(await mark(), null, 'no known cache, no dance')
})

test('L4 L5 stopped and failed stay when the cache is cold, until a new turn starts (L6)', async () => {
  for (const [payload, expected] of [[{ status: 'interrupted' }, 'stopped'], [{ status: 'error' }, 'failed'], [{ status: 'complete', ...usage(600) }, 'done']]) {
    end(payload)
    assert.equal(await mark({ at: 300 }), expected)
    start()
    assert.equal(await mark({ at: 300 }), null, `${expected} goes when a turn starts`)
  }
})

test('L12 a completion with no status does not end the turn, and does not remove the mark of the last one', async () => {
  end({ status: 'interrupted' })
  end({ text: '', content: '', admission_id: 'a-2', outcome: 'cancelled' }) // a queued message that was withdrawn
  assert.equal(await mark(), 'stopped')
})

test('L10 L14 a chat that was not heard has no mark, also when a restart gave it a new runtime id', async () => {
  assert.equal(await mark(), null)
  end({ status: 'interrupted' }, 'rt-other')
  assert.equal(await mark(), null)
  end({ status: 'interrupted' })
  assert.equal(await mark(), 'stopped', 'control')
  rows = [{ ...rows[0], id: 'rt-2' }]
  assert.equal(await mark(), null)
})

test('L15 a later turn that was not heard removes the mark', async () => {
  // The poll can still see the end of the heard turn: that is not a new turn.
  end({ status: 'interrupted' })
  rows[0].status = 'working'
  assert.deepEqual([await mark(), await mark()], ['working', 'working'], 'two polls: a goal check can take a while')
  Object.assign(rows[0], { status: 'idle', message_count: 3 })
  assert.equal(await mark(), 'stopped')
  // Seen at work again, with no start heard.
  rows[0].status = 'working'
  assert.equal(await mark(), 'working')
  rows[0].status = 'idle'
  assert.equal(await mark(), null)
  // Between two polls: only the number of messages tells it.
  end({ status: 'interrupted' })
  assert.equal(await mark(), 'stopped')
  rows[0].message_count = 4
  assert.equal(await mark(), null)
  rows[0].message_count = 2
  assert.equal(await mark(), null, 'and it does not come back')
})

test('L15 a chat that only opens again keeps its mark', async () => {
  end({ status: 'interrupted' })
  assert.equal(await mark(), 'stopped')
  rows[0].last_active += 999
  assert.equal(await mark(), 'stopped')
})

test('P2 the list of subagents was not read: no mark, because the chat can still have work', async () => {
  let roster = async () => ({ sessions: [{ session_id: 'c1', subagents: 2, background: 0, tasks: [] }] })
  setRouteMockHandler(async method => (method === 'session.active_list' ? { sessions: rows.map(r => ({ ...r })) } : roster()))
  for (const [payload, expected] of [[{ status: 'complete' }, 'done'], [{ status: 'interrupted' }, 'stopped'], [{ status: 'error' }, 'failed']]) {
    end({ ...usage(60), ...payload })
    const working = roster
    assert.equal(await mark(), 'helpers', 'control')
    roster = async () => { throw new Error('timed out') }
    assert.equal(await mark(), null, `${expected}, not read`)
    roster = async () => ({ sessions: [] })
    assert.equal(await mark(), expected, 'read again: no subagents')
    roster = working
  }
})

test('L16 an event counts only for the machine that sent it', async () => {
  const sameId = [{ id: 'c1', session_key: 'c1', status: 'idle', message_count: 2 }]
  rows = sameId
  end({ status: 'interrupted' }, 'c1', { connectionId: 'machine-b', profile: 'work' })
  assert.deepEqual([await mark({ route: local }), await mark({ route: machineB })], [null, 'stopped'])
  end({ status: 'error' }, 'c1', { connectionId: 'local' })
  assert.deepEqual([await mark({ route: local }), await mark({ route: machineB })], ['failed', null])
})

test('P3 a copy of a chat has the same id: the end of a turn counts only for the agent that the event names', async () => {
  rows = [{ id: 'local-1', session_key: 'local-1', status: 'idle', message_count: 4 }]
  const id = 'local-1'
  const work = { ...local, profile: 'work', targetProfile: 'work' }
  // Two profiles of one machine.
  end({ status: 'error' }, id, { connectionId: 'local', profile: 'work' })
  assert.deepEqual([await mark({ route: local, id }), await mark({ route: work, id })], [null, 'failed'])
  // No machine on the event: Desktop's first connection, so this machine and no other.
  host.state.connectionId.set('local')
  try {
    end({ status: 'error' }, id)
    assert.deepEqual([await mark({ route: local, id }), await mark({ route: { ...machineB, profile: 'default', targetProfile: 'default' }, id })], ['failed', null])
    // The window shows another machine now: an event with no machine can be from either one.
    host.state.connectionId.set('machine-b')
    end({ status: 'error' }, id)
    assert.deepEqual([await mark({ route: local, id }), await mark({ route: { ...machineB, profile: 'default', targetProfile: 'default' }, id })], [null, null])
  } finally {
    host.state.connectionId.set('')
  }
  // No profile: nobody can say whose turn it was.
  end({ status: 'error' }, id, { connectionId: 'local', profile: undefined })
  assert.equal(await mark({ route: local, id }), null)
})

test('P3 a route whose agent has another name in Hermes: both names are that agent', async () => {
  const renamed = { ...machineB, profile: 'studio', targetProfile: 'work' }
  for (const profile of ['work', 'studio']) {
    end({ status: 'interrupted' }, 'rt-1', { connectionId: 'machine-b', profile })
    assert.equal(await mark({ route: renamed }), 'stopped', profile)
  }
})

test('P3 a start removes the mark also when the event does not name its agent', async () => {
  end({ status: 'interrupted' })
  assert.equal(await mark(), 'stopped', 'control')
  start('rt-1', { profile: undefined })
  assert.equal(await mark(), null)
})

test('L17 the record is bounded, in memory only, and costs no request', async () => {
  const max = nav.CACHE_WARM_MAX_ENTRIES
  for (let i = 0; i <= max; i += 1) end({ status: 'interrupted' }, `rt-${i}`)
  rows = Array.from({ length: max + 1 }, (_, i) => ({ id: `rt-${i}`, session_key: `s-${i}`, status: 'idle', message_count: 2 }))
  sent = []
  const { byStoredId } = await nav.fetchLiveActivity(legacy, undefined, NOW)
  assert.equal(Object.values(byStoredId).filter(entry => entry.lastTurn === 'stopped').length, max)
  assert.equal(byStoredId['s-0'].lastTurn, null, 'the oldest one goes')
  assert.deepEqual(sent.sort(), ['session.active_list', 'subagent.roster'])
})

test('junk frames are ignored', async () => {
  end({ status: 'interrupted' })
  for (const junk of [undefined, null, {}, { type: 'message.start' }, { type: 'message.start', session_id: '' }, { type: 'message.complete', session_id: 'rt-1' },
    { type: 'message.complete', session_id: 'rt-1', payload: 'x' }, { type: 'session.usage', session_id: 'rt-1', payload: { status: 'complete' } }]) nav.recordLastTurn(junk)
  assert.equal(await mark(), 'stopped')
})

test('the words, and the place in the row', async () => {
  const said = async payload => { end({ ...usage(57), ...payload }); return nav.chatState(await status()).title }
  assert.equal(await said({ status: 'complete' }), 'Done: the last turn is complete, and the prompt cache is hot (~57m left).')
  assert.equal(await said({ status: 'interrupted' }), 'Stopped: the last turn was stopped before it ended.')
  assert.equal(await said({ status: 'error' }), 'Failed: the last turn ended with an error.')
  const tree = nav.SessionRow({ session: { id: 'c1', title: 'Chat', message_count: 2 }, focused: false, allProjects: [], route: local, liveStatus: await status() })
  assert.equal(find(tree, n => n.type === nav.StateSprite)[0].props.state, 'failed')
})

test('register() hears the start and the end of each turn', async () => {
  const heard = []
  plugin.register({ storage: { get: () => undefined, set: () => {}, remove: () => {} }, os: {}, register: () => {}, onEvent: (type, listener) => { heard.push([type, listener]); return () => {} } })
  const emit = event => heard.filter(([type]) => type === event.type).forEach(([, listener]) => listener(event))
  emit({ type: 'message.complete', session_id: 'rt-1', profile: 'default', payload: { status: 'interrupted' } })
  assert.equal(await mark(), 'stopped')
  emit({ type: 'message.start', session_id: 'rt-1' })
  assert.equal(await mark(), null)
})
