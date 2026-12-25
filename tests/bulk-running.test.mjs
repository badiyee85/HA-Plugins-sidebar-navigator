// A bulk action leaves a chat with a turn in flight alone, on every kind of route.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BulkBar,
  addToSelection,
  bulkMutate,
  selectionAtom,
  selectionFor
} from '../desktop-plugin/desktop/plugin.js'
import { legacy, local, machineB, EMPTY, settle, find, fakeGateway, reset } from './action-fixtures.mjs'
import { host, setRouteMockHandler } from './sdk-stub.mjs'

for (const [name, route] of [['legacy', legacy], ['local', local], ['remote', machineB]]) {
  test(`B1 B2 bulk actions skip a chat with a turn in flight on a ${name} route`, async () => {
    for (const [action, method] of [['move', 'session.workspace.move'], ['archive', 'session.archive'], ['delete', 'session.delete']]) {
      reset()
      const gw = fakeGateway({ live: { run: 'working', ask: 'waiting', boot: 'starting' } })
      // As on a real Desktop: the busy map is keyed by runtime id.
      host.state.busyBySession.set({ 'rt-run': true })
      const ids = ['run', 'free', 'ask', 'boot']
      selectionAtom.set(addToSelection(EMPTY, route, ids))
      const outcome = await bulkMutate(action, ids, route, { cwd: '/dummy/b' })
      assert.deepEqual(outcome.skipped, ['run', 'ask', 'boot'], action)
      assert.deepEqual(outcome.done, ['free'], action)
      assert.equal(gw.sent(method).length, 1, `${action}: only the free chat is sent`)
      assert.match(host.lastNotification.message, /3 skipped \(running\)/)
      assert.deepEqual(selectionFor(selectionAtom.get(), route), ['run', 'ask', 'boot'], 'skipped chats stay selected')
    }
  })
}

test('K6 a chat that starts a turn while the batch runs is skipped; a quick batch reads the running chats once', async () => {
  const realNow = Date.now
  try {
    for (const [action, method] of [['move', 'session.workspace.move'], ['archive', 'session.archive'], ['delete', 'session.delete']]) {
      reset()
      Date.now = realNow
      const gw = fakeGateway({
        live: { late: 'idle' },
        // The first change takes 1.1 seconds, and in this time the user writes in the other chat.
        during: { [method]: state => { state.runtimes.get('rt-late').status = 'working'; Date.now = () => realNow() + 1100 } }
      })
      selectionAtom.set(addToSelection(EMPTY, legacy, ['first', 'late']))
      const outcome = await bulkMutate(action, ['first', 'late'], legacy, { cwd: '/dummy/b' })
      assert.deepEqual([outcome.done, outcome.failed, outcome.skipped], [['first'], [], ['late']], action)
      assert.equal(gw.sent(method).length, 1)
      assert.match(host.lastNotification.message, /1 skipped \(running\)/)
      assert.deepEqual(selectionFor(selectionAtom.get(), legacy), ['late'], 'it stays selected')
    }
  } finally {
    Date.now = realNow
  }
  reset()
  const gw = fakeGateway()
  await bulkMutate('archive', ['a', 'b', 'c'], legacy)
  assert.equal(gw.sent('session.active_list').length, 1)
})

test('B1 a chat that is open but idle is not skipped', async () => {
  reset()
  const gw = fakeGateway({ live: { s1: 'idle' } })
  const outcome = await bulkMutate('move', ['s1'], legacy, { cwd: '/dummy/b' })
  assert.deepEqual([outcome.done, outcome.skipped], [['s1'], []])
  assert.equal(gw.sent('session.workspace.move').length, 1)
})

test('B3 when the running chats cannot be read, a bulk action changes nothing and says so', async () => {
  for (const answer of ['refused', 'no list']) {
    reset()
    const calls = []
    setRouteMockHandler(async method => {
      calls.push(method)
      if (method === 'session.active_list' && answer === 'refused') throw new Error('gateway is away')
      return {}
    })
    selectionAtom.set(addToSelection(EMPTY, legacy, ['s1', 's2']))
    find(BulkBar({ route: legacy }), n => n.type === 'button' && n.props.title?.startsWith('Archive'))[0].props.onClick()
    await settle()
    assert.deepEqual(calls.filter(method => method !== 'session.active_list'), [], `${answer}: nothing is changed`)
    assert.match(String(host.lastNotificationError?.err?.message), /which chats are running/)
    assert.deepEqual(selectionFor(selectionAtom.get(), legacy), ['s1', 's2'])
  }
})
