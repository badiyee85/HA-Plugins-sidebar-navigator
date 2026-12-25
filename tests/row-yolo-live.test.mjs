// The zap on a chat row against the REAL gateways, in throwaway homes with dummy chats:
// the handlers of the standalone gateway, and a real shared (canonical) gateway process behind
// Desktop's own protocol class. "Is it on" is asked from Hermes, never from the plugin.
// Case ids are Y1 and so on. Skips when no Hermes checkout is found.
import assert from 'node:assert/strict'
import test, { after, before, beforeEach } from 'node:test'
import { SessionRow, YoloButton, recordSessionYolo, resetYolo, setSessionYolo } from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { find, legacy } from './action-fixtures.mjs'
import { desktopOn } from './live/desktop-client.mjs'
import { loadDesktopModule } from './live/desktop-module.mjs'
import { liveBackendAvailable, startCanonicalGateway, startGateway } from './live/gateway.mjs'

const skip = liveBackendAvailable() ? false : 'no Hermes checkout with a working Python found'
const sharedSkip = skip || (await loadDesktopModule('api/canonical-protocol.ts') ? false : 'no Hermes Desktop source checkout found, or this Node cannot load it')

// A standalone gateway in a home that is no profile (this throwaway one) calls itself `custom`.
const standalone = { ...legacy, targetProfile: 'custom' }
let route = standalone

let gw
before(async () => {
  if (skip) return
  gw = await startGateway()
  // The default mode is `smart`: a model decides first. Here a person must be asked.
  await gw.call('__mode__', { mode: 'manual' })
})
after(async () => { await gw?.stop() })

let errors = []
function useBackend(request) {
  resetRouteMocks()
  resetYolo()
  errors = []
  host.notifyError = (error, title) => errors.push(`${title}: ${error.message}`)
  const sent = []
  setRouteMockHandler((method, params) => { sent.push([method, params]); return request(method, params) })
  return sent
}
beforeEach(() => { resetYolo(); route = standalone; events = [] })

const zap = id => {
  const node = find(SessionRow({ session: { id, title: id }, focused: false, allProjects: [], route }), n => n.type === YoloButton)[0]
  return node.type(node.props).props
}
/** A real click on the zap of the row, to its end. */
async function click(id) {
  zap(id).onClick({ stopPropagation() {} })
  assert.equal(zap(id)['aria-busy'], true)
  for (let i = 0; i < 600 && zap(id)['aria-busy']; i += 1) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(zap(id)['aria-busy'], undefined, 'the change ended')
  return zap(id)['data-yolo']
}

let counter = 0
async function seed(count) {
  const ids = Array.from({ length: count }, () => `yolo-${++counter}`)
  await gw.seed({ sessions: ids.map(id => ({ id, title: id, cwd: '/tmp', messages: 2 })) })
  return ids
}
// A standalone gateway sends its event before its answer, and Desktop gives it to the plugin.
let events = []
const standaloneOn = backend => async (method, params) => {
  const answer = await backend.call(method, params)
  for (const event of await backend.call('__events__')) { events.push(event); recordSessionYolo(event) }
  return answer
}
const later = async (ms, run) => { const real = Date.now; Date.now = () => real() + ms; try { return await run() } finally { Date.now = real } }
const truth = ids => gw.call('__yolo__', { ids })
const guard = id => gw.call('__guard__', { session_id: id })
const ASKS = { approved: false, asked: 1 }
const RUNS = { approved: true, asked: 0 }
const nothingWider = async ids => { const { process, mode } = await truth(ids); assert.deepEqual([process, mode], [false, 'manual'], 'nothing wider than the chat') }

test('Y3 Y4 a closed chat: one click, and it is really on when the chat opens later, for that chat only (real gateway)', { skip }, async () => {
  const sent = useBackend((method, params) => gw.call(method, params))
  const [chat, other] = await seed(2)
  assert.deepEqual([await guard(chat), await guard(other)], [ASKS, ASKS], 'control: Hermes asks in both chats')

  assert.equal(await click(chat), 'on')
  assert.deepEqual(errors, [])
  assert.deepEqual(sent.map(([method]) => method), ['session.active_list', 'session.resume', 'config.set', 'config.set', 'session.active_list', 'session.close'])
  assert.deepEqual(sent.filter(([method]) => method === 'config.set').map(([, params]) => [params.key, params.value]), [['fast', 'status'], ['yolo', '1']], 'first the question if Hermes refuses a dead id')
  assert.deepEqual((await gw.call('session.active_list', {})).sessions, [], 'the borrowed chat is closed again')
  // The close took the live flag away, as a restart does. The stored one stays.
  assert.deepEqual(await truth([chat, other]), { live: [], stored: [chat], process: false, mode: 'manual' })

  const runtimes = []
  for (const id of [chat, other]) runtimes.push((await gw.call('session.resume', { session_id: id, lazy: true })).session_id)
  assert.deepEqual([await guard(chat), await guard(other)], [RUNS, ASKS], 'the command guard of Hermes')
  assert.deepEqual((await truth([chat, other])).live, [chat])

  assert.equal(await click(chat), 'unknown', 'it is off, but no answer of this gateway proves it for a chat with no agent')
  assert.deepEqual([await guard(chat), await guard(other)], [ASKS, ASKS])
  assert.deepEqual(await truth([chat, other]), { live: [], stored: [], process: false, mode: 'manual' })
  for (const session_id of runtimes) await gw.call('session.close', { session_id })
})

test('Y2 Y12 an open chat stays open, and the event of Hermes agrees with the zap (real gateway)', { skip }, async () => {
  const sent = useBackend(standaloneOn(gw))
  const [chat, other] = await seed(2)
  const { session_id } = await gw.call('session.resume', { session_id: chat, lazy: true })
  await gw.call('__agent__', { session_id })
  await gw.call('__events__')

  for (const [state, verdict] of [['on', RUNS], ['off', ASKS], ['on', RUNS]]) {
    assert.equal(await click(chat), state)
    assert.deepEqual([await guard(chat), await guard(other)], [verdict, ASKS])
    const event = events.pop()
    assert.equal(event.payload.yolo, state === 'on')
    resetYolo()
    recordSessionYolo(event)
    assert.equal(zap(chat)['data-yolo'], state === 'on' ? 'on' : 'unknown', 'an event alone can say ON, never OFF')
    assert.equal(zap(other)['data-yolo'], 'unknown')
  }
  assert.ok(!sent.some(([method]) => method === 'session.close'))
  await nothingWider([chat, other])
  await gw.call('session.close', { session_id })
})

test('Y13 approvals off for the whole agent: the event of Hermes makes the zap lit and disabled (real gateway)', { skip }, async () => {
  useBackend((method, params) => gw.call(method, params))
  const [chat, other] = await seed(2)
  const { session_id } = await gw.call('session.resume', { session_id: chat, lazy: true })
  await gw.call('__agent__', { session_id })
  await gw.call('__events__')
  for (const [mode, state] of [['off', 'agent'], ['manual', 'unknown']]) {
    await gw.call('__mode__', { mode })
    for (const event of await gw.call('__events__')) recordSessionYolo(event)
    assert.equal(zap(other)['data-yolo'], state)
  }
  assert.equal(zap(chat)['data-yolo'], 'unknown', 'the event says yolo false; that is no read')
  await gw.call('session.close', { session_id })
})

test('Y6 Y8 an unknown chat, and a runtime that is gone, show the error of Hermes and widen nothing (real gateway)', { skip }, async () => {
  useBackend((method, params) => gw.call(method, params))
  const [chat] = await seed(1)
  assert.equal(await click('no-such-chat'), 'unknown')
  assert.match(errors.join(), /YOLO was not changed for this chat: .*not found/i)

  // The runtime goes away between the resume and the change.
  const sent = useBackend(async (method, params) => {
    if (method === 'config.set' && params.key === 'yolo') await gw.call('session.close', { session_id: params.session_id })
    return gw.call(method, params)
  })
  assert.equal(await click(chat), 'unknown')
  assert.deepEqual(errors, ['YOLO was not changed for this chat: session not found'])
  assert.equal(sent.filter(([method, params]) => method === 'config.set' && params.key === 'yolo').length, 1)
  await nothingWider([chat])

  // Control: what the guard of the plugin keeps away. Without an id, Hermes turns it on for its whole process.
  await gw.call('config.set', { key: 'yolo', session_id: '', value: '1' })
  assert.equal((await truth([chat])).process, true)
  await gw.call('config.set', { key: 'yolo', session_id: '', value: '0' })
  await nothingWider([chat])
})

test('a click costs no request to the Nous portal (real gateway)', { skip }, async () => {
  useBackend((method, params) => gw.call(method, params))
  const [chat] = await seed(1)
  const before = await gw.portalCalls()
  await click(chat)
  assert.equal(await gw.portalCalls(), before)
})

test('Y4 Y10 a shared gateway: on for that chat only, also after it closes, and a real turn runs without a question', { skip: sharedSkip }, async () => {
  route = legacy
  const shared = await startCanonicalGateway({ serverHalf: false })
  const status = async id => (await shared.call('session.active_list')).sessions.find(row => row.id === id)?.status
  const until = async (id, wanted) => {
    for (let i = 0; i < 600; i += 1) {
      if (await status(id) === wanted) return
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.fail(`${id} is ${await status(id)}, not ${wanted}`)
  }
  const flag = async session_id => {
    await shared.call('session.resume', { session_id })
    return (await shared.call('config.get', { key: 'yolo', session_id })).value
  }
  try {
    const sent = useBackend(await desktopOn(shared))
    const [{ id: open }, { id: closed }, { id: other }] = [
      await shared.call('__chat__', { text: 'one' }), await shared.call('__chat__', { text: 'two' }), await shared.call('__chat__', { text: 'three' })]
    await shared.call('__close__', { session_id: closed })
    assert.deepEqual([await flag(open), await flag(other)], ['0', '0'], 'control')

    assert.equal(await click(open), 'on', errors.join())
    assert.equal(await click(closed), 'on', errors.join())
    for (const [method, params] of sent.filter(([name]) => name === 'config.set')) assert.deepEqual(Object.keys(params), ['key', 'session_id', 'value'], method)
    assert.deepEqual([await flag(open), await flag(closed), await flag(other)], ['1', '1', '0'])
    assert.equal((await shared.call('config.get', { key: 'approvals.mode' })).value, 'manual')

    await shared.call('__close__', { session_id: open })
    assert.equal(await flag(open), '1', 'it stays on after the last window leaves the chat')

    // A real turn with a dangerous dummy command, in the chat that was closed at the click.
    await shared.call('__dummy__', { make: true })
    await shared.call('__start__', { session_id: other, text: 'delete the dummy' })
    await until(other, 'waiting')
    assert.equal((await shared.call('__dummy__')).there, true, 'control: the other chat asks first')
    await shared.call('__turn__', { session_id: closed, text: 'delete the dummy' })
    assert.equal((await shared.call('__dummy__')).there, false, 'the command ran without a question')
    assert.equal(await status(other), 'waiting')

    assert.equal(await click(closed), 'off')
    assert.deepEqual([await flag(open), await flag(closed)], ['1', '0'])
    await assert.rejects(setSessionYolo({ id: 'no-such-chat' }, route, true), /not_found|not found/)
    assert.equal(await flag(other), '0')
  } finally {
    resetRouteMocks()
    await shared.stop()
  }
})

test('K4 the zap of a compacted and of a reset chat has one state in All agents, Projects and Timeline, and a click in each view reaches the chat (real shared gateway)', { skip: sharedSkip }, async () => {
  route = legacy
  const shared = await startCanonicalGateway({ serverHalf: false })
  try {
    useBackend(await desktopOn(shared))
    const flag = async session_id => (await shared.call('config.get', { key: 'yolo', session_id })).value
    for (const operation of ['compress', 'reset']) {
      const { id } = await shared.call('__chat__', { text: 'a long chat '.repeat(40), turns: 4 })
      const held = await shared.call('session.resume', { session_id: id })
      await shared.call('session.mutate', { session_id: id, request_id: operation, expected_revision: held.revision, expected_generation: held.execution_generation, operation, payload: {} })
      await shared.call('__turn__', { session_id: id, text: 'dummy' })
      const db = await shared.call('__rows__')
      const tip = Object.keys(db).find(key => db[key].parent === id)
      const rows = {
        all: (await shared.call('__http__', { path: '/api/profiles/sessions?limit=500&offset=0&min_messages=0&archived=exclude&order=created&profile=default' })).sessions.find(r => r.id === tip),
        projects: (await shared.call('projects.tree', { preview_limit: 100 })).projects.flatMap(p => p.previewSessions || []).find(r => r.id === tip),
        timeline: { id, message_count: 2 }
      }
      const zaps = () => Object.values(rows).map(session => { const node = find(SessionRow({ session, focused: false, allProjects: [], route }), n => n.type === YoloButton)[0]; return node.type(node.props).props['data-yolo'] })
      assert.deepEqual(zaps(), ['unknown', 'unknown', 'unknown'])
      for (const [view, row] of Object.entries(rows)) {
        assert.equal(await setSessionYolo(row, route, true), 'on')
        assert.deepEqual([zaps(), await flag(id)], [['on', 'on', 'on'], '1'], `${operation}, ${view}`)
        assert.equal(await setSessionYolo(row, route, false), 'off')
        assert.deepEqual([zaps(), await flag(id)], [['off', 'off', 'off'], '0'], `${operation}, ${view}`)
      }
    }
  } finally {
    resetRouteMocks()
    await shared.stop()
  }
})

test('K4 a standalone gateway with chats of a shared one: the click reaches the part of the row, not the part before the reset (real gateway)', { skip }, async () => {
  useBackend((method, params) => gw.call(method, params))
  await gw.seed({ sessions: [{ id: 'local-old' }, { id: 'part-new' }] })
  const row = { id: 'part-new', chat_id: 'local-old', _lineage_ids: ['local-old', 'part-new'] }
  assert.equal(await setSessionYolo(row, route, true), 'on')
  assert.deepEqual((await truth(['local-old', 'part-new'])).stored, ['part-new'])
})

test('R2c approvals.mode off, closed chat: click, click, and the zap does not say OFF while the guard approves (real gateway)', { skip }, async () => {
  useBackend(standaloneOn(gw))
  const [chat] = await seed(1)
  await gw.call('__mode__', { mode: 'off' })
  try {
    assert.deepEqual([await click(chat), await click(chat)], ['on', 'agent'])
    assert.deepEqual(await guard(chat), RUNS, 'control: Hermes does not ask')
  } finally {
    await gw.call('__mode__', { mode: 'manual' })
  }
})

test('R2d Hermes started with --yolo: a closed chat is not read, an open one stays ON (real gateway)', { skip }, async () => {
  const forced = await startGateway({ env: { HERMES_YOLO_MODE: '1' } })
  try {
    useBackend(standaloneOn(forced))
    await forced.call('__mode__', { mode: 'manual' })
    await forced.seed({ sessions: [{ id: 'closed' }, { id: 'open' }] })
    assert.deepEqual([await click('closed'), await click('closed')], ['on', 'unknown'])
    const { session_id } = await forced.call('session.resume', { session_id: 'open', lazy: true })
    await forced.call('__agent__', { session_id })
    assert.deepEqual([await click('open'), await click('open')], ['on', 'on'])
    for (const id of ['closed', 'open']) assert.deepEqual(await forced.call('__guard__', { session_id: id }), RUNS, 'control: Hermes does not ask')
  } finally {
    await forced.stop()
  }
})

const twoProfiles = async () => {
  const both = await startGateway({ ownRoot: true })
  await both.call('__mode__', { mode: 'manual' })
  await both.seed({ sessions: [{ id: 'same-id' }, { id: 'd2' }] })
  await both.call('__second__', { name: 'work', ids: ['same-id', 'w2'] })
  resetRouteMocks()
  resetYolo()
  errors = []
  host.notifyError = (error, title) => errors.push(`${title}: ${error.message}`)
  // As Desktop does for a profile that this gateway serves too: it adds `profile`.
  const request = standaloneOn(both)
  setRouteMockHandler((method, params, extra) => request(method, extra?.route?.profile === 'work' ? { ...params, profile: 'work' } : params))
  return both
}
const work = { connectionId: 'local', mode: 'local', profile: 'work', targetProfile: 'work' }
const home = { ...work, profile: 'default', targetProfile: 'default' }

test('R1 the same chat id in two profiles: a click on the row of `work` does not change the chat of `default` (real gateway)', { skip }, async () => {
  const both = await twoProfiles()
  const stored = async () => [(await both.call('__stored__', { name: 'default', id: 'same-id' })).yolo, (await both.call('__stored__', { name: 'work', id: 'same-id' })).yolo]
  try {
    const { session_id } = await both.call('session.resume', { session_id: 'same-id', lazy: true })
    route = work
    assert.equal(await click('same-id'), 'unknown')
    assert.match(errors.join(), /open in another profile/)
    assert.deepEqual(await stored(), [false, false])
    assert.deepEqual((await both.call('session.active_list', {})).sessions.map(r => r.id), [session_id], 'the chat of `default` stays open, and only that one')

    // The row of `default` itself still works, and so does `work` when the other one is closed.
    route = home
    errors = []
    assert.equal(await click('same-id'), 'on', errors.join())
    assert.deepEqual(await stored(), [true, false])
    await both.call('session.close', { session_id })
    route = work
    assert.equal(await click('same-id'), 'on', errors.join())
    assert.deepEqual(await stored(), [true, true])
  } finally {
    resetRouteMocks()
    await both.stop()
  }
})

test('P1 a refused click leaves the prompts of the other profile on: YOLO is stored for `work`, and the same id of `default` is open (real gateway)', { skip }, async () => {
  const both = await twoProfiles()
  try {
    route = work
    assert.equal(await click('same-id'), 'on', errors.join())
    const { session_id } = await both.call('session.resume', { session_id: 'same-id', lazy: true })
    const asks = async () => !(await both.call('__guard__', { session_id: 'same-id' })).approved
    for (const focused of ['', 'same-id']) {
      resetYolo()
      errors = []
      assert.equal(await asks(), true, 'control: the chat of `default` asks before the click')
      host.state.focusedStoredSessionId.set(focused)
      assert.equal(await click('same-id'), 'unknown')
      assert.match(errors.join(), /open in another profile/)
      assert.equal(await asks(), true, focused ? 'in focus' : 'not in focus')
      assert.deepEqual((await both.call('session.active_list', {})).sessions.map(r => r.id), [session_id], 'only the chat of `default` is open')
    }
    // Control: the resume alone is what turns the prompts off.
    await both.call('session.resume', { session_id: 'same-id', lazy: true, profile: 'work' })
    assert.equal(await asks(), false)
  } finally {
    host.state.focusedStoredSessionId.set('')
    resetRouteMocks()
    await both.stop()
  }
})

test('R2f two profiles on one gateway: a mode change in one does not make the zap of the other OFF (real gateway)', { skip }, async () => {
  const both = await twoProfiles()
  try {
    const open = []
    for (const [id, profile] of [['d2'], ['w2', 'work']]) open.push((await both.call('session.resume', { session_id: id, lazy: true, ...(profile ? { profile } : {}) })).session_id)
    for (const session_id of open) await both.call('__agent__', { session_id })
    await both.call('__events__')
    route = work
    const hear = async () => { for (const event of await both.call('__events__')) recordSessionYolo(event) }
    await both.call('config.set', { key: 'approvals.mode', value: 'off', profile: 'work' })
    await hear()
    assert.equal(zap('w2')['data-yolo'], 'agent')
    await both.call('__mode__', { mode: 'manual' }) // of `default`
    await hear()
    assert.equal(zap('w2')['data-yolo'], 'unknown')
    assert.deepEqual(await both.call('__guard_in__', { name: 'work', session_id: 'w2' }), RUNS, 'control: Hermes does not ask in `work`')
    assert.equal(await click('w2'), 'agent', 'the event of the click has the mode of `work`')
  } finally {
    resetRouteMocks()
    await both.stop()
  }
})

test('R2a R2b a shared gateway: another client turns YOLO on, and a restart; the zap never says OFF while a command runs', { skip: sharedSkip }, async () => {
  route = legacy
  const shared = await startCanonicalGateway({ serverHalf: false })
  let request
  const connect = async () => { request = await desktopOn(shared); return useBackend(request) }
  const hear = async () => {
    await new Promise(resolve => setTimeout(resolve, 1000))
    const frames = (await shared.call('__frames__', { info: true })).filter(f => f.payload?.profile_name)
    frames.forEach(recordSessionYolo)
    return frames
  }
  const flag = async session_id => {
    await shared.call('__other__', { method: 'session.resume', params: { session_id } })
    return (await shared.call('__other__', { method: 'config.get', params: { key: 'yolo', session_id } })).value
  }
  const runsWithoutQuestion = async session_id => {
    await shared.call('__dummy__', { make: true })
    await shared.call('__turn__', { session_id, text: 'delete the dummy' })
    return !(await shared.call('__dummy__')).there
  }
  try {
    await connect()
    const { id: one } = await shared.call('__chat__', { text: 'one' })
    const [named] = await hear()
    route = { ...legacy, targetProfile: named.payload.profile_name }

    // R2a: the same request as Desktop's own toggle, from the second client.
    assert.deepEqual([await click(one), await click(one)], ['on', 'off'], errors.join())
    assert.equal(await flag(one), '0', 'control: OFF was the truth')
    await hear()
    await shared.call('__other__', { method: 'config.set', params: { key: 'yolo', session_id: one, value: '1' } })
    assert.deepEqual((await hear()).filter(f => f.session_id === one), [], 'control: Hermes sends no event for it')
    await later(10_100, async () => {
      assert.equal(zap(one)['data-yolo'], 'unknown')
      assert.equal(await runsWithoutQuestion(one), true, 'control: the command runs')
    })

    // R2a, the other order: the other client was first, so the read says ON.
    const { id: raced } = await shared.call('__chat__', { text: 'raced' })
    assert.equal(await click(raced), 'on')
    const plain = request
    setRouteMockHandler(async (method, params) => {
      const answer = await plain(method, params)
      if (method === 'config.set') await shared.call('__other__', { method: 'session.resume', params: { session_id: raced } }).then(() => shared.call('__other__', { method: 'config.set', params: { key: 'yolo', session_id: raced, value: '1' } }))
      return answer
    })
    assert.equal(await click(raced), 'on')

    // R2b: on, a restart, and a harmless change in the chat.
    await connect()
    const { id: two } = await shared.call('__chat__', { text: 'two' })
    assert.equal(await click(two), 'on')
    await shared.call('__restart__')
    request = await desktopOn(shared)
    setRouteMockHandler(request)
    await request('session.resume', { session_id: two })
    await request('config.set', { key: 'reasoning', session_id: two, value: 'low' })
    const said = (await hear()).filter(f => f.session_id === two).map(f => f.payload.yolo)
    assert.ok(said.includes(false), `control: the event says yolo false (${JSON.stringify(said)})`)
    assert.notEqual(zap(two)['data-yolo'], 'off')
    assert.equal(await flag(two), '1', 'control: the stored flag is ON')
    assert.equal(await runsWithoutQuestion(two), true, 'control: the command runs')
  } finally {
    resetRouteMocks()
    await shared.stop()
  }
})
