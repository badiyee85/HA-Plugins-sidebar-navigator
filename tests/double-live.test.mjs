// One standalone gateway serves two profiles, and both have a chat with the same id (a "double"). Hermes keeps the
// live YOLO, the approvals and more by the chat id only, and each close of a chat clears them for that id. So no
// action on the chat of one profile may open or close a chat beside the open chat of the other profile
// (case K3b). A REAL gateway in a throwaway home, dummy chats.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { liveBackendAvailable, startGateway } from './live/gateway.mjs'

const skip = liveBackendAvailable() ? false : 'no Hermes checkout with a working Python found (set HERMES_AGENT_DIR / HERMES_AGENT_PYTHON)'
const agent = profile => ({ connectionId: 'local', mode: 'local', profile, targetProfile: profile })
const [home, work] = [agent('default'), agent('work')]
const SAME = { id: 'same-id', title: 'Same', message_count: 4 }
const READS = ['session.active_list', 'session.archive', 'config.get', 'session.status']

/** The gateway, with each chat open that `open` names. `sent`: the requests of Navigator. */
async function twoProfiles(open) {
  const both = await startGateway({ ownRoot: true })
  await both.call('__mode__', { mode: 'manual' })
  await both.seed({ sessions: [{ id: 'same-id', cwd: '/tmp', messages: 4 }] })
  await both.call('__second__', { name: 'work', ids: ['same-id'] })
  const named = { default: {}, work: { profile: 'work' } }
  const rt = {}
  for (const name of open) rt[name] = (await both.call('session.resume', { session_id: 'same-id', lazy: true, ...named[name] })).session_id
  const sent = []
  resetRouteMocks()
  nav.resetYolo()
  // As Desktop does for a profile that this gateway serves too: it adds `profile`.
  setRouteMockHandler((method, params, extra) => { sent.push([method, params]); return both.call(method, { ...params, ...named[extra.route.profile] }) })
  const holds = async () => [(await both.call('__yolo__', { ids: ['same-id'] })).live.length === 1, (await both.call('__grant__', { id: 'same-id' })).there]
  return {
    both, rt, sent, holds,
    /** The person in the open chat turns YOLO on and allows a command for this session. */
    async arm(name) {
      await both.call('config.set', { ...nav.yoloParams(rt[name], true), ...named[name] })
      await both.call('__grant__', { id: 'same-id', make: true })
      assert.deepEqual(await holds(), [true, true], 'control')
    },
    roster: async () => (await both.call('session.active_list', {})).sessions,
    stored: async () => ({ default: await both.call('__stored__', { name: 'default', id: 'same-id' }), work: await both.call('__stored__', { name: 'work', id: 'same-id' }) })
  }
}
const bulk = async (action, route) => {
  const { done, failed } = await nav.bulkMutate(action, ['same-id'], route, { cwd: '/usr' })
  if (failed.length) throw failed[0].error
  return done
}
const ACTIONS = {
  rename: route => nav.renameSession(SAME, route, 'New name'),
  export: route => nav.fetchSessionMessages(SAME, route),
  delete: route => bulk('delete', route),
  move: route => bulk('move', route),
  zap: route => nav.setSessionYolo(SAME, route, true)
}

for (const [mine, other] of [[home, 'work'], [work, 'default']]) {
  test(`K3b the open chat of "${other}" keeps its live YOLO and approvals after Rename, Export, Delete, Move and the zap on the chat of "${mine.profile}" (real gateway)`, { skip }, async () => {
    const gw = await twoProfiles([other])
    try {
      await gw.arm(other)
      const [before, stored] = [await gw.roster(), await gw.stored()]
      const wrong = []
      for (const [name, act] of Object.entries(ACTIONS)) {
        gw.sent.length = 0
        const said = await act(mine).then(() => 'done', error => error.message)
        const state = await gw.holds()
        if (!state.every(Boolean)) wrong.push(`${name}: ${state}`)
        else {
          assert.match(said, name === 'zap' ? /open in another profile.*Nothing was changed/ : /^This chat was not \w+: .*open in another profile/, name)
          assert.deepEqual(gw.sent.filter(([method]) => !READS.includes(method)), [], `${name}: only reads`)
        }
        await gw.arm(other)
      }
      assert.deepEqual(wrong, [], '[YOLO, approval] of the other chat')
      assert.deepEqual(await gw.stored(), stored, 'no title, folder or YOLO changed')
      assert.deepEqual(await gw.roster(), before, 'the questions attach to no chat and mark none as used')

      host.ensureAgent = async () => {}
      await nav.branchSession(SAME, mine)
      assert.deepEqual(await bulk('archive', mine), ['same-id'])
      assert.deepEqual(await gw.holds(), [true, true], 'Branch and Archive go by the stored chat')

      // Control: this test can see the fault. Open and close beside the open chat is what clears it.
      const { session_id } = await gw.both.call('session.resume', { session_id: 'same-id', lazy: true, ...(other === 'work' ? {} : { profile: 'work' }) })
      await gw.both.call('session.close', { session_id })
      assert.deepEqual(await gw.holds(), [false, false])
    } finally {
      host.ensureAgent = undefined
      resetRouteMocks()
      await gw.both.stop()
    }
  })
}

test('K3a both chats are open: Rename and Export reach the chat of the row, and nothing that acts on both is sent (real gateway)', { skip }, async () => {
  const gw = await twoProfiles(['work', 'default'])
  try {
    for (const [mine, count] of [[home, 4], [work, 2]]) {
      await gw.arm('work')
      const before = await gw.roster()
      gw.sent.length = 0
      await nav.renameSession(SAME, mine, `Name in ${mine.profile}`)
      assert.equal((await gw.stored())[mine.profile].title, `Name in ${mine.profile}`)
      assert.equal((await nav.fetchSessionMessages(SAME, mine)).length, count)
      for (const name of ['delete', 'move', 'zap']) await assert.rejects(ACTIONS[name](mine), /open in another profile/, name)
      assert.deepEqual([...new Set(gw.sent.map(([method]) => method))].filter(method => !READS.includes(method)), ['session.title', 'session.history'])
      assert.deepEqual(await gw.holds(), [true, true])
      assert.deepEqual((await gw.roster()).map(row => [row.id, row.last_active]), before.map(row => [row.id, row.last_active]))
    }
    assert.equal((await gw.stored()).default.title, 'Name in default')
  } finally {
    resetRouteMocks()
    await gw.both.stop()
  }
})

test('K3a only the chat of the row is open: each action works, with no resume, and the questions cost no account request (real gateway)', { skip }, async () => {
  for (const mine of [home, work]) {
    const gw = await twoProfiles([mine.profile])
    try {
      await gw.both.call('__agent__', { session_id: gw.rt[mine.profile] })
      const portal = await gw.both.portalCalls()
      for (const name of ['rename', 'export', 'zap', 'move', 'delete']) {
        if (name === 'delete') assert.deepEqual((await gw.roster()).map(row => row.id), [gw.rt[mine.profile]], 'still open')
        await ACTIONS[name](mine)
      }
      const now = await gw.stored()
      const other = mine === home ? 'work' : 'default'
      assert.deepEqual([now[mine.profile].there, now[other].there, now[other].yolo, now[other].title === 'New name'], [false, true, false, false])
      assert.equal(gw.sent.some(([method]) => method === 'session.resume'), false)
      assert.equal(await gw.both.portalCalls(), portal)
    } finally {
      resetRouteMocks()
      await gw.both.stop()
    }
  }
})
