// How a turn ends, against the REAL gateways: a standalone one and a shared (canonical) gateway process, in throwaway
// homes with dummy chats and a local stand-in model. Two clients are connected to each. Every frame that the client
// `desktop` gets goes through Desktop's OWN event bus to the listeners that register() installs, and the row reads the
// real session.active_list. Case ids are L3 and so on. Skips when no Hermes checkout is found.
import assert from 'node:assert/strict'
import test from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { find, legacy as route } from './action-fixtures.mjs'
import { desktopOn } from './live/desktop-client.mjs'
import { loadDesktopModule } from './live/desktop-module.mjs'
import { liveBackendAvailable, startCanonicalGateway, startGateway } from './live/gateway.mjs'

const bus = liveBackendAvailable() ? await loadDesktopModule('contrib/events.ts') : null
const skip = !liveBackendAvailable() ? 'no Hermes checkout with a working Python found' : bus ? false : 'no Hermes Desktop source checkout found, or this Node cannot load it'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(what, check, tries = 600) {
  for (let i = 0; i < tries; i += 1) {
    const found = await check()
    if (found) return found
    await pause(100)
  }
  assert.fail(`no ${what}`)
}

/** One gateway, with Navigator registered on Desktop's bus. */
async function wire(gw, request, openChat, submit) {
  const disposers = []
  plugin.register({ storage: { get: () => undefined, set: () => {}, remove: () => {} }, os: {}, register: () => {}, onEvent: (type, fn) => { const off = bus.onGatewayEvent(type, fn); disposers.push(off); return off } })
  nav.resetLastTurns()
  nav.resetCacheWarmth()
  setRouteMockHandler(request)
  const heard = []
  const pull = async () => {
    const frames = await gw.call('__frames__', {})
    // The profile is what Desktop adds to each frame (use-gateway-boot.ts); this gateway serves one agent.
    for (const frame of frames) { heard.push(frame); bus.emitGatewayEvent({ ...frame, profile: route.profile }) }
    return frames
  }
  const ends = id => heard.filter(f => f.session_id === id && f.type === 'message.complete')
  const listed = async () => (await request('session.active_list', {})).sessions
  const w = {
    gw, heard, pull, ends, openChat,
    call: (method, params) => gw.call(method, params),
    submit,
    /** The frame that ends the turn of this chat. */
    async ended(id) {
      const real = () => ends(id).filter(f => f.payload?.status)
      const before = real().length
      await until(`end of the turn of ${id}`, async () => { await pull(); return real().length > before })
      await until('idle chat', async () => (await listed()).find(r => r.id === id)?.status === 'idle')
      await pull()
      return real().at(-1)
    },
    started: id => until(`running turn of ${id}`, async () => { await pull(); return (await listed()).find(r => r.id === id)?.status === 'working' && heard.filter(f => f.session_id === id).at(-1)?.type === 'message.start' }),
    /** What the row of this chat shows. */
    async sprite(id) {
      const row = (await listed()).find(r => r.id === id)
      const liveStatus = nav.liveStatusForRow(await nav.fetchLiveActivity(route), route, row?.session_key || id)
      const tree = nav.SessionRow({ session: { id: row?.session_key || id, title: 'x', message_count: 2 }, focused: false, allProjects: [], route, liveStatus })
      return find(tree, n => n.type === nav.StateSprite)[0]?.props.state ?? null
    },
    // The stand-in model has no prompt cache, so the test sends the one frame that says "warm for an hour".
    warm: id => bus.emitGatewayEvent({ type: 'session.usage', session_id: id, payload: { usage: { cache_warm_until: Date.now() / 1000 + 3600 } } }),
    async stop() { disposers.forEach(off => off()); resetRouteMocks(); nav.resetLastTurns(); nav.resetCacheWarmth(); await gw.stop() }
  }
  return w
}

async function standalone() {
  const gw = await startGateway({ script: 'turns_bridge.py', callMs: 90000 })
  return wire(gw, (method, params) => gw.call(method, params),
    async () => (await gw.call('session.create', { cols: 80 })).session_id,
    (session_id, text) => gw.call('prompt.submit', { session_id, text }))
}

async function shared() {
  const gw = await startCanonicalGateway({ serverHalf: false })
  return wire(gw, await desktopOn(gw),
    async () => (await gw.call('session.create', { request_id: `r-${Math.random()}`, source: 'gui' })).session_id,
    (session_id, text) => gw.call('__start__', { session_id, text }))
}

const generation = (w, id) => w.heard.filter(f => f.session_id === id && f.type === 'message.start').at(-1).execution_generation
const stopTurn = (w, id, extra = {}) => { const fence = generation(w, id); return w.call('session.interrupt', { session_id: id, ...(fence === undefined ? {} : { execution_generation: fence }), ...extra }) }

/** The rules that hold on both gateways. */
async function sameOnBoth(w) {
  const [one, two] = [await w.openChat(), await w.openChat()]

  // L3, L6: done, but only with a tall flame.
  await w.submit(one, 'hello')
  assert.equal((await w.ended(one)).payload.status, 'complete')
  assert.equal(await w.sprite(one), null, 'complete, and no known cache')
  w.warm(one)
  assert.equal(await w.sprite(one), 'done')
  assert.equal(await w.sprite(two), null, 'nothing was heard of the other chat')

  // L4, L6: a stop by the user, in a chat that is not the last one opened or used.
  await w.submit(one, 'take your time')
  await w.started(one)
  assert.equal(await w.sprite(one), 'working')
  await stopTurn(w, one)
  const stopped = await w.ended(one)
  assert.deepEqual([stopped.payload.status, stopped.payload.paused, stopped.payload.warning], ['interrupted', undefined, undefined])
  assert.equal(await w.sprite(one), 'stopped')

  // L5: an error in the other chat. Both chats are heard at the same time.
  await w.submit(two, 'fail now')
  assert.equal((await w.ended(two)).payload.status, 'error')
  assert.deepEqual([await w.sprite(one), await w.sprite(two)], ['stopped', 'failed'])

  // L11: a correction in a running turn is no stop. The mark of the old turn goes when the new one starts.
  await w.submit(one, 'take your time')
  await w.started(one)
  const fence = generation(w, one)
  const answer = await until('accepted correction', async () => {
    const said = await w.call('session.redirect', { session_id: one, text: 'be quick', ...(fence === undefined ? {} : { execution_generation: fence }) })
    return ['redirected', 'queued'].includes(said.status) && said
  })
  const corrected = await w.ended(one)
  assert.equal(corrected.payload.status, 'complete', `after ${answer.status}`)
  assert.equal(await w.sprite(one), 'done', 'the flame of this chat is still tall')

  // L14: a chat that only another client opened. This Desktop gets no frame, so the row has no mark.
  await w.pull()
  const before = w.heard.length
  const theirs = await w.theirs()
  await w.pull()
  assert.deepEqual(w.heard.slice(before).map(f => f.session_id), [], 'no frame of a chat that this client did not open')
  assert.equal(await w.sprite(theirs), null)
  return { one, two }
}

test('L3 to L6, L11, L14 a standalone gateway: real turns that end well, are stopped, fail and are corrected', { skip }, async () => {
  const w = await standalone()
  try {
    w.theirs = async () => {
      const ask = (method, params) => w.gw.call('__other__', { method, params })
      const { session_id } = await ask('session.create', { cols: 80 })
      await ask('prompt.submit', { session_id, text: 'fail now' })
      await until('end for the other client', async () => (await w.gw.call('__frames__', { client: 'other' })).some(f => f.payload?.status === 'error'))
      return session_id
    }
    const { one } = await sameOnBoth(w)

    // L8: a program pauses the turn, to continue it itself.
    await w.submit(one, 'take your time')
    await w.started(one)
    await stopTurn(w, one, { resume: true })
    const paused = await w.ended(one)
    assert.deepEqual([paused.payload.status, paused.payload.paused], ['interrupted', true])
    assert.equal(await w.sprite(one), null)

    // L11: a new message while the turn runs (the default way of Hermes: it corrects the turn).
    await w.submit(one, 'take your time')
    await w.started(one)
    const said = await until('accepted message', async () => w.submit(one, 'be quick'))
    const last = await w.ended(one)
    console.log(`standalone, a new message in a running turn: ${said.status}, then ${last.payload.status}`)
    await until('a chat with no stop mark', async () => { await w.pull(); return await w.sprite(one) !== 'stopped' }, 100)
  } finally {
    await w.stop()
  }
})

test('L3 to L6, L9, L11, L12, L14 a shared gateway process: the same, a withdrawn message, and a shutdown', { skip }, async () => {
  const w = await shared()
  try {
    w.theirs = async () => {
      const ask = (method, params) => w.gw.call('__other__', { method, params })
      const { session_id } = await ask('session.create', { request_id: 'theirs', source: 'gui' })
      await ask('prompt.submit', { session_id, submission_id: 'theirs-1', text: 'fail now' })
      await until('end for the other client', async () => (await w.gw.call('__frames__', { client: 'other' })).some(f => f.payload?.status === 'error'))
      return session_id
    }
    const { one, two } = await sameOnBoth(w)

    // L12: a second message waits, and the user takes it back. Its completion has no status and ends no turn.
    await w.submit(two, 'take your time')
    await w.started(two)
    const { admission_id } = await w.submit(two, 'never mind')
    await w.call('prompt.cancel', { session_id: two, admission_id })
    const withdrawn = await until('frame of the withdrawn message', async () => { await w.pull(); return w.ends(two).find(f => f.payload.admission_id === admission_id) })
    assert.deepEqual([withdrawn.payload.status, withdrawn.payload.outcome], [undefined, 'cancelled'])
    assert.equal(await w.sprite(two), 'working', 'the turn before it still runs')
    await stopTurn(w, two)
    await w.ended(two)
    assert.equal(await w.sprite(two), 'stopped')

    // L9: the gateway stops in the middle of a turn.
    await w.submit(one, 'take your time')
    await w.started(one)
    const rows = (await w.call('session.active_list', {})).sessions.map(r => ({ ...r, status: 'idle' }))
    await w.call('__shutdown__', {})
    await w.pull()
    const cut = w.ends(one).at(-1)
    console.log(`shared, a shutdown in a running turn: ${JSON.stringify({ status: cut.payload.status, warning: cut.payload.warning })}`)
    assert.equal(cut.payload.status, 'interrupted')
    assert.match(cut.payload.warning, /shutting down/)
    // A shared gateway keeps the id of a chat over a restart, so the row can come back: with no stop mark.
    setRouteMockHandler(async method => ({ sessions: method === 'session.active_list' ? rows : [] }))
    const mark = async id => nav.chatState(nav.liveStatusForRow(await nav.fetchLiveActivity(route), route, id))?.state ?? null
    assert.deepEqual([await mark(one), await mark(two)], [null, 'stopped'], 'and the stop by the user stays (control)')
  } finally {
    await w.stop()
  }
})
