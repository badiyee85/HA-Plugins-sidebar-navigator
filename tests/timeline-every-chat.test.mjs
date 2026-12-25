// The Timeline shows every chat: the open ones, and the old ones that empty automatic runs push out
// of the gateway's 500-row window. On a shared gateway `session.list {scope: 'stored'}` leaves each
// open chat out by design, so the Timeline reads the open chats too, and it adds the chats that
// "All agents" reads for the same profile. One chat can have another id in each answer.
//
// These tests run the Timeline's own query and render SessionBrowser. The same cases against a REAL
// shared gateway: tests/live-backend.test.mjs.
import assert from 'node:assert/strict'
import test, { afterEach, mock } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { canonicalBackend, legacyBackend } from './session-list-backends.mjs'

const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const work = { ...local, profile: 'work', targetProfile: 'work' }
const far = { connectionId: 'far', mode: 'remote', profile: 'default', targetProfile: 'default' }

const NOW = 2_000_000
// A row as Desktop's read of state.db gives it (`/api/profiles/sessions`), `ago` seconds old.
const saved = (id, ago, extra = {}) => ({
  id, title: `Title ${id}`, source: 'desktop', profile: 'default', message_count: 2, started_at: NOW - ago, last_active: NOW - ago,
  archived: false, pinned: false, preview: `Preview of ${id}`, cwd: '/projects/example', chat_id: null, ...extra
})
// The same chat as the gateway's own list gives it.
const listed = (id, ago, extra = {}) => ({ id, title: `Title ${id}`, source: 'gui', message_count: 2, started_at: NOW - ago, last_active_at: NOW - ago, ...extra })
const emptyRuns = (count, make = listed) => Array.from({ length: count }, (_, i) => make(`run-${i}`, 100 + i, { source: 'cron', message_count: 0 }))

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}

/**
 * One profile. `backend`: the gateway. `desktop(profile, route)`: the answer of Desktop's read of state.db (a full
 * page has 500 rows), null for a Desktop without that read. `half(profile)`: the answer of Navigator's server half,
 * null when it is not there.
 */
function world({ backend, desktop = null, half = null }) {
  resetRouteMocks()
  nav.resetSessionListWire()
  const reads = { desktop: [], half: [] }
  setRouteMockHandler((method, params, context) => (typeof backend === 'function' ? backend(context.route) : backend).handler(method, params))
  delete host.listPersistedSessions
  if (desktop) {
    host.listPersistedSessions = async (route, options) => {
      reads.desktop.push({ route, ...options })
      const sessions = await desktop(options.profile, route)
      return { sessions, total: sessions.length }
    }
  }
  nav.setPluginContext({
    rest: async path => {
      const url = new URL(path, 'http://x')
      if (url.pathname !== '/sessions/recent') throw new Error('404')
      reads.half.push(path)
      const answer = half && await half(url.searchParams.get('profile') || 'default')
      if (!answer) throw new Error('404')
      return { sessions: answer.sessions ?? answer, total: answer.total ?? (answer.sessions ?? answer).length, errors: [] }
    }
  })
  return reads
}
afterEach(() => {
  delete host.listPersistedSessions
  nav.setPluginContext({})
  nav.resetSessionListWire()
  resetRouteMocks()
  setQueryMock(null)
  mock.timers.reset()
})

/** What the user sees: the rows that the Timeline renders, in order, and the cap note. */
function rendered(data, route = local) {
  setQueryMock(options => ({ status: 'success', data: options.queryKey.includes('sessions') ? data : { projects: [] } }))
  try {
    const tree = walk(nav.SessionBrowser({ route }))
    const more = tree.find(n => n.type === nav.ShowMoreButton)
    return {
      ids: tree.filter(n => n.type === nav.SessionRow).map(n => n.props.session.id),
      total: more.props.total,
      note: tree.find(n => n.props?.['data-cap-note'])?.props.children ?? null
    }
  } finally {
    setQueryMock(null)
  }
}
const read = (route = local) => nav.sessionListQuery(route).queryFn()
const timeline = async (route = local) => rendered(await read(route), route)

test('an open chat shows in the Timeline of a shared gateway, newest first', async () => {
  const backend = canonicalBackend({ live: 0, rows: [listed('closed', 500)], open: [listed('open-old', 900), listed('open-new', 5)] })
  world({ backend })
  assert.deepEqual((await timeline()).ids, ['open-new', 'closed', 'open-old'])
  assert.deepEqual(backend.liveCalls, [{ scope: 'live', picker: true, limit: 200 }], 'one more request, with the fields that a row shows')
  assert.equal((await read()).sessions.find(row => row.id === 'open-new').preview, 'Preview of open-new')
})

test('empty automatic runs do not push old chats out: the server half fills the Timeline', async () => {
  const old = ['old-1', 'old-2', 'old-3']
  const backend = canonicalBackend({ live: 0, rows: [listed('recent', 1), ...emptyRuns(700), ...old.map((id, i) => listed(id, 5000 + i))] })
  const reads = world({
    backend,
    desktop: () => emptyRuns(500, saved),
    half: () => [saved('recent', 1), ...old.map((id, i) => saved(id, 5000 + i))]
  })
  const shown = await timeline()
  assert.deepEqual(shown.ids, ['recent', ...old])
  assert.equal(shown.note, null, 'every chat of the profile is in the list, so nothing is said to be missing')
  assert.deepEqual([backend.calls.length, backend.liveCalls.length, reads.desktop.length, reads.half.length], [3, 1, 1, 1])
})

test('without the server half the Timeline reads further pages, 10 at most', async () => {
  const rows = [listed('recent', 1), ...emptyRuns(1200), listed('old', 5000), ...emptyRuns(1500), listed('too-old', 9000)]
  rows.forEach((row, i) => { if (row.source === 'cron') row.id = `run-${i}` })
  const backend = canonicalBackend({ live: 0, rows })
  world({ backend, desktop: () => emptyRuns(500, saved) })
  const shown = await timeline()
  assert.deepEqual(shown.ids, ['recent', 'old'])
  assert.equal(backend.calls.length, 10, 'never more than 10 pages')
  assert.match(shown.note, /empty/i, 'and it says why a chat can be missing')
  assert.doesNotMatch(shown.note, /500 most recent chats/, 'it did not read 500 chats')
})

test('without the server half no further page is read when the history ends, and then no note shows', async () => {
  const backend = canonicalBackend({ live: 0, rows: [...emptyRuns(560), listed('old', 5000)] })
  world({ backend })
  const shown = await timeline()
  assert.deepEqual(shown.ids, ['old'])
  assert.equal(shown.note, null)
  assert.deepEqual(backend.calls.map(call => call.limit), [200, 200, 100, 200])
})

test('one chat with other ids in each answer shows once, with the id that the gateway knows', async () => {
  const lineage = (first, tip, ago, extra) => saved(tip, ago, { chat_id: first, _lineage_ids: [first, tip], ...extra })
  const backend = canonicalBackend({
    live: 0,
    rows: [listed('closed-first', 30), { ...listed('adopted', 40), resolved_id: 'adopted-tip' }],
    open: [listed('open-first', 10), listed('reset-first', 20)]
  })
  world({
    backend,
    desktop: () => [
      lineage('open-first', 'open-tip', 10, { _lineage_root_id: 'open-first' }),
      lineage('reset-first', 'reset-tip', 20, { message_count: 0 }),
      lineage('closed-first', 'closed-tip', 30, { _lineage_root_id: 'closed-first' }),
      saved('adopted-tip', 40),
      // Only in this answer: the gateway knows a compacted chat by its first id. The `chat_id` of a
      // messaging chat is the platform's own id, and no chat of Hermes has that id.
      lineage('far-first', 'far-tip', 50, { _lineage_root_id: 'far-first' }),
      saved('telegram-1', 60, { source: 'telegram', chat_id: '123456' }),
      saved('api-1', 70, { source: 'api_server' })
    ]
  })
  assert.deepEqual((await timeline()).ids, ['open-first', 'reset-first', 'closed-first', 'adopted', 'far-first', 'telegram-1', 'api-1'])
})

test('nothing that the gateway lists goes away, and an automatic run is not added', async () => {
  const backend = canonicalBackend({ live: 0, rows: [listed('chat', 10), listed('cron-with-text', 20, { source: 'cron' }), listed('empty', 30, { message_count: 0 })] })
  world({
    backend,
    desktop: () => [saved('chat', 10), ...['cron', 'kanban', 'tool', 'oneshot'].map((source, i) => saved(`extra-${source}`, 40 + i, { source })),
      saved('archived-pin', 50, { archived: true, pinned: true }), saved('no-text', 60, { message_count: 0 })]
  })
  assert.deepEqual((await timeline()).ids, ['chat', 'cron-with-text'])
})

test('a gateway row that counts no message shows when state.db holds messages of that chat', async () => {
  world({ backend: canonicalBackend({ live: 0, rows: [], open: [listed('first', 10, { message_count: 0 })] }), desktop: () => [saved('tip', 10, { chat_id: 'first', _lineage_ids: ['first', 'tip'] })] })
  assert.deepEqual((await timeline()).ids, ['first'])
})

test('standalone gateway: old chats behind empty runs show, and its order without times stays', async () => {
  // Newest activity first, with no time: `resumed` started long ago and was used a moment ago.
  const rows = [listed('resumed', 90_000), listed('today', 50), ...emptyRuns(600)].map(({ last_active_at: _none, ...row }) => row)
  const calls = []
  const backend = {
    handler: (method, params) => {
      calls.push(params)
      if ('scope' in params) return legacyBackend().handler(method, params)
      return { sessions: rows.slice(0, params.limit) }
    }
  }
  // Desktop's page is full of newer rows, so it holds neither `resumed` nor the answer for all.
  const page = [saved('today', 50), saved('older', 400_000), ...emptyRuns(498, saved)]
  world({ backend, desktop: () => page })
  const shown = await timeline()
  assert.deepEqual(shown.ids, ['resumed', 'today', 'older'], 'a chat resumed today is not buried under its start time')
  assert.match(shown.note, /empty/i)
  assert.deepEqual(calls.map(params => Object.keys(params)), [['scope', 'picker', 'limit'], ['limit']], 'no request that the standalone gateway refuses is added')
})

test('a Desktop without the read of state.db, and no server half: the open chats show, the rest is as before', async () => {
  const backend = canonicalBackend({ live: 0, rows: [listed('closed', 50)], open: [listed('open', 5)] })
  world({ backend })
  const shown = await timeline()
  assert.deepEqual([shown.ids, shown.note], [['open', 'closed'], null])

  // With the server half, that Desktop gets every chat too.
  world({ backend, half: () => [saved('closed', 50), saved('telegram', 60, { source: 'telegram' })] })
  assert.deepEqual((await timeline()).ids, ['open', 'closed', 'telegram'])
})

test('a backend that knows no `picker`: the open chats are read without it, in order of activity', async () => {
  const backend = canonicalBackend({ live: 0, picker: false, rows: [listed('closed', 50)], open: [listed('open', 90)] })
  world({ backend, desktop: () => [saved('open', 90, { last_active: NOW - 3 }), saved('closed', 50)] })
  assert.deepEqual((await timeline()).ids, ['open', 'closed'])
  assert.deepEqual(backend.liveCalls, [{ scope: 'live', limit: 200 }])
})

test('a failed read of the open chats is shown, not hidden, and does not change the wire', async () => {
  const backend = canonicalBackend({ live: 0, rows: [listed('closed', 50)] })
  const answer = backend.handler
  backend.handler = (method, params) => { if (params.scope === 'live') throw new Error('invalid_params'); return answer(method, params) }
  world({ backend })
  await assert.rejects(read(), /invalid_params/)
  assert.equal(backend.calls.length, 1, 'the history is not asked again in another way')
  backend.handler = () => ({ sessions: [], scope: 'stored', next_cursor: null })
  await assert.rejects(read(), /open chats/i, 'an answer of another scope is never taken for the open chats')
})

test('the second read fails or hangs: the gateway rows show, and a late answer shows with the next read', async () => {
  const rows = [listed('chat', 50)]
  world({ backend: canonicalBackend({ live: 0, rows }), desktop: () => { throw new Error('offline') } })
  assert.deepEqual((await timeline()).ids, ['chat'])

  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  let answerLate
  const reads = world({ backend: canonicalBackend({ live: 0, rows }), desktop: () => new Promise(resolve => { answerLate = resolve }) })
  const first = read()
  for (let i = 0; i < 50; i += 1) await Promise.resolve()
  mock.timers.tick(5_000)
  assert.deepEqual(rendered(await first).ids, ['chat'], 'after 5 seconds the list does not wait longer')
  answerLate([saved('chat', 50), saved('telegram', 60, { source: 'telegram' })])
  mock.timers.tick(10_000)
  assert.deepEqual((await timeline()).ids, ['chat', 'telegram'])
  assert.equal(reads.desktop.length, 1, 'the late answer is used, not asked again')

  // A minute later the read is due again and hangs: the chats of the last answer stay.
  mock.timers.tick(60_000)
  const due = read()
  for (let i = 0; i < 50; i += 1) await Promise.resolve()
  mock.timers.tick(5_000)
  assert.deepEqual(rendered(await due).ids, ['chat', 'telegram'])
  assert.equal(reads.desktop.length, 2)
})

test('a chat that closes between the two gateway reads shows once', async () => {
  world({ backend: canonicalBackend({ live: 1, rows: [listed('closing', 5), listed('closed', 50)] }) })
  assert.deepEqual((await timeline()).ids, ['closing', 'closed'])
})

test('the cost: one read of the open chats each time, the read of state.db once a minute', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  const backend = canonicalBackend({ live: 0, rows: [listed('a', 5), ...emptyRuns(900), listed('old', 5000)], open: [listed('open', 1)] })
  const reads = world({ backend, desktop: () => emptyRuns(500, saved), half: () => [saved('open', 1), saved('a', 5), saved('old', 5000)] })
  const other = []
  const handler = backend.handler
  // At each refresh a new empty run moves the window; that is no chat that left.
  let refresh = 0
  backend.handler = (method, params) => {
    if (method !== 'session.list') other.push(method)
    const answer = handler(method, params)
    for (const row of answer.sessions) if (row.message_count === 0) row.id = `${row.id}/${refresh}`
    return answer
  }
  for (let i = 0; i < 4; i += 1) {
    refresh = i
    assert.deepEqual((await timeline()).ids, ['open', 'a', 'old'])
    mock.timers.tick(15_000)
  }
  assert.deepEqual([backend.calls.length, backend.liveCalls.length, reads.desktop.length, reads.half.length, other], [12, 4, 1, 1, []])
  await read()
  assert.deepEqual([reads.desktop.length, reads.half.length], [2, 2], 'after a minute it is read again')
})

test('the further pages of a backend without the server half are read once a minute, not at each refresh', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  const backend = canonicalBackend({ live: 0, rows: [...emptyRuns(900), listed('old', 5000)] })
  world({ backend })
  for (let i = 0; i < 4; i += 1) {
    assert.deepEqual((await timeline()).ids, ['old'])
    mock.timers.tick(15_000)
  }
  assert.equal(backend.calls.length, 4 * 3 + 3)
})

test('a chat that is archived or deleted elsewhere leaves with the next read', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  let rows = [listed('gone', 5), listed('kept', 50)]
  const backend = { handler: (method, params) => canonicalBackend({ live: 0, rows }).handler(method, params) }
  const reads = world({ backend, desktop: () => rows.map(row => saved(row.id, NOW - row.started_at)) })
  assert.deepEqual((await timeline()).ids, ['gone', 'kept'])
  mock.timers.tick(15_000)
  rows = [listed('kept', 50)]
  assert.deepEqual((await timeline()).ids, ['kept'], 'the kept answer of state.db does not bring it back')
  mock.timers.tick(15_000)
  assert.deepEqual((await timeline()).ids, ['kept'])
  assert.equal(reads.desktop.length, 2, 'read again once, when the chat left')
})

test('a change in this window reads state.db again, and a chat deleted here does not come back under its other id', async () => {
  let rows = [saved('chat', 5), saved('tip', 9, { chat_id: 'first', _lineage_ids: ['first', 'tip'] })]
  const backend = canonicalBackend({ live: 0, rows: [], open: [] })
  const handler = backend.handler
  backend.handler = (method, params) => (method === 'session.active_list' ? { sessions: [] } : handler(method, params))
  world({ backend, desktop: () => rows })
  assert.deepEqual((await timeline()).ids, ['chat', 'first'])
  const kept = rows
  rows = [saved('first-only', 1), ...kept]
  assert.deepEqual((await timeline()).ids, ['chat', 'first'], 'control: the answer is kept for a minute')
  // Desktop shares equal reads in flight, so the read after the Delete can still hold the chat.
  await nav.bulkMutate('delete', ['first'], local)
  assert.deepEqual((await timeline()).ids, ['first-only', 'chat'])
})

test('a chat archived here does not come back from a read of state.db that started before', async () => {
  const backend = canonicalBackend({ live: 0, rows: [] })
  const handler = backend.handler
  backend.handler = (method, params) => (method === 'session.active_list' ? { sessions: [] } : handler(method, params))
  // Desktop shares equal reads in flight: the read after the Archive can still hold the chat.
  world({ backend, desktop: () => [saved('stays', 5), saved('newest-segment', 9, { chat_id: 'arch-first', _lineage_ids: ['arch-first', 'newest-segment'] })] })
  assert.deepEqual((await timeline()).ids, ['stays', 'arch-first'])
  await nav.archiveStoredSession('arch-first', local)
  assert.deepEqual((await timeline()).ids, ['stays'])
})

for (const after of ['the history ends', 'the further pages fail']) {
  test(`without the server half, an old chat archived elsewhere leaves when ${after}`, async () => {
    mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
    let rows = [...emptyRuns(500), listed('old', 5000)]
    let fail = false
    const backend = {
      handler: (method, params) => {
        const page = canonicalBackend({ live: 0, rows }).handler(method, params)
        if (fail && page.sessions.some(row => row.id === 'other')) throw new Error('further page failed')
        return page
      }
    }
    world({ backend })
    assert.deepEqual((await timeline()).ids, ['old'], 'control: the old chat shows first')
    mock.timers.tick(61_000)
    fail = after === 'the further pages fail'
    rows = fail ? [...emptyRuns(500), listed('other', 6000)] : emptyRuns(500)
    const view = await timeline()
    assert.equal(view.ids.includes('old'), false)
    if (fail) assert.ok(view.note, 'the view says that a chat can be missing')
  })
}

test('a pin set here shows on a chat that only state.db gives: that answer is not kept past the pin', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  let pinned = false
  world({ backend: canonicalBackend({ live: 0, rows: [] }), desktop: () => [saved('telegram', 60, { source: 'telegram', pinned })] })
  host.sessions = { pin: (_id, value) => { pinned = value } }
  try {
    const isPinned = async () => nav.isSessionPinned('telegram', (await read()).sessions[0], local)
    assert.equal(await isPinned(), false)
    await nav.toggleSessionPin('telegram', false, local)
    mock.timers.tick(45_000) // the window's own mark counts for 30 seconds
    assert.equal(await isPinned(), true)
  } finally {
    delete host.sessions
    nav.clearPendingPins()
  }
})

test('each profile and each machine shows its own chats only', async () => {
  const name = route => `${route.connectionId}/${route.profile}`
  const reads = world({
    backend: route => canonicalBackend({ live: 0, rows: [], open: [listed(`open ${name(route)}`, 5)] }),
    desktop: (profile, route) => [
      saved(`old ${name({ ...route, profile })}`, 50, { profile }),
      saved('foreign', 60, { profile, connection_id: 'another-machine' })
    ]
  })
  for (const route of [local, work, far]) {
    assert.deepEqual((await timeline(route)).ids, [`open ${name(route)}`, `old ${name(route)}`], name(route))
  }
  assert.deepEqual(reads.desktop.map(call => [call.route.connectionId, call.profile, call.limit]), [['local', 'default', 500], ['local', 'work', 500], ['far', 'default', 500]])
})

test('the note: 500 chats read is said as before; a complete list says nothing', async () => {
  const many = make => Array.from({ length: 520 }, (_, i) => make(`c${i}`, i))
  world({ backend: canonicalBackend({ live: 0, rows: many(listed) }), desktop: () => many(saved).slice(0, 500), half: () => ({ sessions: many(saved).slice(0, 500), total: 520 }) })
  assert.match((await timeline()).note, /500 most recent chats of this profile; older chats are not listed here/)

  world({ backend: canonicalBackend({ live: 0, rows: many(listed) }), desktop: () => many(saved).slice(0, 500) })
  assert.match((await timeline()).note, /500 most recent chats of this profile; older chats are not listed here/, 'also without the server half')

  world({ backend: canonicalBackend({ live: 0, rows: many(listed) }), desktop: () => many(saved).slice(0, 500), half: () => many(saved) })
  const whole = await timeline()
  assert.deepEqual([whole.total, whole.note], [520, null])

  const open = Array.from({ length: 230 }, (_, i) => listed(`o${i}`, i))
  world({ backend: canonicalBackend({ live: 0, rows: [], open }) })
  const cut = await timeline()
  assert.equal(cut.total, 200)
  assert.ok(cut.note, 'the gateway gives 200 open chats and no further page: a chat can be missing')
})
