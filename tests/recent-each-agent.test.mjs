// X1: GET /sessions/recent answers for one agent. An old chat of ANOTHER agent that was used again today must
// show too: when a machine has more chats than one page holds, each of its agents is asked, on its own
// connection. All agents are read, a few at one moment, and one agent that fails hides no other one.
import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'

const { ALL_RECENT_LIMIT, describeAllRecentNotes, fetchAllRecent } = nav
const local = profile => ({ connectionId: 'local', mode: 'local', profile, targetProfile: profile })
const server = profile => ({ connectionId: 'server', mode: 'remote', profile, targetProfile: profile })
const chat = (id, profile, last_active) => ({ id, profile, title: id, started_at: 1, last_active, message_count: 4, source: 'desktop' })
const page = profile => Array.from({ length: ALL_RECENT_LIMIT }, (_, i) => chat(`${profile}-${i}`, profile, 1000 - i))
const label = r => `${r.route.connectionId}/${r.route.profile}/${r.session.id}`

/**
 * Two machines. `agents[machine][profile]` is what Desktop's read of that agent gives (an Error rejects);
 * `half[profile]` is what Navigator's server half of that agent gives. `all[machine]` is the first page.
 */
function world({ all, agents = {}, half = {}, focus = { connectionId: 'local', profile: 'default' } }) {
  const desktop = []
  const rest = []
  const state = { focus }
  nav.setPluginContext({}) // forgets the earlier answers
  const give = value => { if (value instanceof Error) throw value; return value }
  return {
    desktop, rest, state,
    host: {
      listPersistedSessions: async (route, { profile, limit }) => {
        if (profile !== 'all') desktop.push(`${route.connectionId}/${profile}/${limit}`)
        return { sessions: give(profile === 'all' ? all[route.connectionId] : agents[route.connectionId]?.[profile] ?? []) }
      }
    },
    server: {
      ownerNow: () => state.focus,
      rest: async path => {
        rest.push(path)
        const profile = new URL(path, 'http://x').searchParams.get('profile') || state.focus.profile
        const sessions = give(half[profile] ?? new Error('404'))
        return { sessions, total: sessions.length, errors: [] }
      }
    }
  }
}
const read = (w, routes) => fetchAllRecent(routes, w.host, w.server)

test('X1 an old chat of each agent shows, read once per agent on its own connection', async () => {
  const w = world({
    all: { local: page('default'), server: page('default') },
    agents: { local: { writer: [chat('old-writer', 'writer', 5000)] }, server: { default: [chat('old-far', 'default', 4000)], editor: [chat('old-editor', 'editor', 3000)] } },
    half: { default: [chat('old-own', 'default', 6000)] }
  })
  const result = await read(w, [local('default'), local('writer'), server('default'), server('editor')])
  assert.deepEqual(result.rows.slice(0, 4).map(label), ['local/default/old-own', 'local/writer/old-writer', 'server/default/old-far', 'server/editor/old-editor'])
  assert.deepEqual(w.desktop, ['local/writer/500', 'server/default/500', 'server/editor/500'])
  assert.deepEqual(w.rest, ['/sessions/recent?limit=500'], 'the pages of the other agents are not full, so their server half is not asked')
  assert.deepEqual([result.capped, result.uncovered, describeAllRecentNotes(result)], [[], [], []])
})

test('X1 an agent with more chats than one page: its server half is asked, with its name in the path', async () => {
  const w = world({
    all: { local: page('default') },
    agents: { local: { 'my writer': page('my writer') } },
    half: { default: [], 'my writer': [chat('old-writer', 'my writer', 5000)] }
  })
  const result = await read(w, [local('default'), local('my writer')])
  assert.equal(label(result.rows[0]), 'local/my writer/old-writer')
  assert.deepEqual(w.rest, ['/sessions/recent?limit=500', '/sessions/recent?limit=500&profile=my%20writer'])
  assert.deepEqual(result.uncovered, [])
})

test('X1 one agent that fails hides no other one, and the panel names it', async () => {
  const w = world({
    all: { local: page('default') },
    agents: { local: { broken: new Error('timeout'), writer: [chat('old-writer', 'writer', 5000)] } },
    half: { default: [] }
  })
  const result = await read(w, [local('default'), local('broken'), local('writer')])
  assert.equal(label(result.rows[0]), 'local/writer/old-writer')
  assert.deepEqual([result.uncovered, result.errors, result.capped], [['broken'], [], []])
  assert.match(describeAllRecentNotes(result).join(' '), /resumed today may be missing for: broken\./)
})

test('X1 an agent that does not answer holds the list back for 5 seconds at most, and shows with a later read', { timeout: 10_000 }, async t => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  t.after(() => mock.timers.reset())
  const w = world({ all: { local: page('default') }, agents: { local: { writer: [chat('old-writer', 'writer', 5000)] } }, half: { default: [] } })
  const give = w.host.listPersistedSessions
  let answer
  w.host.listPersistedSessions = (route, options) => (options.profile === 'slow' ? new Promise(resolve => { answer = resolve }) : give(route, options))
  const routes = [local('default'), local('slow'), local('writer')]
  const first = read(w, routes)
  for (let i = 0; i < 20; i += 1) await Promise.resolve()
  mock.timers.tick(5000)
  const result = await first
  assert.deepEqual([label(result.rows[0]), result.uncovered], ['local/writer/old-writer', ['slow']])
  answer({ sessions: [chat('old-slow', 'slow', 9000)] })
  assert.equal(label((await read(w, routes)).rows[0]), 'local/slow/old-slow')
})

test('X1 the agent in focus without a server half gets the Desktop read too', async () => {
  const w = world({ all: { local: page('writer') }, agents: { local: { default: [chat('old-own', 'default', 5000)] } } })
  const result = await read(w, [local('default'), local('writer')])
  assert.equal(label(result.rows[0]), 'local/default/old-own')
})

test('X1 a page that is not full has every chat: no agent is asked one by one', async () => {
  const w = world({ all: { local: [chat('a', 'writer', 5)] }, half: { default: [] } })
  await read(w, [local('default'), local('writer')])
  assert.deepEqual([w.desktop, w.rest.length], [[], 1])
})

test('K2a a machine with 12 or 31 agents: the old chats of each one show, and at most 9 are read at one moment', async () => {
  for (const total of [12, 31]) {
    const names = Array.from({ length: total - 1 }, (_, i) => `agent${i}`)
    const w = world({ all: { local: page('default') }, agents: { local: Object.fromEntries(names.map(n => [n, [chat(`old-${n}`, n, 5000)]])) }, half: { default: [] } })
    const give = w.host.listPersistedSessions
    let now = 0
    let most = 0
    w.host.listPersistedSessions = async (route, options) => {
      if (options.profile === 'all') return give(route, options)
      most = Math.max(most, ++now)
      await new Promise(resolve => setTimeout(resolve, 2))
      now -= 1
      return give(route, options)
    }
    const result = await read(w, [local('default'), ...names.map(local)])
    assert.deepEqual(result.rows.filter(r => r.session.id.startsWith('old-')).map(label).sort(), names.map(n => `local/${n}/old-${n}`).sort())
    assert.deepEqual([result.uncovered, w.rest.length, most], [[], 1, 9])
  }
})

test('K2b the server half of at most 9 other agents is asked, also after Refresh: Hermes keeps one process for each', async () => {
  const names = Array.from({ length: 12 }, (_, i) => `agent${i}`)
  const w = world({ all: { local: page('default') }, agents: { local: Object.fromEntries(names.map(n => [n, page(n)])) }, half: { default: [], ...Object.fromEntries(names.map(n => [n, [chat(`old-${n}`, n, 5000)]])) } })
  const routes = [local('default'), ...names.map(local)]
  const asked = new Set()
  for (const again of [() => {}, nav.refreshAllRecent, () => nav.invalidateRoute(local('agent11'))]) {
    again()
    const result = await read(w, routes)
    w.rest.forEach(path => asked.add(path))
    assert.deepEqual(result.uncovered, ['agent9', 'agent10', 'agent11'], 'the panel names the agents whose old chats can be missing')
    assert.equal(result.rows.filter(r => r.session.id.startsWith('old-')).length, 9)
    assert.ok(result.rows.some(r => r.session.id === 'agent11-0'), 'the newest chats of these agents show')
  }
  assert.equal(asked.size, 10, 'the agent in focus and 9 others')
})

test('K2c agents that do not answer hold the list back for 5 seconds in all, and a Refresh does not read twice', { timeout: 10_000 }, async t => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  t.after(() => mock.timers.reset())
  const names = Array.from({ length: 20 }, (_, i) => `agent${i}`)
  const w = world({ all: { local: page('default') }, half: { default: [] } })
  const give = w.host.listPersistedSessions
  const waiting = []
  let started = 0
  w.host.listPersistedSessions = (route, options) => {
    if (options.profile === 'all') return give(route, options)
    started += 1
    return new Promise(resolve => waiting.push(() => resolve({ sessions: [chat(`old-${options.profile}`, options.profile, 5000)] })))
  }
  const routes = [local('default'), ...names.map(local)]
  const turn = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve() }
  const first = read(w, routes)
  await turn()
  mock.timers.tick(5000)
  assert.equal((await first).uncovered.length, 20)
  nav.refreshAllRecent()
  const second = read(w, routes)
  await turn()
  while (waiting.length) { waiting.shift()(); await turn() }
  assert.deepEqual((await second).uncovered, [])
  assert.equal(started, 9 + 20, 'the 11 reads of the first list that had not started are dropped')
})

test('X1 the number of requests to the server half has a bound, and an answer is used again for 5 minutes', async t => {
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  t.after(() => mock.timers.reset())
  const names = Array.from({ length: 30 }, (_, i) => `agent${i}`)
  const w = world({ all: { local: page('default') }, agents: { local: Object.fromEntries(names.map(n => [n, page(n)])) }, half: { default: [] } })
  const routes = [local('default'), ...names.map(local)]
  const count = async () => { w.desktop.length = 0; w.rest.length = 0; await read(w, routes); return [w.desktop.length, w.rest.length] }
  assert.deepEqual(await count(), [30, 10], 'one Desktop read for each agent, and 10 of the server half at most')
  assert.deepEqual(await count(), [0, 1], 'the agent in focus is read each time')
  nav.invalidateRoute(local('agent3')) // a rename, archive or delete there
  assert.deepEqual(await count(), [1, 2])
  nav.refreshAllRecent()
  assert.deepEqual(await count(), [30, 10])
  mock.timers.tick(5 * 60 * 1000)
  assert.deepEqual(await count(), [30, 10])
  const { uncovered } = await read(w, routes)
  assert.equal(uncovered.length, 30)
  assert.match(describeAllRecentNotes({ uncovered }).join(' '), /agent0, agent1, agent2, agent3, agent4 and 25 more agents/)
})

test('X1 when the focus moves away from an agent, its chats are read again and not taken from before', async () => {
  const agents = { local: { default: [chat('mine', 'default', 10)], writer: [chat('theirs', 'writer', 10)] } }
  const w = world({ all: { local: page('x') }, agents, half: { default: agents.local.default, writer: agents.local.writer } })
  const routes = [local('default'), local('writer'), local('x')]
  await read(w, routes)
  w.state.focus = { connectionId: 'local', profile: 'writer' }
  await read(w, routes)
  agents.local.writer = [chat('theirs', 'writer', 9000)] // the user wrote in it
  w.state.focus = { connectionId: 'local', profile: 'default' }
  assert.deepEqual([(await read(w, routes)).rows[0]].map(r => [label(r), r.session.last_active]), [['local/writer/theirs', 9000]])
})

test('X1 the server half of another machine is not asked, and an answer for another agent does not count', async () => {
  const far = world({ all: { local: [], server: page('editor') }, agents: { server: { editor: page('editor') } }, half: { default: [], editor: [chat('wrong-machine', 'editor', 9000)] } })
  const result = await read(far, [local('default'), server('editor')])
  assert.deepEqual([far.rest.length, result.capped], [1, ['server']])
  const odd = world({ all: { local: page('default') }, agents: { local: { writer: page('writer') } }, half: { default: [], writer: [chat('not-mine', 'default', 9000)] } })
  const other = await read(odd, [local('default'), local('writer')])
  assert.equal(other.rows.some(r => r.session.id === 'not-mine'), false)
  assert.deepEqual(other.uncovered, ['writer'])
})
