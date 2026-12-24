// All agents must not go stale, and hidden sources must not push chats out of the window.
import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import plugin, {
  ALL_RECENT_LIMIT,
  AllRecentBrowser,
  describeAllRecentNotes,
  fetchAllRecent
} from '../desktop-plugin/desktop/plugin.js'
import { host, queryClient, resetRouteMocks, setQueryMock } from './sdk-stub.mjs'

const legacy = profile => ({ connectionId: '__legacy_active__', mode: 'legacy', profile, targetProfile: profile })
const server = profile => ({ connectionId: 'server', mode: 'remote', profile, targetProfile: profile })
const local = profile => ({ connectionId: 'local', mode: 'local', profile, targetProfile: profile })
const row = (id, profile, last_active, extra = {}) => ({
  id, profile, title: id, started_at: last_active - 10, last_active, message_count: 4, source: 'desktop', ...extra
})
const desktopHost = answers => ({
  listPersistedSessions: async route => answers[route?.connectionId ?? '__legacy_active__']
})
const ids = result => result.rows.map(r => r.session.id)

test('All agents reads again while it shows, and when the window gets focus', () => {
  resetRouteMocks()
  const seen = []
  setQueryMock(options => {
    seen.push(options)
    return { status: 'pending', data: null }
  })
  try {
    AllRecentBrowser({ routes: [legacy('default')] })
  } finally {
    setQueryMock(null)
  }
  const recent = seen.find(o => o.queryKey.includes('all-recent'))
  assert.ok(recent, 'the All agents query exists')
  assert.ok(recent.refetchInterval >= 30000 && recent.refetchInterval <= 120000, `interval ${recent.refetchInterval}`)
  assert.equal(recent.refetchOnWindowFocus, true)
})

test('a chat turn in this window reads the list again, at most once each 10 s, and keeps the last one', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
  const handlers = {}
  const original = queryClient.invalidateQueries
  let reads = 0
  queryClient.invalidateQueries = async ({ queryKey }) => {
    if (queryKey.includes('all-recent')) reads += 1
  }
  try {
    plugin.register({
      register: () => () => {},
      onEvent: (type, fn) => { (handlers[type] ||= []).push(fn) },
      addEventListener: () => {},
      storage: { get: () => null, set: () => {}, remove: () => {} }
    })
    const fire = type => (handlers[type] || []).forEach(fn => fn({ type, session_id: 'r1', payload: {} }))
    fire('message.start')
    mock.timers.tick(1000)
    assert.equal(reads, 1, 'first turn event reads once')
    fire('message.complete')
    fire('message.complete')
    fire('message.complete')
    mock.timers.tick(1000)
    assert.equal(reads, 1, 'inside the gap: no second read yet')
    mock.timers.tick(10000)
    assert.equal(reads, 2, 'the trailing read happens, once')
  } finally {
    queryClient.invalidateQueries = original
    mock.timers.reset()
  }
})

test('the server read adds a chat that the newest-created window leaves out', async () => {
  const paths = []
  const rest = async path => {
    paths.push(path)
    return { sessions: [row('old-resumed', 'default', 900), row('new', 'default', 500)], total: 2 }
  }
  const result = await fetchAllRecent(
    [legacy('default')],
    desktopHost({ __legacy_active__: { sessions: [row('new', 'default', 500)] } }),
    { rest, ownerNow: () => ({ connectionId: null, profile: 'default' }) }
  )
  assert.deepEqual(ids(result), ['old-resumed', 'new'], 'merged once each, newest activity first')
  assert.deepEqual(paths, [`/sessions/recent?limit=${ALL_RECENT_LIMIT}`])
})

test('a full desktop page is not reported as a loss when the server read covered that machine', async () => {
  const many = Array.from({ length: ALL_RECENT_LIMIT }, (_, i) => row(`s${i}`, 'default', 1e6 - i))
  const result = await fetchAllRecent(
    [legacy('default')],
    desktopHost({ __legacy_active__: { sessions: many } }),
    { rest: async () => ({ sessions: [], total: 0 }), ownerNow: () => ({ connectionId: null, profile: 'default' }) }
  )
  assert.deepEqual(result.capped, [])
  assert.equal(result.trimmed, false)
})

test('a server list cut at the limit is said, not silent', async () => {
  const result = await fetchAllRecent(
    [legacy('default')],
    desktopHost({ __legacy_active__: { sessions: [] } }),
    { rest: async () => ({ sessions: [row('a', 'default', 5)], total: 900 }), ownerNow: () => ({ connectionId: null, profile: 'default' }) }
  )
  assert.equal(result.trimmed, true)
  assert.match(describeAllRecentNotes(result).join(' '), /500 most recently active/)
})

test('an old server without the route gives the same list as before, with no error', async () => {
  const many = Array.from({ length: ALL_RECENT_LIMIT }, (_, i) => row(`s${i}`, 'default', 1e6 - i))
  const result = await fetchAllRecent(
    [legacy('default')],
    desktopHost({ __legacy_active__: { sessions: many } }),
    { rest: async () => { throw new Error('404') }, ownerNow: () => ({ connectionId: null, profile: 'default' }) }
  )
  assert.equal(result.rows.length, ALL_RECENT_LIMIT)
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.capped, ['__legacy_active__'])
})

test('server rows are dropped when the focused agent changes during the read', async () => {
  const owners = [{ connectionId: 'server', profile: 'default' }, { connectionId: 'local', profile: 'default' }]
  const result = await fetchAllRecent(
    [local('default'), server('default')],
    desktopHost({ local: { sessions: [] }, server: { sessions: [row('b1', 'default', 5)] } }),
    { rest: async () => ({ sessions: [row('stray', 'default', 9)], total: 1 }), ownerNow: () => owners.shift() }
  )
  assert.deepEqual(ids(result), ['b1'])
})

test('server rows belong to the focused machine, whatever the body says, and get the same filter', async () => {
  const result = await fetchAllRecent(
    [local('default'), server('default')],
    desktopHost({ local: { sessions: [] }, server: { sessions: [] } }),
    {
      rest: async () => ({
        sessions: [
          row('keep', 'default', 9, { connection_id: 'local' }),
          row('cron', 'default', 8, { source: 'cron' }),
          row('gone', 'default', 7, { archived: true }),
          row('empty', 'default', 6, { message_count: 0 })
        ],
        total: 4
      }),
      ownerNow: () => ({ connectionId: 'server', profile: 'default' })
    }
  )
  assert.deepEqual(result.rows.map(r => `${r.route.connectionId}:${r.session.id}`), ['server:keep'])
})

test('no focused owner: the server is not asked', async () => {
  let asked = 0
  await fetchAllRecent(
    [legacy('default')],
    desktopHost({ __legacy_active__: { sessions: [] } }),
    { rest: async () => { asked += 1; return { sessions: [] } }, ownerNow: () => null }
  )
  assert.equal(asked, 0)
})
