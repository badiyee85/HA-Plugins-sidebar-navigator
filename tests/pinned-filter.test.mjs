// Pinned-only filter and row pinning in Navigator (All agents view).
//
// Contract:
// - The Chats bar exposes a Pinned toggle whether or not Decisions is connected.
// - Turning Pinned on persists in ctx.storage and filters All agents to pinned
//   chats across every profile and machine (composing with search, #tag, Asked me).
// - Backend `session.pinned` is authoritative on the active route (unpinning in
//   Desktop's stock sidebar drops a stale local pin), while non-active routes
//   still support Navigator-local pins and refuse silent no-op unpins of
//   server-pinned chats.
import assert from 'node:assert/strict'
import test from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, queryClient, resetRouteMocks, setQueryMock } from '@hermes/plugin-sdk'
import { hookSequence, storeReadsWithoutStore } from './hook-counter.mjs'
import { renderWith, setEffectRunner } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ')

function fakeStorage() {
  const backing = new Map()
  return {
    backing,
    get: (k, fallback) => (backing.has(k) ? JSON.parse(backing.get(k)) : fallback),
    set: (k, v) => { backing.set(k, JSON.stringify(v)) },
    remove: k => { backing.delete(k) }
  }
}

const activeRoute = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const otherProfile = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'writer', targetProfile: 'writer' }
const remoteRoute = { connectionId: 'server', mode: 'remote', profile: 'editor', targetProfile: 'editor' }

function resetPinnedState(storage = fakeStorage()) {
  nav.setPluginStorage(storage)
  nav.clearPendingPins?.()
  nav.setPinnedOnly?.(false)
  nav.queryAtom.set('')
  nav.navTabAtom.set('chats')
  nav.askedOnlyAtom.set(false)
  // preview.7: the Chats tab has v1's three views again; Pinned filters the All agents view.
  nav.viewAtom.set('all')
  return storage
}

function topMenu(row) {
  const content = walk(row).find(n => n.type === 'ContextMenuContent')
  return [content.props.children].flat(Infinity).filter(n => n && typeof n === 'object')
}
const entryText = n => (n.type === 'ContextMenuSub' ? textOf(walk(n).find(c => c.type === 'ContextMenuSubTrigger')) : textOf(n)).trim()

test('NavigatorShell renders a Pinned toggle in the Chats bar even without Decisions, and toggles pinnedOnly', () => {
  const storage = resetPinnedState()
  host.listPersistedSessions = host.listPersistedSessions || (async () => ({ sessions: [] }))
  setQueryMock(() => ({ status: 'pending', data: null }))
  try {
    const before = walk(nav.NavigatorShell({}))
    const pinBtn = before.find(n => n.type === 'button' && /\bPinned\b/.test(textOf(n)))
    assert.ok(pinBtn, 'Pinned toggle button is rendered in the Chats bar without Decisions')
    assert.equal(pinBtn.props['aria-pressed'], false)

    const browserBefore = before.find(n => n.type === nav.AllRecentBrowser)
    assert.equal(browserBefore?.props?.pinnedOnly, false)

    pinBtn.props.onClick()
    assert.equal(nav.pinnedOnlyAtom?.get(), true)
    assert.equal(storage.get('ui.pinnedOnly', false), true, 'persisted to ctx.storage')

    const after = walk(nav.NavigatorShell({}))
    const pinBtnAfter = after.find(n => n.type === 'button' && /\bPinned\b/.test(textOf(n)))
    assert.equal(pinBtnAfter.props['aria-pressed'], true)
    const browserAfter = after.find(n => n.type === nav.AllRecentBrowser)
    assert.equal(browserAfter?.props?.pinnedOnly, true)

    pinBtnAfter.props.onClick()
    assert.equal(nav.pinnedOnlyAtom?.get(), false)
    assert.equal(storage.backing.has('ui.pinnedOnly'), false, 'turning off removes the stored key')
  } finally {
    setQueryMock(null)
    resetPinnedState()
  }
})

test('pinnedOnly hydrates from ctx.storage on register/setPluginStorage and rejects corrupt stored values', () => {
  const storage = fakeStorage()
  storage.set('ui.pinnedOnly', true)
  nav.setPluginStorage(storage)
  assert.equal(nav.pinnedOnlyAtom?.get(), true, 'true hydrates on startup')

  const bad = fakeStorage()
  bad.set('ui.pinnedOnly', 'yes')
  nav.setPluginStorage(bad)
  assert.equal(nav.pinnedOnlyAtom?.get(), false, 'non-boolean value defaults safely to false')

  resetPinnedState()
})

test('AllRecentBrowser with pinnedOnly filters to pinned chats across all agents and composes with search, #tag, and askedOnly', async () => {
  const storage = resetPinnedState()
  const rows = [
    { session: { id: 'p-default', title: 'Alpha Main', profile: 'default', pinned: true, last_active: 400, message_count: 5 }, route: activeRoute },
    { session: { id: 'u-default', title: 'Alpha Noise', profile: 'default', pinned: false, last_active: 500, message_count: 5 }, route: activeRoute },
    { session: { id: 'p-writer', title: 'Writer Lesson', profile: 'writer', pinned: true, last_active: 300, message_count: 5 }, route: otherProfile },
    { session: { id: 'n-editor', title: 'Editor Draft', profile: 'editor', pinned: false, last_active: 200, message_count: 5 }, route: remoteRoute }
  ]
  // Pin n-editor locally in Navigator (non-active remote route)
  nav.addSessionTag('p-default', 'focus', activeRoute)
  nav.addSessionTag('p-writer', 'focus', otherProfile)

  setQueryMock(() => ({ status: 'success', data: { rows, errors: [], capped: [], unroutable: 0 } }))
  try {
    await nav.toggleSessionPin('n-editor', false, remoteRoute)

    const allTree = nav.AllRecentBrowser({ routes: [activeRoute, otherProfile, remoteRoute], pinnedOnly: false })
    const allIds = walk(allTree).filter(n => n.type === nav.SessionRow).map(n => n.props.session.id)
    assert.deepEqual(allIds, ['p-default', 'u-default', 'p-writer', 'n-editor'])
    assert.match(textOf(allTree), /4 recent chats · all agents/)

    const pinnedTree = nav.AllRecentBrowser({ routes: [activeRoute, otherProfile, remoteRoute], pinnedOnly: true })
    const pinnedIds = walk(pinnedTree).filter(n => n.type === nav.SessionRow).map(n => n.props.session.id)
    assert.deepEqual(pinnedIds, ['p-default', 'p-writer', 'n-editor'], 'keeps server-pinned and Navigator-pinned across all agents')
    assert.match(textOf(pinnedTree), /3 pinned chats · all agents/)

    // Compose with #tag filter
    nav.queryAtom.set('#focus')
    const taggedPinned = nav.AllRecentBrowser({ routes: [activeRoute, otherProfile, remoteRoute], pinnedOnly: true })
    assert.deepEqual(
      walk(taggedPinned).filter(n => n.type === nav.SessionRow).map(n => n.props.session.id),
      ['p-default', 'p-writer']
    )

    // Compose with text query + askedOnly
    nav.queryAtom.set('Alpha')
    const askedPinned = nav.AllRecentBrowser({
      routes: [activeRoute, otherProfile, remoteRoute],
      pinnedOnly: true,
      askedOnly: true,
      askedSessions: { 'p-default': 1 }
    })
    assert.deepEqual(
      walk(askedPinned).filter(n => n.type === nav.SessionRow).map(n => n.props.session.id),
      ['p-default']
    )
    assert.match(textOf(askedPinned), /1 pinned chat · all agents/)
  } finally {
    setQueryMock(null)
    resetPinnedState(storage)
  }
})

test('AllRecentBrowser shows honest empty states when pinnedOnly hides every row', () => {
  resetPinnedState()
  const rows = [
    { session: { id: 'u1', title: 'Unpinned', profile: 'default', pinned: false, last_active: 100, message_count: 2 }, route: activeRoute }
  ]
  setQueryMock(() => ({ status: 'success', data: { rows, errors: [], capped: [], unroutable: 0 } }))
  try {
    const emptyNoFilter = nav.AllRecentBrowser({ routes: [activeRoute], pinnedOnly: true })
    assert.match(textOf(emptyNoFilter), /No pinned chats yet/)

    nav.queryAtom.set('missing')
    const emptyWithFilter = nav.AllRecentBrowser({ routes: [activeRoute], pinnedOnly: true })
    assert.match(textOf(emptyWithFilter), /No pinned chats match this filter/)
  } finally {
    setQueryMock(null)
    resetPinnedState()
  }
})

test('isSessionPinned trusts server pinned=false on active route over stale local pin, but honors optimistic toggles immediately', async () => {
  const storage = resetPinnedState()
  const priorSessions = host.sessions
  const pinCalls = []
  host.sessions = { pin: (...args) => pinCalls.push(args) }
  const invalidated = []
  const priorInvalidate = queryClient.invalidateQueries
  queryClient.invalidateQueries = async q => { invalidated.push(q.queryKey) }

  try {
    // Simulate a stale Navigator-local pin left behind after Desktop unpinned it in another session
    await nav.toggleSessionPin('stale-1', false, activeRoute)
    pinCalls.length = 0
    nav.clearPendingPins?.()
    assert.equal(
      nav.isSessionPinned('stale-1', { id: 'stale-1', pinned: false }, activeRoute),
      false,
      'server pinned=false on active route overrides a stale local pin'
    )

    // Meanwhile, on a non-active route, a Navigator-local pin still works even when server pinned=false
    await nav.toggleSessionPin('writer-local', false, otherProfile)
    assert.equal(
      nav.isSessionPinned('writer-local', { id: 'writer-local', pinned: false }, otherProfile),
      true,
      'non-active route honors Navigator-local pin'
    )

    // Active-route pin via toggleSessionPin flips immediately (optimistic) before refetch lands
    const pinnedNow = await nav.toggleSessionPin('s-live', false, activeRoute)
    assert.equal(pinnedNow, true)
    assert.deepEqual(pinCalls, [['s-live', true]])
    assert.equal(
      nav.isSessionPinned('s-live', { id: 's-live', pinned: false }, activeRoute),
      true,
      'optimistic pin stays visible until backend refetch catches up'
    )
    assert.ok(invalidated.some(k => k[0] === plugin.id && k[1] === 'all-recent'), 'invalidates all-recent query')

    // Once refetch arrives with pinned: true, optimistic override clears cleanly; a later server unpin is respected
    assert.equal(nav.isSessionPinned('s-live', { id: 's-live', pinned: true }, activeRoute), true)
    assert.equal(nav.isSessionPinned('s-live', { id: 's-live', pinned: false }, activeRoute), false)

    // Active-route unpin flips immediately even while cached row still has pinned: true
    const unpinnedNow = await nav.toggleSessionPin('s-live', true, activeRoute)
    assert.equal(unpinnedNow, false)
    assert.deepEqual(pinCalls.at(-1), ['s-live', false])
    assert.equal(
      nav.isSessionPinned('s-live', { id: 's-live', pinned: true }, activeRoute),
      false,
      'optimistic unpin hides the row immediately before refetch catches up'
    )
  } finally {
    host.sessions = priorSessions
    queryClient.invalidateQueries = priorInvalidate
    resetPinnedState()
  }
})

test('SessionRow menu offers Pin / Unpin, disables unpin for non-active server pins, shows pin icon, and keeps hook order', async () => {
  resetPinnedState()
  const priorSessions = host.sessions
  const pinCalls = []
  host.sessions = { pin: (...args) => pinCalls.push(args) }
  setQueryMock(null)

  try {
    // 1. Active route, unpinned
    const unpinnedSession = { id: 'a1', title: 'Chat A', pinned: false, message_count: 2 }
    const unpinnedRow = nav.SessionRow({ session: unpinnedSession, route: activeRoute })
    const entriesUnpinned = topMenu(unpinnedRow).filter(n => n.type !== 'ContextMenuSeparator')
    assert.deepEqual(entriesUnpinned.map(entryText), [
      'New window', 'Rename…', 'Pin', 'Mark as unread', 'Appearance', 'Copy ID', 'Tags…',
      'New session (choose location)…', 'Branch', 'Export', 'Move to project', 'Archive', 'Delete'
    ])
    assert.equal(
      walk(unpinnedRow).filter(n => n.props?.['data-pinned-indicator']).length,
      0,
      'unpinned row shows no pin indicator'
    )

    // 2. Active route, pinned
    const pinnedSession = { id: 'a2', title: 'Chat B', pinned: true, message_count: 2 }
    const pinnedRow = nav.SessionRow({ session: pinnedSession, route: activeRoute })
    const entriesPinned = topMenu(pinnedRow).filter(n => n.type !== 'ContextMenuSeparator')
    assert.deepEqual(entriesPinned.map(entryText), [
      'New window', 'Rename…', 'Unpin', 'Mark as unread', 'Appearance', 'Copy ID', 'Tags…',
      'New session (choose location)…', 'Branch', 'Export', 'Move to project', 'Archive', 'Delete'
    ])
    const unpinItem = entriesPinned.find(e => entryText(e) === 'Unpin')
    assert.ok(!unpinItem.props.disabled, 'active route server-pinned chat can be unpinned')
    assert.equal(
      walk(pinnedRow).filter(n => n.props?.['data-pinned-indicator']).length,
      1,
      'pinned row shows subtle pin indicator'
    )

    // 3. Non-active route, server-pinned: honest disabled item (cannot silently no-op)
    const remotePinned = { id: 'r1', title: 'Remote Pinned', pinned: true, profile: 'writer', message_count: 2 }
    const remotePinnedRow = nav.SessionRow({ session: remotePinned, route: otherProfile })
    const remoteUnpin = topMenu(remotePinnedRow).find(e => /Unpin/.test(entryText(e)))
    assert.ok(remoteUnpin, 'shows Unpin entry for remote server-pinned row')
    assert.equal(remoteUnpin.props.disabled, true, 'disabled when Navigator cannot mutate another profile’s server pin')
    assert.match(entryText(remoteUnpin), /writer/)

    // 4. Non-active route, Navigator-local pin: can be unpinned
    await nav.toggleSessionPin('r2', false, otherProfile)
    const remoteLocalPinned = { id: 'r2', title: 'Remote Local', pinned: false, profile: 'writer', message_count: 2 }
    const remoteLocalRow = nav.SessionRow({ session: remoteLocalPinned, route: otherProfile })
    const remoteLocalUnpin = topMenu(remoteLocalRow).find(e => entryText(e) === 'Unpin')
    assert.ok(remoteLocalUnpin && !remoteLocalUnpin.props.disabled, 'Navigator-local pin on another profile can be unpinned')

    // 5. Hook order stays identical across pinned / unpinned / active / remote renders
    const seqs = [
      hookSequence(() => nav.SessionRow({ session: unpinnedSession, route: activeRoute })),
      hookSequence(() => nav.SessionRow({ session: pinnedSession, route: activeRoute })),
      hookSequence(() => nav.SessionRow({ session: remotePinned, route: otherProfile })),
      hookSequence(() => nav.SessionRow({ session: remoteLocalPinned, route: otherProfile }))
    ]
    for (const seq of seqs.slice(1)) {
      assert.deepEqual(seq, seqs[0], 'SessionRow keeps identical hook order across pin states')
    }
    assert.equal(storeReadsWithoutStore(), 0)
  } finally {
    host.sessions = priorSessions
    resetPinnedState()
  }
})

test('register() exposes a command palette action that opens Navigator in Pinned mode', () => {
  const storage = fakeStorage()
  const registered = []
  const navigated = []
  const priorNavigate = host.navigate
  host.navigate = p => navigated.push(p)
  try {
    plugin.register({ storage, os: {}, register: c => registered.push(c) })
    const cmd = registered.find(c => c.data?.id === 'navigator.pinned')
    assert.ok(cmd, 'navigator.pinned palette action registered')
    nav.navTabAtom.set('decisions')
    nav.setPinnedOnly?.(false)
    nav.viewAtom.set('projects') // preview.7: the action must land on All agents, where Pinned filters
    cmd.data.run()
    assert.equal(nav.navTabAtom.get(), 'chats')
    assert.equal(nav.viewAtom.get(), 'all')
    assert.equal(nav.pinnedOnlyAtom?.get(), true)
    assert.deepEqual(navigated, ['/navigator'])
  } finally {
    host.navigate = priorNavigate
    resetPinnedState()
  }
})

/** Navigator is open. `show(profile)`: that agent is the one that Desktop shows; the effects run, as after a render. */
async function withTwoAgents(storage, run) {
  resetPinnedState(storage)
  const prior = { sessions: host.sessions, profileRoutes: host.profileRoutes, listPersistedSessions: host.listPersistedSessions }
  const routeOf = profile => ({ connectionId: 'local', mode: 'local', profile, targetProfile: profile })
  const sent = []
  host.sessions = { pin: (...args) => sent.push(args) }
  host.profileRoutes = async () => [routeOf('default'), routeOf('writer')]
  host.listPersistedSessions = async () => ({ sessions: [] })
  setQueryMock(() => ({ status: 'pending', data: null }))
  const slots = []
  const show = async profile => {
    host.state.profile.set(profile)
    for (let look = 0; look < 2; look += 1) { // the second render has the list of machines
      const effects = []
      setEffectRunner(effect => effects.push(effect))
      renderWith(slots, () => nav.NavigatorShell({}))
      setEffectRunner(null)
      effects.forEach(effect => effect())
      await new Promise(resolve => setImmediate(resolve))
    }
  }
  try {
    await run({ show, sent, writer: routeOf('writer'), pinned: (id, server = false) => nav.isSessionPinned(id, { id, pinned: server }, routeOf('writer')) })
  } finally {
    setEffectRunner(null)
    setQueryMock(null)
    host.state.profile.set('default')
    Object.assign(host, prior)
    nav.browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    resetPinnedState()
  }
}

test('M1 a pin on a chat of another agent stays when that agent shows, and Desktop gets it once', t => withTwoAgents(fakeStorage(), async ({ show, sent, writer, pinned }) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  await show('default')
  await nav.toggleSessionPin('w1', false, writer)
  await nav.toggleSessionPin('w2', false, writer)
  assert.deepEqual([pinned('w1'), sent.length], [true, 0], 'Desktop takes no pin for an agent that it does not show')
  host.state.profile.set('writer')
  assert.equal(pinned('w1'), true, 'also in the render before the pin is sent')
  await show('writer')
  assert.deepEqual(sent, [['w1', true], ['w2', true]], 'the newest pin is last, as in the sidebar')
  t.mock.timers.tick(5 * 60 * 1000)
  assert.equal(pinned('w1'), true, 'Desktop has not loaded the row of that chat yet')
  assert.equal(pinned('w1', true), true)
  assert.equal(pinned('w1'), false, 'confirmed once; now an unpin in the official sidebar shows')
  await show('default')
  await show('writer')
  assert.equal(sent.length, 2, 'and the pin is not sent again')
}))

test('M1 the pins that 0.12.2 stored for another agent stay too; a pin that Desktop got is not sent again', () => {
  const storage = fakeStorage()
  storage.set('pins.v2.local.writer', ['old-pin'])
  return withTwoAgents(storage, async ({ show, sent, writer, pinned }) => {
    host.state.profile.set('writer')
    assert.equal(pinned('old-pin'), true)
    await nav.toggleSessionPin('new-pin', false, writer)
    sent.length = 0
    nav.clearPendingPins() // as after a restart
    assert.equal(pinned('new-pin'), false, 'control: the sidebar unpinned this one')
    await show('writer')
    assert.deepEqual(sent, [['old-pin', true]])
    assert.deepEqual(storage.get('pinsUnsent.v2.local.writer'), [])
  })
})

test('M1 with full storage no pin is sent, because the next start would send it again; it still shows', () => {
  const storage = fakeStorage()
  storage.set('pins.v2.local.writer', ['old-pin'])
  storage.set = () => {}
  return withTwoAgents(storage, async ({ show, sent, pinned }) => {
    await show('writer')
    assert.deepEqual([sent, pinned('old-pin')], [[], true])
  })
})

test('M13 an unpin in the official sidebar shows after a pin from the Timeline', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  resetPinnedState()
  const priorSessions = host.sessions
  host.sessions = { pin() {} }
  // A Timeline row of a standalone gateway has no `pinned`; the rows of the other views have it.
  const timeline = () => nav.isSessionPinned('t1', { id: 't1' }, activeRoute)
  const allAgents = pinned => nav.isSessionPinned('t1', { id: 't1', pinned }, activeRoute)
  try {
    await nav.toggleSessionPin('t1', false, activeRoute)
    assert.equal(timeline(), true)
    t.mock.timers.tick(5 * 1000)
    assert.equal(allAgents(false), true, 'a read from before the pin does not undo it on the screen')
    t.mock.timers.tick(26 * 1000)
    assert.equal(timeline(), true, 'control: still pinned while nobody unpinned it')
    // The user unpins the chat in the official sidebar; the next read says so.
    assert.equal(allAgents(false), false)
    assert.equal(timeline(), false, 'the Timeline follows, although its rows cannot say it')
    assert.equal(allAgents(true), true, 'and a pin in the official sidebar shows too')
    assert.equal(timeline(), true)
  } finally {
    host.sessions = priorSessions
    resetPinnedState()
  }
})
