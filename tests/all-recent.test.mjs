// Recency order (Timeline) and the "All agents, recent" list.
//
// Contract: "recent" means last activity. The all-agents list costs ONE read per
// machine through host.listPersistedSessions and never dials an agent's gateway.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALL_RECENT_LIMIT,
  AllRecentBrowser,
  SessionBrowser,
  activityOf,
  fetchAllRecent,
  orderByRecency,
  recentSources,
  sessionRecency
} from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock } from './sdk-stub.mjs'

const legacy = profile => ({ connectionId: '__legacy_active__', mode: 'legacy', profile, targetProfile: profile })
const remote = profile => ({ connectionId: 'server', mode: 'remote', profile, targetProfile: profile })
const ids = rows => rows.map(row => row.id)

function walk(node, visit) {
  if (!node || typeof node !== 'object') return
  visit(node)
  const kids = node.props?.children
  for (const kid of Array.isArray(kids) ? kids : [kids]) walk(kid, visit)
}
const sessionRowsOf = tree => {
  const hits = []
  walk(tree, node => node.props?.session && hits.push(node.props))
  return hits
}

test('rows without an activity time keep the order the gateway gave', () => {
  // The standalone gateway answers newest activity first but sends only started_at.
  const rows = [
    { id: 'resumed-today', started_at: 100 },
    { id: 'new-but-quiet', started_at: 900 },
    { id: 'older', started_at: 50 }
  ]
  assert.deepEqual(ids(orderByRecency(rows)), ['resumed-today', 'new-but-quiet', 'older'])
})

test('rows with an activity time sort by it, newest first, ties keep their order', () => {
  const rows = [
    { id: 'a', started_at: 900, last_active: 1000 },
    { id: 'b', started_at: 100, last_active: 5000 },
    { id: 'c', started_at: 200, last_active_at: 1000 },
    { id: 'd', started_at: 50 }
  ]
  assert.deepEqual(ids(orderByRecency(rows)), ['b', 'a', 'c', 'd'])
  assert.equal(activityOf({ last_active_at: 7, last_active: 9 }), 7)
  assert.equal(sessionRecency({ started_at: 12 }), 12)
  assert.equal(sessionRecency(null), 0)
})

test('Timeline: a chat resumed today stays above a newer, quieter chat', () => {
  resetRouteMocks()
  const route = legacy('default')
  setQueryMock(() => ({
    status: 'success',
    data: {
      sessions: [
        { id: 'resumed-today', title: 'old chat, active now', started_at: 100, message_count: 9 },
        { id: 'new-but-quiet', title: 'new chat', started_at: 900, message_count: 3 }
      ]
    }
  }))
  try {
    const rows = sessionRowsOf(SessionBrowser({ route }))
    assert.deepEqual(rows.map(row => row.session.id), ['resumed-today', 'new-but-quiet'])
  } finally {
    setQueryMock(null)
  }
})

// A host whose only session read is listPersistedSessions: any other call is a failure.
function persistedHost(answers) {
  const calls = []
  return {
    calls,
    listPersistedSessions: async (route, options) => {
      calls.push({ route, options })
      const answer = answers[route?.connectionId ?? '__legacy_active__']
      if (answer instanceof Error) throw answer
      return answer
    },
    request: async () => { throw new Error('an agent gateway must not be dialled') },
    requestProfile: async () => { throw new Error('an agent gateway must not be dialled') }
  }
}

const row = (id, profile, last_active, extra = {}) => ({
  id, profile, title: id, started_at: last_active - 10, last_active, message_count: 4, source: 'desktop', ...extra
})

test('All agents: one read per machine, merged newest first, no gateway dialled', async () => {
  const routes = [legacy('default'), legacy('writer'), remote('default'), remote('editor')]
  const h = persistedHost({
    __legacy_active__: { sessions: [row('l1', 'default', 300), row('l2', 'writer', 100)] },
    server: { sessions: [row('b1', 'editor', 400), row('b2', 'default', 200)] }
  })
  const result = await fetchAllRecent(routes, h)
  assert.deepEqual(result.rows.map(r => r.session.id), ['b1', 'l1', 'b2', 'l2'])
  assert.equal(h.calls.length, 2, 'two machines, two reads, however many profiles')
  assert.deepEqual(h.calls.map(c => c.options), [
    { profile: 'all', limit: ALL_RECENT_LIMIT },
    { profile: 'all', limit: ALL_RECENT_LIMIT }
  ])
  assert.equal(h.calls[0].route, null, 'the legacy active route is read with null')
  assert.equal(h.calls[1].route.connectionId, 'server')
  const editor = result.rows.find(r => r.session.id === 'b1')
  assert.deepEqual([editor.route.connectionId, editor.route.profile], ['server', 'editor'], 'each row carries its own agent route')
})

test('All agents: archived, empty, worker and cron chats stay out; duplicates collapse', async () => {
  const routes = [legacy('default')]
  const h = persistedHost({
    __legacy_active__: {
      sessions: [
        row('keep', 'default', 500),
        row('keep', 'default', 500),
        row('archived', 'default', 490, { archived: true }),
        row('empty', 'default', 480, { message_count: 0 }),
        row('worker', 'default', 470, { source: 'kanban' }),
        row('cron', 'default', 460, { source: 'cron' }),
        row('tool', 'default', 450, { source: 'tool' })
      ]
    }
  })
  const result = await fetchAllRecent(routes, h)
  assert.deepEqual(result.rows.map(r => r.session.id), ['keep'])
})

test('All agents: a chat from an agent outside the catalogue is counted, not shown', async () => {
  const h = persistedHost({ __legacy_active__: { sessions: [row('a', 'default', 9), row('ghost', 'retired', 8)] } })
  const result = await fetchAllRecent([legacy('default')], h)
  assert.deepEqual(result.rows.map(r => r.session.id), ['a'])
  assert.equal(result.unroutable, 1)
})

test('All agents: one machine failing does not hide the others, and says which failed', async () => {
  const routes = [legacy('default'), remote('default')]
  const h = persistedHost({ __legacy_active__: { sessions: [row('l1', 'default', 5)] }, server: new Error('offline') })
  const result = await fetchAllRecent(routes, h)
  assert.deepEqual(result.rows.map(r => r.session.id), ['l1'])
  assert.deepEqual(result.errors, [{ connectionId: 'server', message: 'offline' }])
})

test('All agents: every machine failing is an error, not an empty list', async () => {
  const h = persistedHost({ __legacy_active__: new Error('store busy') })
  await assert.rejects(fetchAllRecent([legacy('default')], h), /store busy/)
})

test('All agents: a full page is reported, because older chats may be outside it', async () => {
  const many = Array.from({ length: ALL_RECENT_LIMIT }, (_, i) => row(`s${i}`, 'default', 1e6 - i))
  const h = persistedHost({ __legacy_active__: { sessions: many } })
  const result = await fetchAllRecent([legacy('default')], h)
  assert.deepEqual(result.capped, ['__legacy_active__'])
  assert.equal(result.rows.length, ALL_RECENT_LIMIT)
})

test('All agents: a Desktop without listPersistedSessions says so plainly', async () => {
  await assert.rejects(fetchAllRecent([legacy('default')], {}), error => error.code === 'all_recent_unsupported' && /newer Hermes Desktop/.test(error.message))
})

// Desktop answers `profile: 'all'` with the union of EVERY connected gateway (Electron's
// mergeRemoteProfileSessions), not just the machine the read was addressed to. Rows that
// came from another gateway carry `connection_id`; the primary's own rows may carry none.
// Two machines that both run a `default` agent therefore each return the other's chats.
const local = profile => ({ connectionId: 'local', mode: 'local', profile, targetProfile: profile })
const serverRoute = profile => ({ connectionId: 'server', mode: 'remote', profile, targetProfile: profile })

test('All agents: a union read returns every machine\'s chats; each chat shows once, under its own machine', async () => {
  const routes = [local('default'), serverRoute('default'), serverRoute('planner')]
  const ownServerRows = [row('b-default', 'default', 400), row('b-planner', 'planner', 300)]
  const macRow = row('mac-chat', 'default', 100, { connection_id: 'local' })
  const h = persistedHost({
    // Read addressed to "This device": the server's chats come back tagged with the server.
    local: { sessions: [...ownServerRows.map(r => ({ ...r, connection_id: 'server' })), macRow] },
    // Read addressed to the server: its own chats come back untagged.
    server: { sessions: [...ownServerRows, macRow] }
  })
  const result = await fetchAllRecent(routes, h)
  assert.deepEqual(result.rows.map(r => r.session.id), ['b-default', 'b-planner', 'mac-chat'], 'one row per chat')
  const owner = Object.fromEntries(result.rows.map(r => [r.session.id, `${r.route.connectionId}/${r.route.profile}`]))
  assert.deepEqual(owner, { 'b-default': 'server/default', 'b-planner': 'server/planner', 'mac-chat': 'local/default' })
  assert.equal(result.unroutable, 0, 'a chat read through the wrong machine is not "unreachable"')
})

test('All agents: a chat from an agent outside the catalogue is counted once per chat, however many reads return it', async () => {
  const routes = [local('default'), serverRoute('default')]
  const ghost = row('ghost', 'retired', 50, { connection_id: 'server' })
  const h = persistedHost({
    local: { sessions: [row('a', 'default', 90, { connection_id: 'server' }), ghost] },
    server: { sessions: [row('a', 'default', 90), { ...ghost, connection_id: undefined }] }
  })
  const result = await fetchAllRecent(routes, h)
  assert.deepEqual(result.rows.map(r => `${r.route.connectionId}:${r.session.id}`), ['server:a'])
  assert.equal(result.unroutable, 1)
})

test('All agents: a union read that lists only the other machine\'s chats still shows them when the owner\'s own read failed', async () => {
  const routes = [local('default'), serverRoute('default')]
  const h = persistedHost({
    local: { sessions: [row('b1', 'default', 70, { connection_id: 'server' })] },
    server: new Error('offline')
  })
  const result = await fetchAllRecent(routes, h)
  assert.deepEqual(result.rows.map(r => `${r.route.connectionId}:${r.session.id}`), ['server:b1'])
  assert.deepEqual(result.errors, [{ connectionId: 'server', message: 'offline' }])
})

test('All agents: a legacy catalogue keeps rows on the route that was read', async () => {
  // The legacy active route stands for whatever backend the window is on; tags do not apply.
  const h = persistedHost({ __legacy_active__: { sessions: [row('x', 'default', 5, { connection_id: 'local' })] } })
  const result = await fetchAllRecent([legacy('default')], h)
  assert.deepEqual(result.rows.map(r => r.route.connectionId), ['__legacy_active__'])
  assert.equal(result.unroutable, 0)
})

test('recentSources keeps one source per machine', () => {
  const sources = recentSources([legacy('a'), legacy('b'), remote('a'), remote('b')])
  assert.deepEqual(sources.map(s => s.connectionId), ['__legacy_active__', 'server'])
})

test('the All agents list renders each chat with its own agent route and the newest first', () => {
  resetRouteMocks()
  const routeA = legacy('default')
  const routeB = remote('editor')
  setQueryMock(() => ({
    status: 'success',
    data: {
      rows: [
        { session: row('newest', 'editor', 900), route: routeB },
        { session: row('older', 'default', 100), route: routeA }
      ],
      errors: [],
      capped: [],
      unroutable: 0
    }
  }))
  try {
    const shown = sessionRowsOf(AllRecentBrowser({ routes: [routeA, routeB] }))
    assert.deepEqual(shown.map(p => p.session.id), ['newest', 'older'])
    assert.deepEqual(shown.map(p => p.route.profile), ['editor', 'default'])
  } finally {
    setQueryMock(null)
  }
})

test('host stub has no listPersistedSessions by default, so older builds open on Projects', () => {
  assert.equal(typeof host.listPersistedSessions, 'undefined')
})
