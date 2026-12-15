// Real-backend contract tests.
//
// Everything else in this suite runs the plugin against mocked Desktop objects,
// which can only prove the plugin sends the call it was written to send. These
// tests run the plugin's own functions against the REAL Hermes gateway handlers
// (a throwaway HERMES_HOME seeded with stored sessions), so they fail when the
// backend would reject what the plugin sends, e.g. a stored session id given to a
// call that only accepts a live runtime id.
//
// They need a Hermes checkout with a working Python (see tests/live/gateway.mjs).
// When none is found they SKIP with a reason instead of passing silently.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import test, { after, before } from 'node:test'
import {
  bulkMutate,
  addToSelection,
  branchSession,
  createSessionInProject,
  fetchLiveActivity,
  fetchProjectList,
  fetchAllRecent,
  fetchSessionMessages,
  liveStatusForRow,
  orderByRecency,
  renameSession,
  requestForRoute,
  resetSessionListWire,
  sessionListQuery,
  selectionAtom,
  selectionFor,
  withStoredSession
} from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { liveBackendAvailable, runLivePython, startGateway } from './live/gateway.mjs'
import { canonicalBackend } from './session-list-backends.mjs'

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const available = liveBackendAvailable()
const skip = available ? false : 'no Hermes checkout with a working Python found (set HERMES_AGENT_DIR / HERMES_AGENT_PYTHON)'
const EMPTY = { active: false, routeKey: '', ids: [] }

let gw
before(async () => {
  if (!available) return
  gw = await startGateway()
})
after(async () => {
  await gw?.stop()
})

let counter = 0
// Seed fresh stored sessions so tests never depend on each other's leftovers.
async function seed(count = 1, extra = {}) {
  const prefix = `t${++counter}-`
  const ids = Array.from({ length: count }, (_, i) => `${prefix}${i}`)
  await gw.seed({ sessions: ids.map(id => ({ id, title: `Title ${id}`, cwd: '/tmp', messages: 4, ...extra })) })
  return ids
}

function useBackend() {
  resetRouteMocks()
  selectionAtom.set(EMPTY)
  setRouteMockHandler((method, params) => gw.call(method, params))
}

const listed = async () => (await gw.call('session.list', { limit: 100 })).sessions
const titleOf = async id => (await listed()).find(s => s.id === id)?.title
const liveKeys = async () => (await gw.call('session.active_list', {})).sessions.map(s => s.session_key)

test('rename persists on a stored session and leaves no live runtime behind', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  await renameSession({ id, title: `Title ${id}` }, route, 'Renamed By Navigator')
  assert.equal(await titleOf(id), 'Renamed By Navigator', 'the new title is really stored')
  assert.deepEqual((await liveKeys()).filter(k => k === id), [], 'the session we resumed was closed again')
})

test('rename works on a session the user already has open, and does not close it', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  const userRuntime = (await gw.call('session.resume', { session_id: id })).session_id // the user opened it

  await renameSession({ id }, route, 'Renamed While Open')

  assert.equal(await titleOf(id), 'Renamed While Open')
  assert.ok((await liveKeys()).includes(id), "the user's open session is still open")
  const history = await gw.call('session.history', { session_id: userRuntime })
  assert.equal(history.messages.length, 4, "and the user's own handle still works")
  await gw.call('session.close', { session_id: userRuntime })
})

test('withStoredSession closes only what it opened, even when the work throws', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  await assert.rejects(() => withStoredSession(route, id, () => { throw new Error('boom') }), /boom/)
  assert.deepEqual((await liveKeys()).filter(k => k === id), [], 'closed after a failure')
})

test('export reads the real transcript of a stored session, and of an open one', { skip }, async () => {
  useBackend()
  const [stored, open] = await seed(2)
  const fromStored = await fetchSessionMessages({ id: stored }, route)
  assert.equal(fromStored.length, 4)
  assert.deepEqual(fromStored.map(m => m.role), ['user', 'assistant', 'user', 'assistant'])
  assert.match(fromStored[0].text, new RegExp(`of ${stored}`))

  const runtime = (await gw.call('session.resume', { session_id: open })).session_id
  assert.equal((await fetchSessionMessages({ id: open }, route)).length, 4)
  assert.ok((await liveKeys()).includes(open), 'exporting an open session leaves it open')
  await gw.call('session.close', { session_id: runtime })
})

test('branch creates a real stored copy with the same transcript and opens it', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  const before = (await listed()).length

  const newId = await branchSession({ id }, route)

  assert.ok(newId && newId !== id, 'a new stored session id came back')
  assert.equal((await listed()).length, before + 1, 'the branch exists in the real list')
  assert.equal(host.lastOpenedSession?.sessionId, newId, 'and the plugin opened that new session')
  assert.equal(host.lastNotification.kind, 'success')
  const copied = await gw.call('session.resume', { session_id: newId })
  assert.equal(copied.message_count, 4)
  await gw.call('session.close', { session_id: copied.session_id })
})

test('bulk archive hides the sessions in the real list and prunes the selection', { skip }, async () => {
  useBackend()
  const ids = await seed(3)
  selectionAtom.set(addToSelection(EMPTY, route, ids))

  const outcome = await bulkMutate('archive', ids, route)

  assert.deepEqual(outcome.done.sort(), [...ids].sort())
  assert.deepEqual(outcome.failed, [])
  const visible = (await listed()).map(s => s.id)
  for (const id of ids) assert.equal(visible.includes(id), false, `${id} is gone from the default list`)
  assert.deepEqual(selectionFor(selectionAtom.get(), route), [])
})

test('bulk delete removes stored sessions; one the user has open is refused and stays selected', { skip }, async () => {
  useBackend()
  const [gone, held] = await seed(2)
  const runtime = (await gw.call('session.resume', { session_id: held })).session_id
  selectionAtom.set(addToSelection(EMPTY, route, [gone, held]))

  const outcome = await bulkMutate('delete', [gone, held], route)

  assert.deepEqual(outcome.done, [gone])
  assert.equal(outcome.failed.length, 1)
  assert.equal(outcome.failed[0].id, held)
  assert.match(String(outcome.failed[0].error.message), /active session/i, "the backend's own reason is reported")
  const ids = (await listed()).map(s => s.id)
  assert.equal(ids.includes(gone), false)
  assert.equal(ids.includes(held), true)
  assert.deepEqual(selectionFor(selectionAtom.get(), route), [held], 'the refused one stays selected for retry')
  await gw.call('session.close', { session_id: runtime })
})

test('bulk move changes the working directory of every selected session', { skip }, async () => {
  useBackend()
  const ids = await seed(2)
  const target = '/var'
  const outcome = await bulkMutate('move', ids, route, { cwd: target })
  assert.deepEqual(outcome.failed, [])
  const tree = await fetchProjectList(route)
  const project = tree.projects.find(p => p.path === target)
  assert.ok(project, 'the target directory now exists as a project')
  assert.ok(project.sessionCount >= 2, 'with the moved sessions in it')
})

test('the Navigator list calls return the shapes the plugin reads', { skip }, async () => {
  useBackend()
  const ids = await seed(2)
  const list = await requestForRoute(route, 'session.list', { limit: 500 })
  assert.ok(ids.every(id => list.sessions.some(s => s.id === id)))
  for (const key of ['id', 'title', 'preview', 'started_at', 'message_count']) {
    assert.ok(key in list.sessions[0], `session rows carry ${key}`)
  }
  const tree = await fetchProjectList(route)
  assert.ok(Array.isArray(tree.projects))
  const project = tree.projects.find(p => p.path === '/tmp')
  const full = await requestForRoute(route, 'projects.project_sessions', { project_id: project.id, session_limit: 2000 })
  const flat = (full.project.repos || []).flatMap(r => (r.groups || []).flatMap(g => g.sessions || []))
  assert.ok(ids.every(id => flat.some(s => s.id === id)), 'project drill-in lists the stored sessions')
})

test('creating a session in a project and in Home works, and the project one lands in that directory', { skip }, async () => {
  useBackend()
  const created = []
  setRouteMockHandler(async (method, params) => {
    const result = await gw.call(method, params)
    if (method === 'session.create') created.push({ params, result })
    return result
  })
  const inProject = await createSessionInProject({ id: 'p', label: 'Var', path: '/var' }, route)
  assert.ok(inProject, 'a stored session id came back')
  assert.equal(created.length, 1)
  assert.equal(created[0].params.cwd_explicit, true, 'the real backend accepts the deliberate-pick flag')
  assert.equal(created[0].result.info.cwd, '/var', 'and the session starts in the project folder')
  assert.equal(host.lastOpenedSession?.sessionId, inProject, 'and it was opened')
  const live = (await gw.call('session.active_list', {})).sessions.find(s => s.session_key === inProject)
  if (live) await gw.call('session.close', { session_id: live.id })

  const home = await createSessionInProject({ id: '__home__', isNoProject: true, label: 'Home' }, route)
  assert.ok(home && home !== inProject, 'Home creates a different session')
  assert.match(host.lastNotification.message, /Started new session in Home/)
})

// A named profile that configures its own terminal.cwd used to win over the
// project folder the Navigator sent, because a bare cwd counts as an inherited
// default. Desktop adds `profile` to the calls of a profile a shared gateway
// serves (store/gateway.ts, requestGatewayForAgent), which is how this is reached.
const TMP_ROOT = '/tmp'
const profileSkip = skip || (existsSync(TMP_ROOT) ? false : `${TMP_ROOT} is not available for a throwaway Hermes root`)

test('a project session starts in the project folder even when the profile sets another terminal.cwd', { skip: profileSkip }, async () => {
  // Named profiles resolve under <hermes root>/profiles; a home below ~/.hermes would resolve to the real root.
  const named = await startGateway({ tmpRoot: TMP_ROOT })
  try {
    const profileHome = path.join(named.home, 'profiles', 'work')
    const profileWorkspace = path.join(named.home, 'profile-workspace')
    const projectFolder = path.join(named.home, 'project-folder')
    for (const dir of [profileHome, profileWorkspace, projectFolder]) mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(profileHome, 'config.yaml'), `terminal:\n  cwd: ${profileWorkspace}\n`)

    // The fixture must be able to show the defect, or the assertion below proves nothing.
    const bare = await named.call('session.create', { cwd: projectFolder, profile: 'work' })
    assert.equal(bare.info.cwd, profileWorkspace, 'without cwd_explicit the profile workspace wins')

    resetRouteMocks()
    const created = []
    setRouteMockHandler(async (method, params) => {
      const result = await named.call(method, method === 'session.create' ? { ...params, profile: 'work' } : params)
      if (method === 'session.create') created.push(result)
      return result
    })
    const id = await createSessionInProject({ id: 'p', label: 'Project', path: projectFolder }, route)
    assert.ok(id, 'a stored session id came back')
    assert.equal(created.length, 1)
    assert.equal(created[0].info.cwd, projectFolder, 'the Navigator session starts in the project folder')
  } finally {
    resetRouteMocks()
    await named.stop()
  }
})

// The Timeline asks for `session.list` the canonical way first. The standalone
// gateway refuses that at admission, so the real refusal must be the one the plugin
// recognises, and the plain request after it must return the stored sessions.
test('the Timeline loads from the real standalone gateway after its refusal of the canonical request', { skip }, async () => {
  resetRouteMocks()
  resetSessionListWire()
  const ids = await seed(3)
  const asked = []
  const refusals = []
  setRouteMockHandler(async (method, params) => {
    asked.push(params)
    const response = await gw.raw(method, params)
    if (response.error) refusals.push(response.error.message)
    if (response.error) throw new Error(response.error.message)
    return response.result
  })
  const result = await sessionListQuery(route).queryFn()
  assert.ok(ids.every(id => result.sessions.some(row => row.id === id)), 'the seeded stored sessions are listed')
  assert.deepEqual(asked.map(params => Object.keys(params)), [['scope', 'picker', 'limit'], ['limit']])
  assert.match(refusals[0], /^invalid params for session\.list: scope:/, 'the real gateway names the field the plugin keys on')
  assert.equal(refusals.length, 1)

  asked.length = 0
  await sessionListQuery(route).queryFn()
  assert.deepEqual(asked.map(params => Object.keys(params)), [['limit']], 'the next refresh does not ask the canonical way again')
})

// The canonical gateway is hosted, so it cannot run here. What it ADMITS can: replay
// every parameter set the plugin sends through its real contract and handler checks.
test('every session.list request the plugin sends to a canonical gateway passes the real canonical validators', { skip }, async () => {
  const sent = []
  for (const options of [{ stored: 700 }, { stored: 450, picker: false }]) {
    const backend = canonicalBackend(options)
    resetRouteMocks()
    resetSessionListWire()
    setRouteMockHandler(backend.handler)
    await sessionListQuery(route).queryFn()
    sent.push(...backend.calls)
  }
  const unique = [...new Map(sent.map(params => [JSON.stringify(params), params])).values()]
  assert.ok(unique.length >= 4, `exercised the first page, later pages and the no-picker rung (${unique.length})`)

  // The request the Timeline used to send must be refused, or the check below proves nothing.
  const oldRequest = { limit: 500 }
  const report = JSON.parse(runLivePython('canonical_contract.py', [JSON.stringify([oldRequest, ...unique])]))
  assert.equal(report[0].handler_refusal, 'invalid_params', 'the canonical gateway refuses the old request')

  for (const entry of report.slice(1)) {
    assert.deepEqual(entry.contract_problems, [], JSON.stringify(entry.params))
    assert.equal(entry.handler_refusal, null, `refused: ${JSON.stringify(entry.params)}`)
  }
})

test('the real gateway lists a resumed old chat first; sorting by started_at would bury it', { skip }, async () => {
  useBackend()
  // Created first, resumed last: newest activity, oldest start.
  const prefix = `rc${++counter}-`
  const [resumed, quiet] = [`${prefix}old`, `${prefix}new`]
  await gw.seed({ sessions: [{ id: resumed, title: 'resumed', cwd: '/tmp', messages: 2 }, { id: quiet, title: 'quiet', cwd: '/tmp', messages: 2 }], touch: [resumed] })
  const rows = (await listed()).filter(s => [resumed, quiet].includes(s.id))
  assert.deepEqual(rows.map(s => s.id), [resumed, quiet], 'the gateway answers newest activity first')
  assert.ok(rows[0].started_at <= rows[1].started_at, 'while the resumed chat started earlier')
  assert.deepEqual(orderByRecency(rows).map(s => s.id), [resumed, quiet], 'the plugin keeps that order')
  const byStart = [...rows].sort((a, b) => (b.started_at ?? 0) - (a.started_at ?? 0)).map(s => s.id)
  assert.deepEqual(byStart, [quiet, resumed], 'the old started_at sort would have flipped it')
})

test('All agents reads the real /api/profiles/sessions rows and puts the chat resumed last on top', { skip }, async () => {
  const report = JSON.parse(runLivePython('profiles_sessions_contract.py'))
  assert.deepEqual(report.errors, [])
  const legacy = profile => ({ connectionId: '__legacy_active__', mode: 'legacy', profile, targetProfile: profile })
  const calls = []
  const h = {
    listPersistedSessions: async (r, options) => { calls.push({ r, options }); return { sessions: report.sessions } },
    request: async () => { throw new Error('no gateway dial') },
    requestProfile: async () => { throw new Error('no gateway dial') }
  }
  const result = await fetchAllRecent([legacy('default'), legacy('tabby')], h)
  assert.equal(calls.length, 1, 'one read for both agents')
  assert.deepEqual(result.rows.map(r => r.session.id), ['default-old', 'tabby-chat', 'default-new'])
  assert.deepEqual(result.rows.map(r => r.route.profile), ['default', 'tabby', 'default'])
  // The host asks order=created: the handler's own order is not the recency order.
  assert.deepEqual(report.sessions.map(r => r.id), ['tabby-chat', 'default-new', 'default-old'])
})

test('live activity polls the real session.active_list, subagent.roster and session.usage handlers cleanly', { skip }, async () => {
  useBackend()
  const [openId, idleStoredId] = await seed(2)
  const resumed = await gw.call('session.resume', { session_id: openId })
  try {
    const snap = await fetchLiveActivity(route, host)
    assert.equal(snap.activeAvailable, true, 'real gateway accepts session.active_list {}')
    assert.equal(snap.rosterAvailable, true, 'real gateway accepts subagent.roster {}')
    assert.ok(snap.usageChecked >= 1, 'real gateway accepts session.usage { session_id: runtimeId } for live sessions')
    assert.ok(snap.counts.inMemory >= 1, 'live resumed session counted in gateway memory')
    const openLive = liveStatusForRow(snap, route, openId)
    assert.ok(openLive && openLive.inMemory, 'live entry indexed by stored session id')
    assert.equal(openLive.waiting, false)
    assert.equal(openLive.hotCache, false, 'freshly resumed test session without model call has cold cache')
    assert.equal(liveStatusForRow(snap, route, idleStoredId), null, 'closed stored session is not listed as live')
  } finally {
    await gw.call('session.close', { session_id: resumed.session_id })
  }

  const afterClose = await fetchLiveActivity(route, host)
  assert.equal(liveStatusForRow(afterClose, route, openId), null, 'closing drops the session from live activity')
})
