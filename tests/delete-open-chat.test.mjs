// M3: Delete of a chat that is open. The backend refuses every open chat, so an idle one is closed first.
import assert from 'node:assert/strict'
import test from 'node:test'
import { SessionRow, bulkMutate, focusAtom } from '../desktop-plugin/desktop/plugin.js'
import { fakeGateway, find, legacy, reset } from './action-fixtures.mjs'
import { host, setRouteMockHandler } from './sdk-stub.mjs'
import { renderWith } from './react-stub.mjs'

// Row menu, Delete, then the confirmation: the user's path.
async function deleteFromRow(id, route = legacy) {
  const slots = []
  const render = () => renderWith(slots, () => SessionRow({ session: { id, title: id, message_count: 2 }, route }))
  find(render(), n => n.type === 'ContextMenuItem' && n.props.variant === 'destructive')[0].props.onSelect()
  await find(render(), n => n.type === 'ConfirmDialog')[0].props.onConfirm()
}
const methods = gw => gw.calls.map(([method]) => method)
async function inFocus(id, run) {
  const prior = host.state.focusedSessionOwner.get()
  const visited = []
  const navigate = host.navigate
  host.state.focusedSessionOwner.set({ connectionId: '', profile: 'default' })
  host.navigate = to => visited.push(to)
  focusAtom.set(id)
  try {
    await run(visited)
  } finally {
    focusAtom.set('')
    host.navigate = navigate
    host.state.focusedSessionOwner.set(prior)
  }
}

test('M3 row Delete closes an idle open chat and deletes it', async () => {
  reset()
  const gw = fakeGateway({ live: { c1: 'idle' } })
  await deleteFromRow('c1')
  assert.deepEqual(gw.deleted, ['c1'])
  assert.deepEqual(methods(gw), ['session.active_list', 'session.archive', 'config.get', 'session.status', 'session.close', 'session.delete'], 'three reads tell if the open chat is of this profile')
  assert.equal(host.lastNotification.message, 'Session deleted')
})

test('M3 a chat that is not open is not closed', async () => {
  reset()
  const gw = fakeGateway({ live: { other: 'idle' } })
  await deleteFromRow('c1')
  assert.deepEqual([gw.deleted, gw.sent('session.close')], [['c1'], []])
  assert.ok(gw.runtimes.has('rt-other'))
})

test('M3 row Delete refuses a chat at work, and does not close it', async () => {
  for (const status of ['working', 'waiting', 'starting', 'some-new-status']) {
    reset()
    const gw = fakeGateway({ live: { c1: status } })
    await deleteFromRow('c1')
    assert.deepEqual(methods(gw), ['session.active_list'], status)
    assert.match(host.lastNotification.message, /still at work/)
  }
})

test('M3 when the running chats cannot be read, row Delete changes nothing and says so', async () => {
  reset()
  const gw = fakeGateway({ refuse: { 'session.active_list': 'gateway is away' } })
  await deleteFromRow('c1')
  assert.deepEqual(gw.deleted, [])
  assert.match(host.lastNotificationError.err.message, /nothing was changed/)
})

test('M3 bulk Delete: an idle open chat goes; one that starts a turn during the batch stays', async () => {
  reset()
  const gw = fakeGateway({
    live: { idle: 'idle', late: 'idle' },
    during: { 'session.delete': state => { state.runtimes.get('rt-late').status = 'working' } }
  })
  const outcome = await bulkMutate('delete', ['idle', 'late', 'stored'], legacy)
  assert.deepEqual([outcome.done, outcome.failed.map(f => f.id)], [['idle', 'stored'], ['late']])
  assert.match(outcome.failed[0].error.message, /at work now/)
  assert.ok(gw.runtimes.has('rt-late'), 'its turn is not ended')
})

test('M3 the window leaves the open chat before it closes, and comes back when the delete is refused', async () => {
  await inFocus('c1', async visited => {
    reset()
    const gw = fakeGateway({ live: { c1: 'idle' }, during: { 'session.close': state => { state.leftFirst = visited.includes('/') } } })
    await deleteFromRow('c1')
    assert.equal(gw.leftFirst, true)
    assert.deepEqual(visited, ['/'])
  })
  await inFocus('c1', async visited => {
    reset()
    const gw = fakeGateway({ live: { c1: 'idle' }, refuse: { 'session.close': 'no', 'session.delete': 'cannot delete an active session' } })
    await deleteFromRow('c1')
    assert.deepEqual([gw.deleted, visited], [[], ['/']])
    assert.equal(host.lastOpenedSession.sessionId, 'c1')
    assert.match(host.lastNotificationError.err.message, /active session/)
  })
  await inFocus('c1', async visited => {
    reset()
    setRouteMockHandler(async method => {
      if (method === 'session.delete') { assert.deepEqual(visited, []); throw new Error('session not found') }
      return { sessions: [] }
    })
    await deleteFromRow('c1')
    assert.deepEqual(visited, [], 'a chat with no runtime: the window stays until the delete is done')
  })
})
