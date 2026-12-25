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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test, { after, before } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import plugin, {
  addToSelection,
  archiveSession,
  bulkMutate,
  keepRecentRow,
  selectionAtom,
  selectionFor,
  recordCacheWarmth,
  resetCacheWarmth,
  branchSession,
  createSessionInProject,
  fetchLiveActivity,
  fetchProjectList,
  fetchAllRecent,
  ALL_RECENT_LIMIT,
  fetchSessionMessages,
  liveStatusForRow,
  orderByRecency,
  renameSession,
  requestForRoute,
  resetSessionListWire,
  sessionListQuery,
  invalidateRoute,
  setPluginContext,
  withStoredSession,
  SessionBrowser,
  SessionRow,
  getAllRouteTags,
  getSessionColorOverride,
  getSessionTags,
  isSessionPinned,
  setPluginStorage,
  setSessionColorOverride,
  setSessionTags,
  toggleSessionPin,
  toggleSessionUnread,
  bulkTag,
  readSessionTagsMap
} from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { AT_WORK, actionMatrix, expectedMatrix } from './live/action-matrix.mjs'
import { desktopOn } from './live/desktop-client.mjs'
import { loadDesktopModule } from './live/desktop-module.mjs'
import { renderWith } from './react-stub.mjs'
import { liveBackendAvailable, runLivePython, startCanonicalGateway, startGateway } from './live/gateway.mjs'
import { canonicalBackend } from './session-list-backends.mjs'

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const available = liveBackendAvailable()
const skip = available ? false : 'no Hermes checkout with a working Python found (set HERMES_AGENT_DIR / HERMES_AGENT_PYTHON)'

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
  setRouteMockHandler((method, params) => gw.call(method, params))
}

const listed = async () => (await gw.call('session.list', { limit: 100 })).sessions
const titleOf = async id => (await listed()).find(s => s.id === id)?.title
// Desktop's two chat lists, read from the real store.
const lists = async () => (await gw.raw('__lists__')).result
const storedRow = async id => (await gw.raw('__row__', { session_id: id })).result
const setRunning = (runtime, running) => gw.raw('__running__', { session_id: runtime, running })
const cwdOf = async id => {
  const tree = await gw.call('projects.tree', { preview_limit: 100 })
  return tree.projects.find(p => (p.previewSessions || []).some(s => s.id === id))?.path
}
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

// Bulk Archive runs the row menu's archive path, so the chats are archived, not hidden.
const EMPTY = { active: false, routeKey: '', ids: [] }
const flags = id => gw.call('__flags__', { id })
const recentIds = async () => (await gw.call('__recent__', {})).rows.filter(keepRecentRow).map(row => row.id)

test('bulk archive archives (not hides) the sessions in the real store, leaves no runtime, prunes the selection', { skip }, async () => {
  useBackend()
  const ids = await seed(3)
  selectionAtom.set(addToSelection(EMPTY, route, ids))
  const sent = []
  setRouteMockHandler((method, params) => { sent.push(method); return gw.call(method, params) })

  const outcome = await bulkMutate('archive', ids, route)

  assert.deepEqual(outcome.done.sort(), [...ids].sort())
  assert.deepEqual(outcome.failed, [])
  const visible = (await listed()).map(s => s.id)
  const { recent, archived } = await lists()
  const shown = await recentIds()
  for (const id of ids) {
    assert.deepEqual(await flags(id), { archived: true, hidden: false }, `${id} is archived in Hermes`)
    assert.equal(visible.includes(id), false, `${id} is gone from the default list`)
    assert.deepEqual([recent.includes(id), archived.includes(id)], [false, true], `${id} is in Archived chats`)
    assert.equal(shown.includes(id), false, `${id} left the recent list`)
    assert.deepEqual(await gw.call('__ended__', { id }), { at: null, reason: null }, `${id} is not marked ended`)
  }
  assert.deepEqual((await liveKeys()).filter(key => ids.includes(key)), [], 'no runtime is left behind')
  assert.ok(!sent.includes('session.set_hidden'), 'no hide call')
  assert.deepEqual(selectionFor(selectionAtom.get(), route), [])
  selectionAtom.set(EMPTY)
})

// `hermes sessions prune` selects ended chats, so an Archive that ends a chat makes it a candidate.
test('Archive does not mark a chat ended; Export and Rename of a chat that is not open do', { skip }, async () => {
  useBackend()
  const [stored, renamed, exported, open] = await seed(4)
  const [pinned] = await seed(1, { pinned: true })
  assert.deepEqual(await storedRow(pinned), { ended_at: null, end_reason: null, archived: false, hidden: false, pinned: true }, 'control')
  const runtime = (await gw.call('session.resume', { session_id: open, lazy: true })).session_id

  const outcome = await bulkMutate('archive', [stored, pinned, open], route)

  assert.deepEqual([outcome.done, outcome.failed, outcome.skipped], [[stored, pinned, open], [], []])
  for (const id of [stored, open]) {
    assert.deepEqual(await storedRow(id), { ended_at: null, end_reason: null, archived: true, hidden: false, pinned: false }, id)
  }
  assert.deepEqual(await storedRow(pinned), { ended_at: null, end_reason: null, archived: true, hidden: false, pinned: true }, 'the pin stays')
  assert.ok((await liveKeys()).includes(open), 'an open chat stays open')
  await gw.call('session.close', { session_id: runtime })

  // The README and the catalogue entry say this; the close is needed for a later Delete.
  await renameSession({ id: renamed }, route, 'Renamed')
  await fetchSessionMessages({ id: exported }, route)
  for (const id of [renamed, exported]) assert.equal((await storedRow(id)).end_reason, 'tui_close')
})

test("the row menu's Archive puts the chat in the archived list, and Hermes can bring it back", { skip }, async () => {
  useBackend()
  const [id, open] = await seed(2)
  // Lazy: a chat whose agent is still being built is `starting`, and the row Archive refuses it (next test).
  const runtime = (await gw.call('session.resume', { session_id: open, lazy: true })).session_id
  for (const chat of [id, open]) {
    const items = SessionRow({ session: { id: chat, title: chat }, focused: false, allProjects: [], route })
      .props.children[0].props.children[1].props.children
    const archive = items.find(item => item?.props?.children?.[1]?.props?.children === 'Archive')
    archive.props.onSelect()
    for (let i = 0; i < 200 && !host.lastNotification && !host.lastNotificationError; i += 1) await new Promise(r => setTimeout(r, 25))
    assert.equal(host.lastNotification?.message, 'Session archived', String(host.lastNotificationError?.err))
    const { recent, archived } = await lists()
    assert.deepEqual([recent.includes(chat), archived.includes(chat)], [false, true])
    assert.equal((await storedRow(chat)).ended_at, null, 'archived, not ended')
    delete host.lastNotification
  }
  assert.equal((await gw.call('session.history', { session_id: runtime })).messages.length, 4, 'an open chat stays open')
  await gw.call('session.close', { session_id: runtime })

  await gw.call('session.archive', { session_id: id, archived: false })
  assert.ok((await lists()).recent.includes(id), 'un-archive returns it')
})

test('the row Archive leaves a chat at work alone, says so, and archives it when the turn ends', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  const runtime = (await gw.call('session.resume', { session_id: id, lazy: true })).session_id
  await setRunning(runtime, true)
  await archiveSession(id, route)
  assert.deepEqual([host.lastNotification?.kind, /still at work/.test(host.lastNotification?.message)], ['warning', true])
  assert.equal((await storedRow(id)).archived, false)
  await setRunning(runtime, false)
  await archiveSession(id, route)
  assert.equal((await storedRow(id)).archived, true)
  await gw.call('session.close', { session_id: runtime })
})

test('bulk move, archive and delete leave a chat with a turn in flight alone', { skip }, async () => {
  useBackend()
  const [running, idle] = await seed(2)
  const runtime = (await gw.call('session.resume', { session_id: running })).session_id
  await setRunning(runtime, true)
  try {
    for (const action of ['move', 'archive', 'delete']) {
      const outcome = await bulkMutate(action, action === 'move' ? [running, idle] : [running], route, { cwd: '/var' })
      assert.deepEqual([outcome.skipped, outcome.failed], [[running], []], action)
    }
    assert.equal(await cwdOf(running), '/tmp', 'the running agent keeps its folder')
    assert.equal(await cwdOf(idle), '/var', 'control: the other chat is moved')
    assert.ok((await lists()).recent.includes(running))
  } finally {
    await setRunning(runtime, false)
    await gw.call('session.close', { session_id: runtime })
  }
})

test('a chat that a person opens during an export or a rename keeps working', { skip }, async () => {
  for (const [method, run] of [
    ['session.history', id => fetchSessionMessages({ id }, route)],
    ['session.title', id => renameSession({ id }, route, `Renamed ${id}`)]
  ]) {
    useBackend()
    const [id] = await seed()
    let person
    setRouteMockHandler(async (called, params) => {
      const result = await gw.call(called, params)
      if (called === method) person = (await gw.call('session.resume', { session_id: id })).session_id
      return result
    })
    await run(id)
    assert.equal((await gw.call('session.history', { session_id: person })).messages.length, 4, `${method}: not "session not found"`)
    await gw.call('session.close', { session_id: person })
  }
})

test('an exported chat can be deleted afterwards', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  await fetchSessionMessages({ id }, route)
  const outcome = await bulkMutate('delete', [id], route)
  assert.deepEqual([outcome.done, outcome.failed], [[id], []], 'the runtime of the export does not block the delete')
})

// A canonical gateway is hosted and cannot run here, but the refusal that matters is made in
// Desktop: its own protocol class refuses to edit a chat that this window never resumed. The
// second refusal is the backend's: Desktop knows the chat, but with an old revision.
test("archive passes Desktop's own canonical protocol: never opened here, live elsewhere, open here, old revision", async t => {
  const desktop = await loadDesktopModule('api/canonical-protocol.ts')
  if (!desktop) return t.skip('no Hermes Desktop source checkout found')
  const cases = [
    { name: 'never opened here', live: false, resumes: 1 },
    { name: 'live, never opened here', live: true, resumes: 1 },
    { name: 'open in this window', live: true, known: 7, resumes: 0 },
    { name: 'opened here before, changed elsewhere since', live: false, known: 5, resumes: 1 }
  ]
  for (const { name, live, known, resumes } of cases) {
    resetRouteMocks()
    const protocol = new desktop.CanonicalDesktopProtocol()
    const snapshot = revision => ({ session_id: 'c1', stored_session_id: 'c1', revision, execution_generation: 1, info: {} })
    if (known) protocol.result('session.resume', protocol.prepare('session.resume', { session_id: 'c1' }), snapshot(known))
    const wire = []
    const owner = {
      'session.active_list': () => ({ sessions: live ? [{ id: 'c1', session_key: 'c1', status: 'idle', started_at: 1, last_active: 1 }] : [] }),
      'session.resume': () => snapshot(7),
      'session.mutate': params => {
        // As gateway/session_controls.py answers: the reason is the message, the fences ride on it.
        if (params.expected_revision !== 7) {
          throw Object.assign(new Error('revision_conflict'), { data: { reason: 'revision_conflict', revision: 7, execution_generation: 1 } })
        }
        return { session_id: params.session_id, revision: 8 }
      }
    }
    setRouteMockHandler(async (method, params) => {
      const prepared = protocol.prepare(method, params)
      const sent = protocol.wire(method, prepared)
      wire.push([sent, prepared])
      if (!owner[sent]) throw new Error('method_not_found')
      try {
        return protocol.result(method, prepared, owner[sent](prepared))
      } catch (error) {
        protocol.failure(prepared, error)
        throw error
      }
    })
    const outcome = await bulkMutate('archive', ['c1'], route)
    assert.deepEqual([outcome.done, outcome.failed], [['c1'], []], name)
    const edit = wire.filter(([sent]) => sent === 'session.mutate').at(-1)[1]
    assert.deepEqual([edit.operation, edit.payload, edit.expected_revision], ['archive', { archived: true }, 7], name)
    assert.equal(wire.filter(([sent]) => sent === 'session.resume').length, resumes, name)
  }
})

test("tags survive a full Desktop storage: the plugin runs on Desktop's own storage module", async t => {
  const data = new Map()
  let room = Infinity
  const used = skipped => [...data].reduce((sum, [key, value]) => sum + (key === skipped ? 0 : key.length + value.length), 0)
  const localStorage = {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      if (used(key) + key.length + value.length > room) throw new Error('QuotaExceededError')
      data.set(key, String(value))
    },
    removeItem: key => { data.delete(key) }
  }
  globalThis.window = { localStorage, addEventListener() {} }
  try {
    const desktop = await loadDesktopModule('lib/storage.ts')
    if (!desktop) return t.skip('no Hermes Desktop source checkout found')
    const scoped = key => `hermes.plugin.ha-sidebar-navigator.${key}`
    const storage = { // the body of Desktop's createPluginStorage (contrib/plugin.ts)
      get: (key, fallback) => { const raw = desktop.readKey(scoped(key)); return raw === null ? fallback : JSON.parse(raw) },
      set: (key, value) => desktop.writeKey(scoped(key), JSON.stringify(value)),
      remove: key => desktop.writeKey(scoped(key), null)
    }
    const oldKey = 'hermes.desktop.sessionTags.v2.__legacy_active__.default'
    data.set(oldKey, JSON.stringify(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`chat-${i}`, ['important']]))))
    const tagged = () => Object.keys(readSessionTagsMap(route)).length

    room = used() + 100
    for (const start of ['first', 'second']) {
      setPluginStorage(storage)
      assert.equal(tagged(), 200, `${start} start with almost full storage`)
    }
    assert.throws(() => bulkTag(['chat-1', 'chat-2'], route, 'keep'), /storage/i, 'a tag that is not saved is an error')

    room = Infinity
    setPluginStorage(storage)
    assert.equal(tagged(), 200, 'imported once there is room')
    assert.equal(data.has(oldKey), false)
    setPluginStorage(storage)
    assert.equal(tagged(), 200, 'and kept after a restart')
  } finally {
    delete globalThis.window
    setPluginStorage(null)
  }
})

test('the install commands in the README are accepted by Hermes and name this plugin', { skip }, () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const commands = [...readFileSync(path.join(root, 'README.md'), 'utf8').matchAll(/^hermes (plugins install .+)$/gm)].map(m => m[1].split(/\s+/))
  assert.equal(commands.length, 2, 'the catalogue command and the GitHub command')
  const report = JSON.parse(runLivePython('install_route.py', [JSON.stringify(commands), root]))
  for (const entry of report) assert.equal(entry.accepted, true, `${entry.command}: ${entry.problem}`)
  const [github] = report.filter(entry => entry.url)
  assert.match(github.url, /^https:\/\/github\.com\/badiyee85\/HA-Plugins-sidebar-navigator(\.git)?$/)
  assert.deepEqual([github.subdir, github.is_plugin], ['desktop-plugin', true])
})

test('bulk delete removes stored sessions, also one that is open but idle; one at work stays, and stays selected', { skip }, async () => {
  useBackend()
  const [gone, idle, held] = await seed(3)
  // Lazy: an open chat whose agent is still being built is `starting`, and that counts as at work.
  await gw.call('session.resume', { session_id: idle, lazy: true })
  const runtime = (await gw.call('session.resume', { session_id: held, lazy: true })).session_id
  await setRunning(runtime, true)
  await assert.rejects(() => gw.call('session.delete', { session_id: idle }), /active session/i, 'control: the backend refuses an open chat')
  selectionAtom.set(addToSelection(EMPTY, route, [gone, idle, held]))
  try {
    const outcome = await bulkMutate('delete', [gone, idle, held], route)

    assert.deepEqual([outcome.done, outcome.failed, outcome.skipped], [[gone, idle], [], [held]])
    const ids = (await listed()).map(s => s.id)
    assert.deepEqual([gone, idle, held].filter(id => ids.includes(id)), [held])
    assert.deepEqual((await liveKeys()).filter(key => [idle, held].includes(key)), [held], 'the chat at work keeps its runtime')
    assert.deepEqual(selectionFor(selectionAtom.get(), route), [held], 'it stays selected for a retry')
  } finally {
    await setRunning(runtime, false)
    await gw.call('session.close', { session_id: runtime })
    selectionAtom.set(EMPTY)
  }
})

test('row Delete of a chat that is open but idle deletes it (real gateway)', { skip }, async () => {
  useBackend()
  const [id] = await seed()
  await gw.call('session.resume', { session_id: id, lazy: true })
  await rowDeleteConfirm({ id, title: `Title ${id}`, message_count: 4 }).props.onConfirm()
  assert.equal(host.lastNotificationError, undefined)
  assert.equal((await listed()).some(s => s.id === id), false)
  assert.equal((await liveKeys()).includes(id), false)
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
    sent.push(...backend.calls, ...backend.liveCalls)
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
  const result = await fetchAllRecent([legacy('default'), legacy('writer')], h)
  assert.equal(calls.length, 1, 'one read for both agents')
  assert.deepEqual(result.rows.map(r => r.session.id), ['default-old', 'writer-chat', 'default-new'])
  assert.deepEqual(result.rows.map(r => r.route.profile), ['default', 'writer', 'default'])
  assert.deepEqual(result.rows.map(r => r.session.pinned), [true, true, false], 'real /api/profiles/sessions carries boolean pinned across profiles')
  // The host asks order=created: the handler's own order is not the recency order.
  assert.deepEqual(report.sessions.map(r => r.id), ['writer-chat', 'default-new', 'default-old'])
})

test('the server half answers for the agent that the path names, and for no other one (real web app)', { skip }, async () => {
  const path = name => `/sessions/recent?limit=${ALL_RECENT_LIMIT}${name}`
  const output = runLivePython('recent_profile_contract.py', [JSON.stringify(['', '&profile=work', '&profile=bare', '&profile=nobody'].map(path))])
  const report = JSON.parse(output.trim().split('\n').at(-1))
  assert.deepEqual(report[path('')], { status: 200, chats: [['default', 'own-chat']] })
  assert.deepEqual(report[path('&profile=work')], { status: 200, chats: [['work', 'old-work-chat']] })
  // Navigator is not switched on there, or there is no such agent: a 404 for that agent only.
  assert.equal(report[path('&profile=bare')].status, 404)
  assert.equal(report[path('&profile=nobody')].status, 404)
})

test('ask, reply, settle in real agent turns: the trail shows the stored words of the user (real agent, stand-in model)', { skip }, () => {
  for (const isolation of ['in_process', 'host']) {
    const output = runLivePython('trail_answers_trace.py', [isolation])
    assert.match(output, /PASS the trail shows the words of the stored user message/, isolation)
    assert.match(output, /^10\/10 passed$/m, isolation)
  }
})

test('the trail keeps words only of a turn that Desktop sent (real gateway process, real clients)', { skip }, () => {
  for (const isolation of ['in_process', 'host']) {
    const output = runLivePython('trail_gateway_trace.py', [isolation], 300000)
    assert.match(output, /PASS Desktop names itself, and the words that the user typed there are kept/, isolation)
    assert.match(output, /^15\/15 passed$/m, isolation)
  }
})

test('live activity polls the real session.active_list and subagent.roster handlers cleanly', { skip }, async () => {
  useBackend()
  const [openId, idleStoredId] = await seed(2)
  const resumed = await gw.call('session.resume', { session_id: openId })
  try {
    const snap = await fetchLiveActivity(route, host)
    assert.equal(snap.activeAvailable, true, 'real gateway accepts session.active_list {}')
    assert.equal(snap.rosterAvailable, true, 'real gateway accepts subagent.roster {}')
    assert.ok(snap.counts.inMemory >= 1, 'live resumed session counted in gateway memory')
    const openLive = liveStatusForRow(snap, route, openId)
    assert.ok(openLive && openLive.inMemory, 'live entry indexed by stored session id')
    assert.equal(openLive.waiting, false)
    assert.equal(openLive.hotCache, false, 'no warmth event was heard for a freshly resumed session: no hot cache is claimed')
    assert.equal(liveStatusForRow(snap, route, idleStoredId), null, 'closed stored session is not listed as live')
  } finally {
    await gw.call('session.close', { session_id: resumed.session_id })
  }

  const afterClose = await fetchLiveActivity(route, host)
  assert.equal(liveStatusForRow(afterClose, route, openId), null, 'closing drops the session from live activity')
})

// Since v0.12.1 the plugin reads the warm-until deadline from events. This runs the gateway's OWN producers
// (the standalone usage ticker, the canonical usage frame, the cold keep-alive frame) and feeds what they
// emit to the plugin's reader, so a renamed field on the gateway side fails here instead of silently
// turning the hot-cache flags off.
test('the plugin reads the warmth that the real gateway producers send', { skip }, async () => {
  const report = JSON.parse(runLivePython('usage_event_contract.py'))
  assert.deepEqual(report.contract_problems, [], 'every frame is admitted by the real SessionUsagePayload contract')
  const nowMs = (report.warm_until - 1000) * 1000 // 1000 s before the deadline
  for (const [name, expectHot] of [['standalone_tick', true], ['canonical_frame', true], ['keepalive_cold', false]]) {
    resetCacheWarmth()
    resetRouteMocks()
    setRouteMockHandler(async method => (method === 'session.active_list'
      ? { sessions: [{ id: 'rt-1', session_key: 's-1', status: 'idle', last_active: 1000 }] }
      : { sessions: [] }))
    recordCacheWarmth({ type: 'session.usage', session_id: 'rt-1', payload: report.frames[name] })
    const entry = (await fetchLiveActivity(route, host, nowMs)).byStoredId['s-1']
    assert.equal(entry.hotCache, expectHot, `${name}: ${JSON.stringify(report.frames[name]).slice(0, 80)}`)
    if (expectHot) assert.equal(entry.hotCacheMinutes, 17, `${name}: the deadline survives the trip as 1000 s = 17 minutes`)
  }
  resetCacheWarmth()
})

// The last link: the Desktop must hand the usage frames to a plugin that subscribes with `ctx.onEvent`.
// This loads the Desktop's OWN event bus (`apps/desktop/src/contrib/events.ts`, the module that
// `contrib/plugin.ts` wraps for every plugin and that `app/contrib/wiring.tsx` feeds with each gateway
// event) and registers the plugin against it, so a change to that bus's subscribe or emit signature fails here.
const DESKTOP_EVENT_BUS = path.join(process.env.HERMES_AGENT_DIR || path.join(homedir(), '.hermes', 'hermes-agent'), 'apps', 'desktop', 'src', 'contrib', 'events.ts')

test("the Desktop's own event bus delivers usage frames to the reader that register() installs", async t => {
  if (!existsSync(DESKTOP_EVENT_BUS)) return t.skip('no Hermes Desktop source checkout found')
  let bus
  try {
    bus = await import(pathToFileURL(DESKTOP_EVENT_BUS).href)
  } catch (error) {
    return t.skip(`this Node cannot load the Desktop's TypeScript event bus: ${error.message}`)
  }
  resetCacheWarmth()
  resetRouteMocks()
  const disposers = []
  plugin.register({
    storage: { get: () => undefined, set: () => {}, remove: () => {} },
    os: {},
    register: () => {},
    onEvent: (type, listener) => { const dispose = bus.onGatewayEvent(type, listener); disposers.push(dispose); return dispose }
  })
  try {
    setRouteMockHandler(async method => (method === 'session.active_list'
      ? { sessions: [{ id: 'rt-bus', session_key: 'stored-bus', status: 'idle', last_active: 1000 }] }
      : { sessions: [] }))
    const hot = async () => (await fetchLiveActivity(route, host, 1_005_000)).byStoredId['stored-bus'].hotCache

    assert.equal(await hot(), false)
    bus.emitGatewayEvent({ type: 'session.usage', session_id: 'rt-bus', payload: { usage: { cache_warm_until: 1300 } } })
    assert.equal(await hot(), true, 'a usage tick that went through the real bus reaches the reader')
    bus.emitGatewayEvent({ type: 'message.delta', session_id: 'rt-bus', payload: { usage: { cache_warm_until: 0 } } })
    assert.equal(await hot(), true, 'only the two subscribed event types are heard')
    bus.emitGatewayEvent({ type: 'message.complete', session_id: 'rt-bus', payload: { usage: { cache_warm_until: 0 } } })
    assert.equal(await hot(), false, 'a turn-end frame that says cold now clears it')
  } finally {
    disposers.forEach(dispose => dispose())
    resetCacheWarmth()
  }
  bus.emitGatewayEvent({ type: 'session.usage', session_id: 'rt-bus', payload: { usage: { cache_warm_until: 1300 } } })
  assert.equal((await fetchLiveActivity(route, host, 1_005_000)).byStoredId['stored-bus'].hotCache, false, 'disposed on unload: nothing is heard afterwards')
})

// The maintainer review of v0.12.0: `session.usage` also refreshes the Nous account (one portal request per
// call), so polling it for up to 20 sessions every 10 s cost a signed-in user up to 120 requests a minute.
// The harness counts those refreshes, so this proves the cost at the source, not just the calls we send.
test('the live activity poll makes no Nous account request, however many sessions are live', { skip }, async () => {
  useBackend()
  const ids = await seed(4)
  const runtimes = []
  for (const id of ids) runtimes.push((await gw.call('session.resume', { session_id: id })).session_id)
  try {
    const before = await gw.portalCalls()
    assert.equal(typeof before, 'number', 'the harness reports its portal counter')
    let snap
    for (let i = 0; i < 5; i += 1) snap = await fetchLiveActivity(route, host)
    assert.ok(snap.counts.inMemory >= ids.length, 'the poll saw every live session, so the zero below is not an empty poll')
    assert.equal(await gw.portalCalls(), before, '5 polls over 4 live sessions caused no portal request')

    // Control: the call the v0.12.0 poll used costs one portal request each time, so this counter can fail.
    await gw.call('session.usage', { session_id: runtimes[0] })
    assert.equal(await gw.portalCalls(), before + 1, 'control: one session.usage call is one portal request')
  } finally {
    for (const runtime of runtimes) await gw.call('session.close', { session_id: runtime })
  }
})

// preview.8 (B2): row Delete, through the row menu and its confirmation, as the user does it.
function rowDeleteConfirm(session) {
  const slots = []
  const find = (tree, pick) => {
    const out = []
    const walk = node => {
      if (node == null || typeof node !== 'object') return
      if (Array.isArray(node)) return node.forEach(walk)
      out.push(node)
      walk(node.props?.children)
    }
    walk(tree)
    return out.find(pick)
  }
  const first = renderWith(slots, () => SessionRow({ session, route }))
  const item = find(first, n => n.type === 'ContextMenuItem' && n.props?.variant === 'destructive')
  item.props.onSelect()
  const second = renderWith(slots, () => SessionRow({ session, route }))
  return find(second, n => n.type === 'ConfirmDialog')
}

test('row Delete of a ticked chat deletes it and drops it from the bulk selection (real gateway)', { skip }, async () => {
  useBackend()
  const [gone, kept] = await seed(2)
  selectionAtom.set(addToSelection(EMPTY, route, [gone, kept]))
  try {
    const confirm = rowDeleteConfirm({ id: gone, title: `Title ${gone}`, message_count: 4 })
    assert.ok(confirm, 'Delete asks first')
    await confirm.props.onConfirm()
    assert.equal((await listed()).some(s => s.id === gone), false, 'control: the chat is gone from the real store')
    assert.deepEqual(selectionFor(selectionAtom.get(), route), [kept], 'only the deleted chat left the selection')
  } finally {
    selectionAtom.set(EMPTY)
  }
})

test('a refused row Delete (the chat is at work) keeps it ticked, stored and running (real gateway)', { skip }, async () => {
  useBackend()
  const [held] = await seed(1)
  const runtime = (await gw.call('session.resume', { session_id: held, lazy: true })).session_id
  await setRunning(runtime, true)
  selectionAtom.set(addToSelection(EMPTY, route, [held]))
  try {
    await rowDeleteConfirm({ id: held, title: `Title ${held}`, message_count: 4 }).props.onConfirm()
    assert.equal((await listed()).some(s => s.id === held), true, 'the chat is still stored')
    assert.ok((await liveKeys()).includes(held), 'and still open')
    assert.match(host.lastNotification.message, /still at work/)
    assert.deepEqual(selectionFor(selectionAtom.get(), route), [held])
  } finally {
    selectionAtom.set(EMPTY)
    await setRunning(runtime, false)
    await gw.call('session.close', { session_id: runtime })
  }
})

// preview.8 (B12): Delete also removes Navigator's own marks of that chat (tags, pin, colour,
// unread) on that route. A refused delete keeps them, and so does another chat.
async function markChat(id) {
  setSessionTags(id, ['gone-tag'], route)
  setSessionColorOverride(id, '#3366ff', route)
  await toggleSessionPin(id, false, route)
  await toggleSessionUnread(id, false, route)
}
function marksOf(id, backing) {
  const unread = [...backing.entries()].filter(([k]) => k.startsWith('unread.')).flatMap(([, v]) => v)
  return {
    tags: getSessionTags(id, route),
    colour: getSessionColorOverride(id, route),
    pinned: isSessionPinned(id, {}, route),
    unread: unread.includes(id)
  }
}
const NO_MARKS = { tags: [], colour: null, pinned: false, unread: false }
const ALL_MARKS = { tags: ['gone-tag'], colour: '#3366ff', pinned: true, unread: true }

test('row Delete removes the chat’s tags, pin, colour and unread mark; another chat keeps its own (real gateway)', { skip }, async () => {
  useBackend()
  const backing = new Map()
  setPluginStorage({ get: (k, d) => (backing.has(k) ? backing.get(k) : d), set: (k, v) => backing.set(k, v), remove: k => backing.delete(k) })
  const [gone, kept] = await seed(2)
  await markChat(gone)
  await markChat(kept)
  assert.deepEqual(marksOf(gone, backing), ALL_MARKS, 'control: the marks are stored first')

  await rowDeleteConfirm({ id: gone, title: `Title ${gone}`, message_count: 4 }).props.onConfirm()

  assert.equal((await listed()).some(s => s.id === gone), false, 'control: deleted in the real store')
  assert.deepEqual(marksOf(gone, backing), NO_MARKS)
  assert.deepEqual(marksOf(kept, backing), ALL_MARKS)
  assert.equal(getAllRouteTags(route).includes('gone-tag'), true, 'the tag stays while another chat has it')
})

test('bulk Delete removes the marks of the deleted chats only, not of a refused one (real gateway)', { skip }, async () => {
  useBackend()
  const backing = new Map()
  setPluginStorage({ get: (k, d) => (backing.has(k) ? backing.get(k) : d), set: (k, v) => backing.set(k, v), remove: k => backing.delete(k) })
  const [gone, held] = await seed(2)
  const runtime = (await gw.call('session.resume', { session_id: held, lazy: true })).session_id
  await setRunning(runtime, true)
  await markChat(gone)
  await markChat(held)
  try {
    const outcome = await bulkMutate('delete', [gone, held], route)
    assert.deepEqual(outcome.done, [gone], 'control: the chat at work is not deleted')
    assert.deepEqual(marksOf(gone, backing), NO_MARKS)
    assert.deepEqual(marksOf(held, backing), ALL_MARKS)
  } finally {
    selectionAtom.set(EMPTY)
    await setRunning(runtime, false)
    await gw.call('session.close', { session_id: runtime })
  }
})

test('the last chat with a tag deleted: the tag leaves the tag filter bar (real gateway)', { skip }, async () => {
  useBackend()
  const backing = new Map()
  setPluginStorage({ get: (k, d) => (backing.has(k) ? backing.get(k) : d), set: (k, v) => backing.set(k, v), remove: k => backing.delete(k) })
  const [only] = await seed(1)
  setSessionTags(only, ['lonely'], route)
  assert.ok(getAllRouteTags(route).includes('lonely'))
  await rowDeleteConfirm({ id: only, title: `Title ${only}`, message_count: 4 }).props.onConfirm()
  assert.equal(getAllRouteTags(route).includes('lonely'), false)
})

// preview.8 (N2): "Sessions that are currently running are skipped". The Desktop busy map is keyed
// by runtime id, so it never matched a stored id; bulk actions now read the route's own roster.
test('bulk Archive skips a chat whose turn is running; an open idle chat and a stored one are archived (real gateway)', { skip }, async () => {
  useBackend()
  const [running, openIdle, stored] = await seed(3)
  const runningRt = (await gw.call('session.resume', { session_id: running, lazy: true })).session_id
  const idleRt = (await gw.call('session.resume', { session_id: openIdle, lazy: true })).session_id
  await gw.call('__set_running__', { session_id: runningRt, running: true })
  try {
    const roster = (await gw.call('session.active_list', {})).sessions
    assert.equal(roster.find(s => s.session_key === running)?.status, 'working', 'control: the real roster says working')
    assert.equal(roster.find(s => s.session_key === openIdle)?.status, 'idle', 'control: and idle for the other')
    selectionAtom.set(addToSelection(EMPTY, route, [running, openIdle, stored]))

    const outcome = await bulkMutate('archive', [running, openIdle, stored], route)

    assert.deepEqual(outcome.skipped, [running], 'the running chat is skipped')
    assert.deepEqual(outcome.done.sort(), [openIdle, stored].sort())
    assert.deepEqual(await flags(running), { archived: false, hidden: false }, 'and not archived under the agent')
    assert.deepEqual(await flags(openIdle), { archived: true, hidden: false })
    assert.deepEqual(await flags(stored), { archived: true, hidden: false })
    assert.deepEqual(selectionFor(selectionAtom.get(), route), [running], 'the skipped chat stays ticked')
    assert.match(host.lastNotification.message, /1 skipped \(running\)/)
  } finally {
    selectionAtom.set(EMPTY)
    await gw.call('__set_running__', { session_id: runningRt, running: false })
    await gw.call('session.close', { session_id: runningRt })
    await gw.call('session.close', { session_id: idleRt })
  }
})

test('K3 the same chat id in two profiles of one gateway: each action reaches the chat of its own row, and the open chat of the other profile stays as it is (real gateway)', { skip }, async () => {
  const both = await startGateway({ ownRoot: true })
  const agent = profile => ({ connectionId: 'local', mode: 'local', profile, targetProfile: profile })
  const [home, work] = [agent('default'), agent('work')]
  const SAME = { id: 'same-id', title: 'Same', message_count: 4 }
  const stored = async () => Object.fromEntries(await Promise.all(['default', 'work'].map(async name => [name, await both.call('__stored__', { name, id: 'same-id' })])))
  const open = async () => (await both.call('session.active_list', {})).sessions.map(row => row.id)
  const asks = async () => !(await both.call('__guard__', { session_id: 'same-id' })).approved
  try {
    await both.call('__mode__', { mode: 'manual' })
    await both.seed({ sessions: [{ id: 'same-id', cwd: '/tmp', messages: 4 }] })
    await both.call('__second__', { name: 'work', ids: ['same-id'] })
    resetRouteMocks()
    // As Desktop does for a profile that this gateway serves too: it adds `profile`.
    setRouteMockHandler((method, params, extra) => both.call(method, extra?.route?.profile === 'work' ? { ...params, profile: 'work' } : params))
    await nav.setSessionYolo(SAME, home, true)
    const { session_id: theirs } = await both.call('session.resume', { session_id: 'same-id', lazy: true, profile: 'work' })
    const before = await stored()
    assert.deepEqual([before.default.yolo, before.work.yolo, await asks()], [true, false, true], 'control: YOLO is stored for the chat of `default`, and the open chat of `work` asks')

    await assert.rejects(renameSession(SAME, home, 'Renamed in default'), /not renamed.*another profile/)
    await assert.rejects(fetchSessionMessages(SAME, home), /not exported.*another profile/)
    assert.deepEqual([(await stored()).default.title, (await stored()).work.title], [before.default.title, before.work.title])
    assert.deepEqual([await open(), await asks()], [[theirs], true], 'only the chat of `work` is open, and it still asks')
    assert.deepEqual((await fetchSessionMessages(SAME, work)).map(m => m.text), ['dummy', 'dummy'])
    assert.deepEqual([await open(), await asks()], [[theirs], true])

    for (const [action, text] of [['delete', /not deleted.*another profile/], ['move', /not moved.*another profile/]]) {
      const { done, failed } = await bulkMutate(action, ['same-id'], home, { cwd: '/usr' })
      assert.deepEqual(done, [], action)
      assert.match(failed[0].error.message, text)
      const now = await stored()
      assert.deepEqual([now.default.there, now.work.there, now.default.cwd, now.work.cwd], [true, true, before.default.cwd, before.work.cwd], action)
      assert.deepEqual([await open(), await asks()], [[theirs], true], action)
    }
    // Control: Hermes itself refuses the delete, and a move of the one chat moves both.
    await assert.rejects(both.call('session.delete', { session_id: 'same-id' }), /cannot delete an active session/)
    await both.call('session.workspace.move', { session_key: 'same-id', cwd: '/var' })
    assert.deepEqual([(await stored()).default.cwd, (await stored()).work.cwd], ['/var', '/var'])

    host.ensureAgent = async () => {}
    const copy = await branchSession(SAME, home)
    assert.equal((await fetchSessionMessages({ id: copy }, home)).length, 4, 'Branch copies the chat of `default`')
    assert.deepEqual((await bulkMutate('archive', ['same-id'], home)).done, ['same-id'])
    const after = await stored()
    assert.deepEqual([after.default.archived, after.work.archived, (await open()).includes(theirs)], [true, false, true])

    // The other chat is closed now: the actions work, and still only for the chat of the row.
    await both.call('session.close', { session_id: theirs })
    await renameSession(SAME, home, 'Renamed in default')
    assert.deepEqual([(await stored()).default.title, (await stored()).work.title], ['Renamed in default', before.work.title])
    assert.deepEqual((await fetchSessionMessages(SAME, home)).map(m => m.text), [0, 1, 2, 3].map(i => `message ${i} of same-id`))
    assert.deepEqual((await bulkMutate('move', ['same-id'], home, { cwd: '/usr' })).done, ['same-id'])
    assert.deepEqual([(await stored()).default.cwd, (await stored()).work.cwd], ['/usr', '/var'])
    await both.call('session.resume', { session_id: 'same-id', lazy: true })
    assert.deepEqual((await bulkMutate('delete', ['same-id'], home)).done, ['same-id'], 'its own open chat is closed first')
    assert.deepEqual([(await stored()).default.there, (await stored()).work.there], [false, true])
  } finally {
    host.ensureAgent = undefined
    resetRouteMocks()
    await both.stop()
  }
})

// ── The Timeline shows every chat ─────────────────────
// Against a REAL shared (canonical) gateway process and Desktop's own protocol class: the rows are
// the ones that SessionBrowser renders, and each action is read back from state.db.
const sharedSkip = skip || (await loadDesktopModule('api/canonical-protocol.ts') ? false : 'no Hermes Desktop source checkout found, or this Node cannot load it')
const DESKTOP_READ = '/api/profiles/sessions?limit=500&offset=0&min_messages=0&archived=exclude&order=created&profile='

function walkTree(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walkTree(n, out); return out }
  out.push(node)
  walkTree(node.props?.children, out)
  return out
}

/** The Timeline as it renders: { rows, ids, note }. */
async function renderTimeline() {
  const data = await sessionListQuery(route).queryFn()
  setQueryMock(options => ({ status: 'success', data: options.queryKey.includes('sessions') ? data : { projects: [] } }))
  try {
    const tree = walkTree(SessionBrowser({ route }))
    const rows = tree.filter(n => n.type === SessionRow).map(n => n.props.session)
    return { rows, ids: rows.map(row => row.id), note: tree.find(n => n.props?.['data-cap-note'])?.props.children ?? null }
  } finally {
    setQueryMock(null)
  }
}

/** Desktop on a gateway: `list` is its read of state.db, `rest` reaches the server half. */
function useDesktop(request, list, rest) {
  resetRouteMocks()
  resetSessionListWire()
  setRouteMockHandler(request)
  host.listPersistedSessions = list
  setPluginContext({ rest })
  // A legacy route has no connection id, and neither has its chat in focus.
  host.state.focusedSessionOwner.set({ connectionId: '', profile: 'default' })
}
function leaveDesktop() {
  host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
  delete host.listPersistedSessions
  setPluginContext({})
  resetSessionListWire()
  resetRouteMocks()
}

const useShared = async shared => useDesktop(
  await desktopOn(shared),
  (_route, { profile }) => shared.call('__http__', { path: DESKTOP_READ + profile }),
  path => shared.call('__http__', { path: `/api/plugins/ha-sidebar-navigator${path}` })
)
const count = (list, value) => list.filter(item => item === value).length
const emptyRuns = (n, at = 100, source = 'cron') => Array.from({ length: n }, (_, i) => ({ id: `run-${at}-${i}`, source, messages: 0, at: at + i }))
// A shared gateway lists a cron row only when it made that run itself, so an old empty chat takes the place of a run there.
const emptyChats = (n, at) => emptyRuns(n, at, 'cli')
const OLD = [{ id: 'old-1', title: 'Old one', at: 900000 }, { id: 'old-2', title: 'Old two', at: 900100 }]

test('an open chat is in the Timeline, once, also after it closes, is compacted or is reset; each row action reaches it (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  try {
    await useShared(shared)
    const chat = async (text, turns) => (await shared.call('__chat__', { text, turns })).id
    const stored = async () => shared.call('__rows__')
    const change = async (id, operation) => {
      const held = await shared.call('session.resume', { session_id: id })
      await shared.call('session.mutate', { session_id: id, request_id: `${operation}-${id}`, expected_revision: held.revision, expected_generation: held.execution_generation, operation, payload: {} })
      const tip = Object.entries(await stored()).find(([, row]) => row.parent === id)?.[0]
      assert.ok(tip, `control: ${operation} gave the chat a second id`)
      return tip
    }

    const open = await chat('an open chat', 1)
    const inHistory = (await shared.call('session.list', { scope: 'stored', picker: true, limit: 200 })).sessions.map(row => row.id)
    assert.equal(inHistory.includes(open), false, 'control: the stored list of the gateway leaves an open chat out')
    let shown = await renderTimeline()
    assert.deepEqual(shown.ids, [open], 'the open chat shows')
    assert.equal(shown.rows[0].preview, 'an open chat 0')
    await shared.call('__close__', { session_id: open })
    assert.deepEqual((await renderTimeline()).ids, [open], 'and stays when it closes')

    const compacted = await chat('a long chat '.repeat(40), 5)
    const compactedTip = await change(compacted, 'compress')
    const reset = await chat('a chat with a reset', 1)
    const resetTip = await change(reset, 'reset')
    for (const state of ['open', 'closed']) {
      if (state === 'closed') for (const id of [compacted, reset]) await shared.call('__close__', { session_id: id })
      invalidateRoute(route)
      const { ids } = await renderTimeline()
      assert.equal(new Set(ids).size, ids.length, `${state}: no id twice`)
      assert.deepEqual([count(ids, compacted), count(ids, compactedTip)], [1, 0], `${state}: the compacted chat shows once, by the id that the gateway uses`)
      assert.equal(count(ids, resetTip), 0, `${state}: the reset chat has no second row`)
      // A closed chat that was reset has no message yet, so it does not show (as before).
      assert.equal(count(ids, reset), state === 'open' ? 1 : 0, state)
    }

    // Row actions, on a row of each source: open now, closed (the stored list), and known only from state.db.
    await shared.call('__seed__', { sessions: [...emptyChats(520, 5000), ...OLD] })
    const make = {
      open: async () => { const id = await chat('act on me '.repeat(40), 4); await change(id, 'compress'); return id },
      closed: async () => { const id = await make.open(); await shared.call('__close__', { session_id: id }); return id }
    }
    make['behind the window'] = make.closed
    const actions = {
      open: async row => assert.equal((await host.request('session.resume', { session_id: row.id })).session_id, row.id),
      rename: async row => { await renameSession(row, route, `New ${row.id.slice(-6)}`); return db => assert.ok(Object.values(db).some(r => r.title === `New ${row.id.slice(-6)}`)) },
      export: async row => assert.ok((await fetchSessionMessages(row, route)).length > 0),
      branch: async row => {
        const copy = await branchSession(row, route)
        assert.ok(copy, String(host.lastNotificationError?.err?.message))
        const { ids } = await renderTimeline()
        assert.deepEqual([count(ids, row.id), count(ids, copy)], [1, 1], 'the chat and its branch are two chats')
      },
      move: async row => { assert.deepEqual((await bulkMutate('move', [row.id], route, { cwd: '/var' })).done, [row.id]); return db => assert.equal(db[row.id].cwd, '/var') },
      archive: async row => { assert.deepEqual((await bulkMutate('archive', [row.id], route)).done, [row.id]); return db => assert.equal(db[row.id].archived, 1) }
    }
    for (const [source, create] of Object.entries(make)) {
      const id = await create()
      // Newer empty runs push a closed chat out of the 500 rows of the stored list.
      if (source === 'behind the window') await shared.call('__seed__', { sessions: emptyChats(520, -99000) })
      const window = []
      for (let cursor, page = 0; page < 3 && (page === 0 || cursor); page += 1) {
        const answer = await shared.call('session.list', { scope: 'stored', picker: true, limit: page < 2 ? 200 : 100, ...(cursor ? { cursor } : {}) })
        window.push(...answer.sessions.map(row => row.id))
        cursor = answer.next_cursor
      }
      assert.equal(window.includes(id), source === 'closed', `control: ${source}`)
      for (const [name, act] of Object.entries(actions)) {
        invalidateRoute(route)
        delete host.lastNotificationError
        const row = (await renderTimeline()).rows.find(r => r.id === id)
        assert.ok(row, `${source}: the chat shows before ${name}`)
        const check = await act(row)
        check?.(await stored())
        if (source !== 'open' && name === 'open') await shared.call('__close__', { session_id: id })
      }
      invalidateRoute(route)
      assert.equal((await renderTimeline()).ids.includes(id), false, `${source}: an archived chat leaves the Timeline`)
    }
  } finally {
    leaveDesktop()
    await shared.stop()
  }
})

test('more than 500 empty sessions do not push old chats out of the Timeline, with and without the server half (real shared gateway)', { skip: sharedSkip }, async () => {
  for (const serverHalf of [true, false]) {
    const shared = await startCanonicalGateway({ serverHalf })
    try {
      await useShared(shared)
      await shared.call('__seed__', { sessions: [{ id: 'recent', title: 'Recent', at: 5 }, ...emptyChats(620, 100), ...OLD,
        { id: 'root', title: 'Long', at: 910000, compressed: true }, { id: 'tip', at: 905000, parent: 'root' },
        { id: 'telegram-1', source: 'telegram', at: 920000 }] })
      const { id: open } = await shared.call('__chat__', { text: 'open now' })
      const window = await shared.call('session.list', { scope: 'stored', picker: true, limit: 200 })
      assert.equal(window.sessions.filter(row => row.message_count > 0).length, 1, 'control: empty sessions fill the stored list')
      const sent = []
      const request = await desktopOn(shared)
      setRouteMockHandler((method, params) => { sent.push([method, params.scope ?? null]); return request(method, params) })

      const shown = await renderTimeline()
      // Without the server half, Desktop's page of 500 rows is full of empty sessions. The further pages of the stored
      // list hold the old chats, but never the messaging chat, because this gateway does not list it.
      assert.deepEqual(shown.ids, [open, 'recent', 'old-1', 'old-2', 'tip', ...(serverHalf ? ['telegram-1'] : [])], `server half: ${serverHalf}`)
      assert.equal(shown.note, null)
      const first = sent.length
      assert.deepEqual([count(sent.map(String), 'session.list,live'), first], [1, serverHalf ? 4 : 5], 'the requests of one refresh')
      await renderTimeline()
      assert.equal(sent.length - first, 4, 'the next refresh asks for no further page')
      assert.ok(sent.every(([method]) => method === 'session.list'), 'no call for each row')
    } finally {
      leaveDesktop()
      await shared.stop()
    }
  }
})

test('standalone gateway: old chats behind empty runs show, once each, in order of activity, and at no Nous request (real gateway)', { skip }, async () => {
  const own = await startGateway()
  try {
    const sent = []
    useDesktop(
      (method, params) => { sent.push(Object.keys(params)); return own.call(method, params) },
      async () => ({ sessions: (await own.call('__recent__', { order: 'created' })).rows }),
      path => (path.startsWith('/sessions/recent') ? own.call('__server_half__', { limit: 500 }) : Promise.reject(new Error('404')))
    )
    await own.call('__seed_old__', { sessions: [{ id: 'recent', title: 'Recent', at: 50 }, { id: 'open', title: 'Open', at: 60 }, ...emptyRuns(620), ...OLD,
      { id: 'root', title: 'Long', at: 910000, compressed: true }, { id: 'tip', at: 905000, parent: 'root' }] })
    await own.call('session.resume', { session_id: 'open', lazy: true })
    const plain = (await own.call('session.list', { limit: 500 })).sessions
    assert.equal(plain.some(row => row.id === 'old-1'), false, 'control: empty runs push the old chats out')
    const before = await own.portalCalls()
    const shown = await renderTimeline()
    assert.deepEqual(shown.ids, ['recent', 'open', 'old-1', 'old-2', 'tip'])
    assert.equal(shown.note, null)
    assert.deepEqual(sent, [['scope', 'picker', 'limit'], ['limit']], 'no request that this gateway refuses is added')
    assert.equal(await own.portalCalls(), before)
  } finally {
    leaveDesktop()
    await own.stop()
  }
})

// ── Row and bulk actions on a shared gateway ───────────
test('every row and bulk action from All agents, Projects and Timeline, on a plain, a compacted, a reset, a messaging and an API chat, open, closed and at work (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  try {
    assert.deepEqual(await actionMatrix(nav, shared), expectedMatrix())
  } finally {
    await shared.stop()
  }
})

test('Rename and Archive (row and bulk) of a chat that only another client has open (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  const other = (method, params) => shared.call('__other__', { method, params })
  try {
    for (const action of ['rename', 'archive', 'bulk archive']) {
      await useShared(shared) // a Desktop that has resumed no chat
      const { session_id: id } = await other('session.create', { request_id: action, source: 'cli', cwd: shared.home })
      await other('prompt.submit', { session_id: id, submission_id: action, text: 'dummy' })
      const held = async () => (await other('session.active_list', {})).sessions.find(row => row.id === id)
      for (let i = 0; i < 200 && !((await shared.call('__rows__'))[id]?.messages >= 2 && (await held())?.status === 'idle'); i += 1) await new Promise(resolve => setTimeout(resolve, 50))
      assert.equal((await held())?.status, 'idle', 'control: the other client has it open')
      if (action === 'rename') await renameSession({ id }, route, 'Renamed here')
      if (action === 'archive') { delete host.lastNotification; await archiveSession(id, route); assert.equal(host.lastNotification?.message, 'Session archived') }
      if (action === 'bulk archive') assert.deepEqual((await bulkMutate('archive', [id], route)).done, [id])
      const row = (await shared.call('__rows__'))[id]
      assert.deepEqual(action === 'rename' ? row.title : row.archived, action === 'rename' ? 'Renamed here' : 1)
      assert.ok(await held(), 'and it is still open there')
    }
  } finally {
    leaveDesktop()
    await shared.stop()
  }
})

test('K1 an archived chat that was reset stays out of All agents, Projects and Timeline, also after a reload, and Desktop can bring it back (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  try {
    await useShared(shared)
    // The ticket of this gateway is for one profile, and it is the only one, so "all" is that one.
    host.listPersistedSessions = () => shared.call('__http__', { path: `${DESKTOP_READ}default` })
    const reset = async id => {
      const held = await shared.call('session.resume', { session_id: id })
      const done = await shared.call('session.mutate', { session_id: id, request_id: `r-${held.revision}-${id}`, expected_revision: held.revision, expected_generation: held.execution_generation, operation: 'reset', payload: {} })
      await shared.call('__turn__', { session_id: id, text: 'after the reset' })
      return done.target_session_id
    }
    const views = async ids => {
      // As after a reload of Desktop: nothing is kept.
      resetSessionListWire()
      nav.refreshAllRecent()
      invalidateRoute(route)
      await new Promise(resolve => setTimeout(resolve, 5))
      const has = rows => rows.filter(row => ids.includes(row.id)).length
      return [has((await fetchAllRecent([route])).rows.map(r => r.session)), has((await host.request('projects.tree', { preview_limit: 100 })).projects.flatMap(p => p.previewSessions || [])), has((await sessionListQuery(route).queryFn()).sessions)]
    }
    const realNow = Date.now
    for (const state of ['open', 'closed']) for (const when of ['before the row was drawn', 'after it', 'after it, in the Timeline']) {
      const { id } = await shared.call('__chat__', { text: 'dummy', turns: 1 })
      const ids = [id, await reset(id)]
      if (when === 'before the row was drawn') ids.push(await reset(id))
      const row = when.endsWith('Timeline') ? { id, message_count: 2 } : { id: ids.at(-1), message_count: 2, _lineage_ids: [...ids] }
      if (when !== 'before the row was drawn') ids.push(await reset(id))
      if (state === 'closed') await shared.call('__close__', { session_id: id })
      const name = `${state}, reset ${when}`
      assert.deepEqual(await views(ids), [1, 1, 1], `control: ${name}`)
      SessionRow({ session: row, route })
      delete host.lastNotification
      await archiveSession(row.id, route)
      assert.equal(host.lastNotification?.message, 'Session archived', host.lastNotificationError?.err?.message)
      // Later than the time for which Navigator itself keeps the row out.
      Date.now = () => realNow() + 61_000
      try { assert.deepEqual(await views(ids), [0, 0, 0], name) } finally { Date.now = realNow }
      const db = await shared.call('__rows__')
      assert.equal(ids.every(key => db[key]?.messages > 0), true, 'nothing is deleted')
      // Desktop's Archived chats: it restores the part that its list shows.
      const [archived] = (await shared.call('__http__', { path: DESKTOP_READ.replace('exclude', 'only') + 'default' })).sessions.filter(r => ids.includes(r.id))
      assert.equal(archived.id, ids.at(-1))
      await shared.call('session.mutate', { session_id: archived.id, request_id: `u-${archived.id}`, expected_revision: archived.runtime_revision, operation: 'sidebar', payload: { archived: false } })
      Date.now = () => realNow() + 61_000
      try { assert.deepEqual(await views(ids), [1, 1, 1], `${name}: restored`) } finally { Date.now = realNow }
    }
  } finally {
    leaveDesktop()
    await shared.stop()
  }
})

test('K1 Archive of a compacted and of a reset chat: no false "failed"; when the second flag fails, an error shows, the chat stays in the lists, and a second Archive takes it out (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  try {
    await useShared(shared)
    host.listPersistedSessions = () => shared.call('__http__', { path: `${DESKTOP_READ}default` })
    const change = async (id, operation) => {
      const held = await shared.call('session.resume', { session_id: id })
      await shared.call('session.mutate', { session_id: id, request_id: `${operation}-${id}`, expected_revision: held.revision, expected_generation: held.execution_generation, operation, payload: {} })
      const rows = await shared.call('__rows__')
      return Object.keys(rows).find(key => rows[key].parent === id)
    }
    const inLists = async ids => {
      resetSessionListWire()
      nav.refreshAllRecent()
      invalidateRoute(route)
      await new Promise(resolve => setTimeout(resolve, 5))
      const has = rows => rows.some(row => ids.includes(row.id))
      return [has((await fetchAllRecent([route])).rows.map(r => r.session)), has((await sessionListQuery(route).queryFn()).sessions)]
    }
    const request = await desktopOn(shared)
    const said = async run => { delete host.lastNotification; delete host.lastNotificationError; await run(); return host.lastNotificationError?.err?.message ?? host.lastNotification?.message }
    const realNow = Date.now
    for (const kind of ['compress', 'reset']) for (const state of ['open', 'closed']) for (const fails of kind === 'reset' ? ['no', 'before Hermes', 'after Hermes'] : ['no']) {
      const { id } = await shared.call('__chat__', { text: 'a long chat '.repeat(40), turns: 4 })
      const tip = await change(id, kind)
      assert.ok(tip, `control: ${kind} gives a second id`)
      if (kind === 'reset') await shared.call('__turn__', { session_id: id, text: 'after the reset' })
      if (state === 'closed') await shared.call('__close__', { session_id: id })
      const name = `${kind}, ${state}, fails: ${fails}`
      const row = { id: tip, message_count: 4, _lineage_ids: [id, tip] }
      SessionRow({ session: row, route })
      let sent = 0
      let broken = fails !== 'no'
      setRouteMockHandler(async (method, params) => {
        if (method === 'session.mutate') {
          sent += 1
          if (broken && fails === 'before Hermes') throw new Error('the connection is gone')
          const answer = await request(method, params)
          if (broken) throw new Error('the connection is gone')
          return answer
        }
        return request(method, params)
      })
      assert.deepEqual(await inLists([id, tip]), [true, true], `control: ${name}`)
      if (broken) {
        assert.equal(await said(() => archiveSession(tip, route)), 'the connection is gone', name)
        assert.ok(sent, 'control')
        if (fails === 'before Hermes') assert.equal((await inLists([id, tip]))[0], true, `${name}: the user can try again`)
        broken = false
      }
      assert.equal(await said(() => archiveSession(tip, route)), 'Session archived', name)
      if (kind === 'compress') assert.equal(sent, 0, 'one flag covers a compaction, so there is no second request')
      Date.now = () => realNow() + 61_000
      try { assert.deepEqual(await inLists([id, tip]), [false, false], name) } finally { Date.now = realNow }
    }
  } finally {
    leaveDesktop()
    await shared.stop()
  }
})

test('a turn that starts after the running check: Hermes refuses the Delete, the chat stays, and the user reads why (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  try {
    await useShared(shared)
    const { id } = await shared.call('__chat__', { text: 'a long chat '.repeat(40), turns: 4 })
    const held = await shared.call('session.resume', { session_id: id })
    await shared.call('session.mutate', { session_id: id, request_id: 'c-1', expected_revision: held.revision, expected_generation: held.execution_generation, operation: 'compress', payload: {} })
    const before = await shared.call('__rows__')
    const tip = Object.keys(before).find(key => before[key].parent === id)
    const row = { id: tip, title: 'Compacted', message_count: 4, _lineage_ids: [id, tip] }
    const request = await desktopOn(shared)
    const sent = []
    let late = true
    setRouteMockHandler(async (method, params) => {
      sent.push(method)
      if (method === 'session.resume' && late) {
        late = false
        await shared.call('__start__', { session_id: id, text: 'delete the dummy' })
        while ((await shared.call('session.active_list')).sessions.find(r => r.id === id)?.status !== 'waiting') await new Promise(resolve => setTimeout(resolve, 50))
      }
      return request(method, params)
    })
    const slots = []
    const render = () => walkTree(renderWith(slots, () => SessionRow({ session: row, route })))
    const remove = async () => {
      render().find(n => n.type === 'ContextMenuItem' && n.props.variant === 'destructive').props.onSelect()
      await render().find(n => n.type === 'ConfirmDialog').props.onConfirm()
    }
    await remove()
    assert.equal(sent.at(-1), 'session.mutate', 'control: the running check let it pass')
    assert.equal(host.lastNotificationError.err.message, AT_WORK)
    assert.deepEqual(Object.keys(await shared.call('__rows__')).sort(), Object.keys(before).sort(), 'every segment is still there')
    sent.length = 0
    await remove()
    assert.deepEqual(sent, ['session.active_list'], 'now the running check stops it')
    assert.match(host.lastNotification.message, /still at work/)
  } finally {
    leaveDesktop()
    await shared.stop()
  }
})

test('subagents of a compacted chat show on its row in each view (real shared gateway)', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway()
  try {
    await useShared(shared)
    const { id } = await shared.call('__chat__', { text: 'a long chat '.repeat(40), turns: 4 })
    const held = await shared.call('session.resume', { session_id: id })
    await shared.call('session.mutate', { session_id: id, request_id: 'c-1', expected_revision: held.revision, expected_generation: held.execution_generation, operation: 'compress', payload: {} })
    const db = await shared.call('__rows__')
    const tip = Object.keys(db).find(key => db[key].parent === id)
    const timeline = (await sessionListQuery(route).queryFn()).sessions.find(row => row.id === id)
    const projects = (await host.request('projects.tree', { preview_limit: 100 })).projects.flatMap(p => p.previewSessions || []).find(row => row.id === tip)
    const all = (await host.listPersistedSessions(null, { profile: 'default' })).sessions.find(row => row.id === tip)
    await shared.call('__start__', { session_id: id, text: 'start a helper' })
    let live
    for (let i = 0; i < 200 && !live?.counts.subagents; i += 1) {
      await new Promise(resolve => setTimeout(resolve, 50))
      live = await fetchLiveActivity(route)
    }
    assert.deepEqual([timeline, projects, all].map(row => liveStatusForRow(live, route, row)?.subagents), [1, 1, 1])
  } finally {
    leaveDesktop()
    await shared.stop()
  }
})
