// The Timeline reads `session.list`, and Hermes answers it on two wires. The
// standalone gateway takes {limit} and returns stored sessions. The canonical
// gateway (hosted and shared backends) returns only OPEN sessions unless asked for
// `scope: 'stored'`, refuses a limit above 200 and pages with a cursor. Asking the
// standalone gateway for `scope` is refused at admission, so the plugin must ask in
// a way each backend accepts and never show a list of open sessions as the history.
import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { resetSessionListWire, sessionListQuery } from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { OUT_OF_SYNC_TAIL, canonicalBackend, legacyBackend, permissiveLegacyBackend, storedRows } from './session-list-backends.mjs'

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }

function useBackend(backend) {
  resetRouteMocks()
  resetSessionListWire()
  setRouteMockHandler(backend.handler)
  return backend
}

const load = () => sessionListQuery(route).queryFn()
const ids = result => result.sessions.map(row => row.id)

test('canonical wire: the Timeline lists stored history, not only the open sessions', async () => {
  const backend = useBackend(canonicalBackend({ stored: 450, live: 2 }))
  const result = await load()
  assert.equal(result.sessions.length, 450)
  assert.deepEqual(ids(result).slice(0, 3), ['stored-0', 'stored-1', 'stored-2'])
  assert.equal(result.sessions.every(row => row.preview && row.cwd), true, 'rows carry the picker fields the rows show')
  assert.equal(backend.calls.every(call => call.scope === 'stored'), true)
})

test('canonical wire: pages of at most 200 follow the cursor and stop at the row limit', async () => {
  const backend = useBackend(canonicalBackend({ stored: 700 }))
  const result = await load()
  assert.equal(result.sessions.length, 500, 'the Timeline keeps its 500-row window')
  assert.equal(new Set(ids(result)).size, 500)
  assert.deepEqual(backend.calls.map(call => call.limit), [200, 200, 100])
  assert.equal(backend.calls[0].cursor, undefined)
  assert.ok(backend.calls[1].cursor && backend.calls[2].cursor && backend.calls[1].cursor !== backend.calls[2].cursor, 'each page continues from the last')
})

test('canonical wire: a short history needs one request, and the asked scope comes first', async () => {
  const backend = useBackend(canonicalBackend({ stored: 40 }))
  const result = await load()
  assert.equal(result.sessions.length, 40)
  assert.equal(backend.calls.length, 1)
  // A standalone gateway names the FIRST unknown key in its refusal, and the plugin keys on that name.
  assert.equal(Object.keys(backend.calls[0])[0], 'scope')
})

test('canonical wire: a conversation that appears on two pages is listed once', async () => {
  const rows = storedRows(300)
  const calls = []
  useBackend({
    calls,
    handler: (method, params) => {
      if (params.scope === 'live') return { sessions: [], scope: 'live' }
      calls.push(params)
      // Each page is built on its own, so a lineage can come back on the next page too.
      return params.cursor
        ? { sessions: rows.slice(150, 300), scope: 'stored', next_cursor: null }
        : { sessions: rows.slice(0, 200), scope: 'stored', next_cursor: 'page-2' }
    }
  })
  const result = await load()
  assert.equal(new Set(ids(result)).size, result.sessions.length, 'no id twice')
  assert.equal(result.sessions.length, 300)
  assert.deepEqual(ids(result).slice(148, 152), ['stored-148', 'stored-149', 'stored-150', 'stored-151'], 'order is kept')
})

test('canonical wire that predates `picker` is asked again without it', async () => {
  const backend = useBackend(canonicalBackend({ stored: 450, picker: false }))
  const result = await load()
  assert.equal(result.sessions.length, 450)
  assert.deepEqual(backend.calls[0], { scope: 'stored', picker: true, limit: 200 })
  assert.equal(backend.calls.slice(1).some(call => 'picker' in call), false)
  assert.equal(backend.calls.slice(1).every(call => call.scope === 'stored'), true)
  const calls = backend.calls.length
  await load()
  assert.equal(backend.calls.slice(calls).some(call => 'picker' in call), false, 'the next refresh starts without the refused field')
})

test('standalone gateway: refused once, then the plain request returns the stored sessions', async () => {
  const backend = useBackend(legacyBackend({ stored: 450 }))
  const result = await load()
  assert.equal(result.sessions.length, 450)
  assert.deepEqual(backend.calls, [{ scope: 'stored', picker: true, limit: 200 }, { limit: 500 }])
})

test('standalone gateway: later refreshes go straight to the plain request until the memo expires', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000 })
  try {
    const backend = useBackend(legacyBackend({ stored: 20 }))
    await load()
    assert.equal(backend.calls.length, 2)
    await load()
    await load()
    assert.deepEqual(backend.calls.slice(2), [{ limit: 500 }, { limit: 500 }], 'no refused request on a refresh')
    // Refreshes inside the window do not extend it: age counts from the first success.
    mock.timers.setTime(1_000 + 4 * 60 * 1000)
    await load()
    assert.deepEqual(backend.calls.slice(4), [{ limit: 500 }])
    mock.timers.setTime(1_000 + 6 * 60 * 1000)
    await load()
    assert.deepEqual(backend.calls.slice(5), [{ scope: 'stored', picker: true, limit: 200 }, { limit: 500 }], 'a later upgrade is noticed')
  } finally {
    mock.timers.reset()
  }
})

test('a remembered standalone gateway that becomes a canonical one is asked afresh at once', async () => {
  useBackend(legacyBackend({ stored: 30 }))
  await load()
  const canonical = canonicalBackend({ stored: 30 })
  setRouteMockHandler(canonical.handler)
  // The remembered plain request {limit: 500} is refused by the canonical wire: no failed refresh, the plugin asks again.
  const result = await load()
  assert.equal(result.sessions.length, 30)
  assert.deepEqual(canonical.calls.map(call => call.scope), [undefined, 'stored'])
  assert.deepEqual(canonical.calls[0], { limit: 500 })
  const before = canonical.calls.length
  await load()
  assert.equal(canonical.calls[before].scope, 'stored', 'and the next refresh starts canonical')
})

test('a backend from before request checking, which ignores scope, is read with the plain request', async () => {
  const backend = useBackend(permissiveLegacyBackend({ stored: 450 }))
  const result = await load()
  assert.equal(result.sessions.length, 450, 'the 500-row window, not the 200 rows of the ignored first request')
  assert.deepEqual(backend.calls, [{ scope: 'stored', picker: true, limit: 200 }, { limit: 500 }])
  await load()
  assert.deepEqual(backend.calls.slice(2), [{ limit: 500 }], 'and it is remembered')
})

test('each route remembers its own backend', async () => {
  const routeA = { connectionId: 'local', mode: 'local', profile: 'a', targetProfile: 'a' }
  const routeB = { connectionId: 'local', mode: 'local', profile: 'b', targetProfile: 'b' }
  const standalone = legacyBackend({ stored: 20 })
  const canonical = canonicalBackend({ stored: 20 })
  resetRouteMocks()
  resetSessionListWire()
  setRouteMockHandler((method, params, context) => (context.route.profile === 'a' ? standalone : canonical).handler(method, params))
  const loadRoute = target => sessionListQuery(target).queryFn()
  await loadRoute(routeA)
  assert.deepEqual(standalone.calls.at(-1), { limit: 500 }, 'route A settled on the plain request')
  const result = await loadRoute(routeB)
  assert.deepEqual(canonical.calls[0], { scope: 'stored', picker: true, limit: 200 }, 'route B is not asked the way route A was')
  assert.equal(result.sessions.length, 20)
})

test('a refusal on a later page is shown and does not make the next refresh drop picker', async () => {
  const backend = canonicalBackend({ stored: 450 })
  const original = backend.handler
  const seen = []
  useBackend({
    handler: (method, params) => {
      if (params.scope !== 'live') seen.push(params)
      if (params.cursor) throw new Error('invalid_params')
      return original(method, params)
    }
  })
  await assert.rejects(load(), /invalid_params/)
  assert.deepEqual(seen.map(params => Boolean(params.cursor)), [false, true], 'the history is not re-read from the start without picker')
  seen.length = 0
  setRouteMockHandler((method, params) => {
    seen.push(params)
    return original(method, params)
  })
  const result = await load()
  assert.equal(seen[0].picker, true)
  assert.equal(result.sessions.every(row => row.preview), true, 'rows still carry their previews')
})

test('a history of exactly full pages ends on the empty page the backend sends last', async () => {
  const backend = useBackend(canonicalBackend({ stored: 400, trailingEmptyPage: true }))
  const result = await load()
  assert.equal(result.sessions.length, 400)
  assert.deepEqual(backend.calls.map(call => call.limit), [200, 200, 100])
})

test('a plain list that is not an array is refused on the standalone path too', async () => {
  resetRouteMocks()
  resetSessionListWire()
  setRouteMockHandler((method, params) => {
    if ('scope' in params) throw new Error(`invalid params for session.list: scope: Extra inputs are not permitted${OUT_OF_SYNC_TAIL}`)
    return {}
  })
  await assert.rejects(load(), /session list/i)
})

test('other failures are shown, not retried', async () => {
  for (const message of ['database is locked', 'invalid params for session.list: limit: Input should be a valid integer']) {
    resetRouteMocks()
    resetSessionListWire()
    const calls = []
    setRouteMockHandler((method, params) => { calls.push(params); throw new Error(message) })
    await assert.rejects(load(), new RegExp(message.slice(0, 14)))
    assert.equal(calls.length, 1, message)
  }
})

test('a failure on a later page is shown instead of a half-loaded history', async () => {
  const backend = canonicalBackend({ stored: 450 })
  const original = backend.handler
  backend.handler = (method, params) => {
    if (params.cursor) throw new Error('connection dropped')
    return original(method, params)
  }
  useBackend(backend)
  await assert.rejects(load(), /connection dropped/)
})

test('a paged answer that is not the stored scope is refused', async () => {
  resetRouteMocks()
  resetSessionListWire()
  setRouteMockHandler(() => ({ sessions: [{ id: 'open-1', message_count: 1 }], scope: 'live', next_cursor: null }))
  await assert.rejects(load(), /stored/)
})

test('a cursor that never ends cannot loop forever', async () => {
  resetRouteMocks()
  resetSessionListWire()
  let calls = 0
  setRouteMockHandler((method, params) => {
    if (params.scope === 'live') return { sessions: [], scope: 'live' }
    calls += 1
    if (calls > 50) throw new Error('runaway cursor loop')
    return { sessions: [], scope: 'stored', next_cursor: 'again' }
  })
  const result = await load()
  assert.deepEqual(result.sessions, [])
  assert.ok(calls <= 10, `stopped after ${calls} requests`)
})

test('an answer without a session array is refused', async () => {
  resetRouteMocks()
  resetSessionListWire()
  setRouteMockHandler(() => ({ scope: 'stored' }))
  await assert.rejects(load(), /session list/i)
})
