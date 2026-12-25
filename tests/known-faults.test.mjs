// The known faults of 3.0.0 (case ids K1 and so on).
// The gateways here have the rules that the real ones showed; the real ones are in live-backend.test.mjs.
import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { renderWith } from './react-stub.mjs'
import { EMPTY, fakeGateway, find, legacy, local, machineB, menuItem, settle } from './action-fixtures.mjs'

const refusal = (reason, data = {}) => Object.assign(new Error(reason), { data: { reason, ...data } })

const { notify, notifyError } = host
beforeEach(() => {
  Object.assign(host, { notify, notifyError })
  resetRouteMocks()
  delete host.listPersistedSessions
  nav.setPluginContext({})
  nav.selectionAtom.set(EMPTY)
  host.state.busyBySession.set({})
})

// ── K1: Archive of a chat that was reset, on a shared gateway ────────────────────────────────

let serial = 0
/** A chat with `resets` resets: a flag covers one part only, and the lists show the newest part. */
function resetChat(resets = 1) {
  serial += 1
  const ids = [`local-k${serial}`, ...Array.from({ length: resets }, (_, i) => `part-k${serial}-${i + 1}`)]
  const row = { id: ids.at(-1), title: `Chat ${serial}`, message_count: 2, profile: 'default', last_active: 50 + serial, ...(resets ? { _lineage_ids: ids } : {}) }
  return { ids, first: ids[0], newest: ids.at(-1), row, timeline: { ...row, id: ids[0] } }
}

function sharedGateway(chats, { refuse = {}, revision = 5, list } = {}) {
  const state = { calls: [], flags: new Set(), reads: 0 }
  const owner = id => chats.find(c => c.ids.includes(id))
  state.listed = () => chats.filter(c => !state.flags.has(c.newest)).map(c => c.row)
  host.listPersistedSessions = async (_route, { profile }) => { state.reads += 1; state.profile = profile; return list ? list(state) : { sessions: state.listed() } }
  setRouteMockHandler(async (method, params) => {
    state.calls.push([method, params])
    if (refuse[method]) throw refuse[method]
    if (method === 'session.active_list') return { sessions: [] }
    if (method === 'session.resume') return { session_id: owner(params.session_id).first, revision: 9 }
    if (method === 'session.archive') {
      if (owner(params.session_id).first !== params.session_id) throw new Error('Session revision unavailable; reopen the session before editing metadata')
      state.flags.add(params.session_id)
      return { session_id: params.session_id, operation: 'archive', archived: true, revision: 10, ok: true }
    }
    if (method === 'session.mutate') {
      assert.deepEqual([params.operation, params.payload], ['archive', { archived: true }])
      assert.ok(params.request_id)
      if (params.expected_revision !== revision) throw refusal('revision_conflict', { revision })
      state.flags.add(params.session_id)
      return { session_id: params.session_id, revision: revision + 1 }
    }
    return {}
  })
  return state
}
const archive = async (row, route = legacy) => { menuItem(row, route, 'Archive').props.onSelect(); await settle() }

test('K1a row and bulk Archive of a reset chat take it out of the lists, from a row of each view', async () => {
  for (const route of [legacy, local, machineB]) for (const resets of [1, 2]) for (const view of ['row', 'timeline']) {
    const [a, b] = [resetChat(resets), resetChat(resets)]
    const gw = sharedGateway([a, b])
    await archive(a[view], route)
    assert.equal(host.lastNotification?.message, 'Session archived')
    menuItem(b[view], route, 'Archive') // draws the row
    assert.deepEqual((await nav.bulkMutate('archive', [b[view].id], route)).done, [b[view].id])
    assert.deepEqual(gw.listed(), [], `${view}, ${resets} reset(s)`)
    assert.deepEqual([...gw.flags], [a.first, a.newest, b.first, b.newest], 'the first part leaves the list of open chats, the newest one all others')
    assert.equal(gw.profile, route.profile)
  }
})

test('K1c the chat was reset after the row was drawn: the list of Hermes says which part it shows', async () => {
  for (const known of ['one id', 'an older part']) {
    const c = resetChat(2)
    const gw = sharedGateway([c])
    await archive(known === 'one id' ? { ...c.row, id: c.first, _lineage_ids: undefined } : { ...c.row, id: c.ids[1], _lineage_ids: c.ids.slice(0, 2) })
    assert.deepEqual(gw.listed(), [], known)
    assert.equal(host.lastNotification?.message, 'Session archived')
    // A read of All agents that started before the Archive does not bring it back.
    const { rows } = await nav.fetchAllRecent([legacy], { listPersistedSessions: async () => ({ sessions: [c.row] }) }, {})
    assert.deepEqual(rows, [])
  }
})

test('K1d the flag of the newest part is refused: the user reads an error and not "archived"', async () => {
  const c = resetChat()
  const gw = sharedGateway([c], { refuse: { 'session.mutate': new Error('disk is full') } })
  nav.selectionAtom.set(nav.addToSelection(EMPTY, legacy, [c.newest]))
  await archive(c.row)
  assert.equal(host.lastNotification, undefined)
  assert.equal(host.lastNotificationError.err.message, 'disk is full')
  const outcome = await nav.bulkMutate('archive', [c.newest], legacy)
  assert.deepEqual([outcome.done, outcome.failed.length], [[], 1])
  assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), legacy), [c.newest], 'it stays ticked')
  assert.equal(gw.listed().length, 1)
})

test('K1e without a full answer of the list, the ids of the row that was drawn last decide', async () => {
  const lists = { fails: () => { throw new Error('timeout') }, 'is full': () => ({ sessions: Array.from({ length: 500 }, (_, i) => ({ id: `x${i}`, profile: 'default', message_count: 1 })) }) }
  for (const [name, list] of Object.entries(lists)) for (const view of ['row', 'timeline']) {
    const c = resetChat(2)
    const gw = sharedGateway([c], { list })
    await archive(c[view])
    assert.deepEqual([...gw.flags], [c.first, c.newest], `the list ${name}, ${view}`)
  }
})

test('K1f a chat that Hermes has split in two: the Archive of one part leaves the other one', async () => {
  const c = resetChat()
  const [old, head] = [{ ...c.row, id: c.first, _lineage_ids: undefined }, { ...c.row, _lineage_ids: undefined }]
  const parts = [{ ids: [c.first], first: c.first, newest: c.first, row: old }, { ids: [c.newest], first: c.newest, newest: c.newest, row: head }]
  menuItem(c.row, legacy, 'Archive') // the row was drawn once when it was still one chat
  for (const [part, list] of [[parts[0], undefined], [parts[1], undefined], [parts[0], () => { throw new Error('timeout') }]]) {
    const gw = sharedGateway(parts, { list })
    await archive(part.row)
    assert.deepEqual([...gw.flags], [part.first])
  }
})

test('K1e the Archive asks the server half of the agent in focus, and of another agent only within the limit of All agents', async () => {
  const full = Array.from({ length: 500 }, (_, i) => ({ id: `x${i}`, profile: 'default', message_count: 1 }))
  for (const limitReached of [false, true]) {
    const asked = []
    const c = resetChat()
    nav.setPluginContext({ rest: async path => { asked.push(new URL(path, 'http://x').searchParams.get('profile')); return { sessions: asked.at(-1) === 'default' ? [c.row] : [], total: 1 } } })
    host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'writer' })
    try {
      if (limitReached) {
        const others = Array.from({ length: 9 }, (_, i) => ({ ...local, profile: `other${i}`, targetProfile: `other${i}` }))
        await nav.fetchAllRecent([...others, local], { listPersistedSessions: async (_route, { profile }) => ({ sessions: full.map(row => ({ ...row, profile: profile === 'all' ? 'default' : profile })) }) })
        assert.equal(asked.filter(name => name?.startsWith('other')).length, 9, 'control')
      }
      asked.length = 0
      const gw = sharedGateway([c], { list: () => ({ sessions: full }) })
      await archive(c.row, local)
      assert.deepEqual([asked, [...gw.flags]], [limitReached ? [] : ['default'], [c.first, c.newest]])
      host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
      const d = resetChat()
      sharedGateway([d], { list: () => ({ sessions: full }) })
      asked.length = 0
      await archive(d.row, local)
      assert.deepEqual(asked, ['default'], 'its process runs already')
    } finally {
      host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
    }
  }
})

test('K1g K1h a plain chat gets no second archive; one read for the whole batch; a standalone gateway gets no read', async () => {
  const chats = [resetChat(0), resetChat(0), resetChat(1), resetChat(1)]
  const gw = sharedGateway(chats)
  for (const c of chats) menuItem(c.row, legacy, 'Archive')
  await nav.bulkMutate('archive', chats.map(c => c.newest), legacy)
  assert.deepEqual([gw.listed(), gw.reads], [[], 1])
  assert.deepEqual([...new Set(gw.calls.filter(([m]) => m === 'session.mutate').map(([, p]) => p.session_id))], [chats[2].newest, chats[3].newest])

  let reads = 0
  const own = fakeGateway()
  host.listPersistedSessions = async () => { reads += 1; return { sessions: [] } }
  await archive({ ...resetChat(1).row })
  assert.deepEqual([own.calls.map(([method]) => method), reads], [['session.active_list', 'session.archive'], 0])
})

// ── K3: one standalone gateway, two profiles, the same chat id in both ───────────────────────

const homeAgent = { ...local, profile: 'default', targetProfile: 'default' }
const work = { ...local, profile: 'work', targetProfile: 'work' }

const WHOSE = ['session.archive', 'config.get', 'session.status']
/** A Hermes that does not say whose chat is open: up to 0.21.5 (the home of the gateway for each chat), and three failures. */
const SILENT = {
  '0.21.5': { archive: 'unknown method: session.archive', path: () => '~/.hermes' },
  'no path': { path: () => '' },
  'status fails': { path: () => { throw new Error('dummy failure') } },
  'no home': { display: undefined }
}

/**
 * The rules of the real one: the list of open chats has all profiles and names none, and the close of a chat clears
 * the live state of each open chat with that id (`cleared`). `says`: how it answers when asked whose chat is open.
 */
function twoProfiles({ open = {}, during = {}, refuse = {}, says = {} } = {}) {
  const homeOf = profile => (profile === 'default' ? '~/.hermes' : `~/.hermes/profiles/${profile}`)
  let clock = 10
  const live = new Map()
  const state = { calls: [], live, title: {}, cwd: {}, deleted: [], errors: [], cleared: [] }
  const start = (profile, key) => { clock += 1; live.set(`rt-${profile}`, { id: `rt-${profile}`, profile, session_key: key, status: 'idle', started_at: clock, last_active: clock }); return `rt-${profile}` }
  state.attach = (profile, key) => { const id = `rt-${profile}`; if (!live.has(id)) return start(profile, key); live.get(id).last_active = ++clock; return id }
  for (const [profile, key] of Object.entries(open)) start(profile, key)
  state.methods = () => state.calls.map(([method]) => method)
  host.notifyError = error => state.errors.push(error.message)
  host.notify = note => { state.note = note }
  setRouteMockHandler(async (method, params, extra) => {
    const profile = extra.route.profile
    state.calls.push([method, params.session_id])
    during[method]?.(state)
    if (refuse[method]) throw refuse[method]
    if (method === 'session.active_list') return { sessions: [...live.values()].map(({ profile: _hidden, ...row }) => ({ ...row })) }
    if (method === 'session.resume') return { session_id: state.attach(profile, params.session_id) }
    if (method === 'session.archive' && !params.session_id) throw new Error(says.archive ?? 'session_id required')
    if (method === 'config.get' && params.key === 'profile') return { display: 'display' in says ? says.display : homeOf(profile) }
    if (method === 'session.status') return { output: `Hermes TUI Status\n\nSession ID: same-id\nPath: ${(says.path ?? homeOf)(live.get(params.session_id).profile)}\nTitle: Same` }
    if (method === 'session.close') {
      const key = live.get(params.session_id)?.session_key
      const closed = live.delete(params.session_id)
      state.cleared.push(...[...live.values()].filter(row => row.session_key === key).map(row => row.profile))
      return { closed }
    }
    if (method === 'session.title') { state.title[live.get(params.session_id).profile] = params.title; return {} }
    if (method === 'session.history') return { messages: [{ role: 'user', text: `of ${live.get(params.session_id).profile}` }] }
    if (method === 'session.delete') {
      if ([...live.values()].some(row => row.session_key === params.session_id)) throw new Error('cannot delete an active session')
      state.deleted.push(profile)
    }
    if (method === 'session.workspace.move') for (const who of new Set([profile, ...[...live.values()].filter(row => row.session_key === params.session_key).map(row => row.profile)])) state.cwd[who] = params.cwd
    return {}
  })
  return state
}
const SAME = { id: 'same-id', title: 'Same', message_count: 2 }
const focusOn = async (owner, id, run) => {
  const prior = host.state.focusedSessionOwner.get()
  host.state.focusedSessionOwner.set(owner)
  host.state.focusedStoredSessionId.set(id)
  try { await run() } finally { host.state.focusedSessionOwner.set(prior); host.state.focusedStoredSessionId.set('') }
}

const opened = profiles => Object.fromEntries(profiles.map(profile => [profile, 'same-id']))
const runtimes = profiles => profiles.map(profile => `rt-${profile}`).sort()

test('K3a Rename and Export reach the chat of the row when it is open or none is, also on a Hermes that does not say whose chat is open', async () => {
  for (const [name, says] of Object.entries({ now: {}, ...SILENT })) {
    for (const [route, open] of [[homeAgent, ['work', 'default']], [homeAgent, ['default', 'work']], [work, ['default', 'work']], [homeAgent, ['default']], [work, ['work']], [work, []]]) {
      const gw = twoProfiles({ open: opened(open), says })
      await nav.renameSession(SAME, route, 'New name')
      const label = `${name}: ${route.profile}, open: ${open}`
      assert.deepEqual(gw.title, { [route.profile]: 'New name' }, label)
      assert.deepEqual((await nav.fetchSessionMessages(SAME, route)).map(m => m.text), [`of ${route.profile}`])
      assert.deepEqual([[...gw.live.keys()].sort(), gw.cleared], [runtimes(open), []], `${label}: the same chats are open as before`)
      if (name === 'now' && open.length) assert.equal(gw.methods().includes('session.resume'), false, label)
    }
  }
})

test('K3b only the double is open: Rename and Export say why, and nothing is opened, closed or changed', async () => {
  for (const [route, open] of [[homeAgent, 'work'], [work, 'default']]) {
    const gw = twoProfiles({ open: opened([open]) })
    await assert.rejects(nav.renameSession(SAME, route, 'New name'), /^Error: This chat was not renamed: .*open in another profile/)
    await assert.rejects(nav.fetchSessionMessages(SAME, route), /^Error: This chat was not exported: .*open in another profile/)
    assert.deepEqual(gw.methods(), ['session.active_list', ...WHOSE, 'session.active_list', ...WHOSE])
  }
})

test('K3c a Hermes that does not say whose chat is open: only the double is open, so nothing changes, and the chat opened to compare closes at once', async () => {
  for (const [name, says] of Object.entries(SILENT)) for (const focus of ['', 'same-id']) {
    await focusOn({ connectionId: 'local', profile: 'work' }, focus, async () => {
      const gw = twoProfiles({ open: opened(['work']), says })
      await assert.rejects(nav.renameSession(SAME, homeAgent, 'New name'), /not renamed.*open in another profile/)
      assert.deepEqual([gw.title, [...gw.live.keys()], gw.methods().slice(-2)], [{}, ['rt-work'], ['session.resume', 'session.close']], name)
    })
  }
  const gw = twoProfiles({ open: opened(['work']), says: SILENT['0.21.5'], refuse: { 'session.close': new Error('timed out') } })
  await assert.rejects(nav.renameSession(SAME, homeAgent, 'New name'), /could not close.*without asking.*Close both chats/)
  assert.deepEqual(gw.title, {})
})

test('K3d row and bulk Delete do not close the chat of the other profile, and say why nothing is deleted', async () => {
  const navigate = host.navigate
  const went = []
  host.navigate = path => went.push(path)
  try {
    for (const open of [['work'], ['work', 'default'], ['default', 'work']]) for (const bulk of [false, true]) {
      const gw = twoProfiles({ open: opened(open) })
      await focusOn({ connectionId: 'local', profile: 'default' }, 'same-id', async () => {
        if (bulk) gw.errors.push(...(await nav.bulkMutate('delete', ['same-id'], homeAgent)).failed.map(f => f.error.message))
        else {
          const slots = []
          const render = () => renderWith(slots, () => nav.SessionRow({ session: SAME, route: homeAgent }))
          find(render(), n => n.type === 'ContextMenuItem' && n.props.variant === 'destructive')[0].props.onSelect()
          await find(render(), n => n.type === 'ConfirmDialog')[0].props.onConfirm()
        }
      })
      assert.deepEqual([[...gw.live.keys()].sort(), gw.cleared, gw.deleted], [runtimes(open), [], []], `open: ${open}`)
      assert.equal(gw.methods().some(method => ['session.resume', 'session.close', 'session.delete'].includes(method)), false)
      assert.match(gw.errors.join(), /not deleted.*open in another profile/)
    }
    assert.deepEqual(went, [], 'the window does not leave a chat that is not deleted')
  } finally {
    host.navigate = navigate
  }
  for (const [name, says] of Object.entries({ now: {}, ...SILENT })) {
    const alone = twoProfiles({ open: opened(['default']), says })
    assert.deepEqual((await nav.bulkMutate('delete', ['same-id'], homeAgent)).done, ['same-id'])
    assert.deepEqual([alone.deleted, alone.methods()], [['default'], ['session.active_list', 'session.active_list', ...WHOSE, ...(name === 'now' ? [] : ['session.resume']), 'session.close', 'session.delete']], name)
  }
})

test('K3e row and bulk Move leave the chat of the other profile where it is, and say why', async () => {
  const project = { id: 'p', label: 'Dummy', path: '/dummy/b' }
  const move = async bulk => {
    if (bulk) return (await nav.bulkMutate('move', ['same-id'], homeAgent, { cwd: '/dummy/b' })).failed.map(f => f.error.message).join()
    find(nav.SessionRow({ session: SAME, allProjects: [project], route: homeAgent }), n => n.type === 'ContextMenuItem' && n.props.children === 'Dummy')[0].props.onSelect()
    await settle()
    return ''
  }
  for (const bulk of [false, true]) {
    for (const open of [['work'], ['default', 'work']]) {
      const gw = twoProfiles({ open: opened(open) })
      const said = await move(bulk) || gw.errors.join()
      assert.deepEqual([gw.cwd, gw.cleared], [{}, []], `open: ${open}`)
      assert.match(said, /not moved.*open in another profile/)
      assert.deepEqual([...gw.live.keys()].sort(), runtimes(open))
      assert.equal(gw.methods().some(method => ['session.resume', 'session.close'].includes(method)), false)
    }
    for (const open of [{}, { default: 'same-id' }, { work: 'other' }]) {
      const gw = twoProfiles({ open })
      await move(bulk)
      assert.deepEqual([gw.cwd, gw.errors], [{ default: '/dummy/b' }, []])
      assert.equal(gw.live.size, Object.keys(open).length)
    }
  }
})

// ── K5: the connection of another agent stays open for the whole action ──────────────────────

test('K5 Rename and Export hold the connection of the agent until the borrowed chat is closed', async () => {
  try {
    for (const work of [() => nav.renameSession(SAME, machineB, 'New name'), () => nav.fetchSessionMessages(SAME, machineB)]) for (const fails of [false, true]) {
      const log = []
      host.retainProfile = async route => { log.push(`hold ${route.connectionId}`); return () => log.push('let go') }
      twoProfiles({ refuse: fails ? { 'session.title': new Error('no'), 'session.history': new Error('no') } : {}, during: new Proxy({}, { get: (_, method) => () => log.push(method) }) })
      await work().catch(error => assert.ok(fails, error))
      assert.deepEqual([log[0], log.at(-2), log.at(-1)], ['hold machine-b', 'session.close', 'let go'])
      assert.equal(log.filter(entry => entry === 'let go').length, 1)
    }
    host.retainProfile = undefined
    const old = twoProfiles()
    await nav.renameSession(SAME, machineB, 'New name')
    assert.deepEqual(old.title, { work: 'New name' }, 'an older Desktop has no such function')
  } finally {
    delete host.retainProfile
  }
})
