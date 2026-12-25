// Live activity summary line and title-suffix status icons (v0.11.0).
//
// Contract: one active-agent poll (`session.active_list` + `subagent.roster`, every 10s
// while Navigator is open) feeds BOTH the live summary bar and per-row suffix icons
// (needs you, quiet, subagents with count, background processes with count).
// Scoped strictly to the polled route so another agent or machine never inherits status.
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import plugin, {
  AllRecentBrowser,
  CACHE_WARM_EVENT_TYPES,
  CACHE_WARM_MAX_ENTRIES,
  LIVE_ACTIVITY_POLL_MS,
  LiveActivityBar,
  NavigatorShell,
  ProjectCard,
  QUIET_TURN_MS,
  SessionBrowser,
  SessionRow,
  SessionStatusIcons,
  fetchLiveActivity,
  focusAtom,
  formatLiveActivityParts,
  liveActivityQuery,
  liveStatusForRow,
  recordCacheWarmth,
  resetCacheWarmth,
  summarizeLiveActivity,
  viewAtom
} from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { hookSequence, storeReadsWithoutStore } from './hook-counter.mjs'

const WINDOW_CONN = 'conn-server'
const OTHER_CONN = 'conn-other'

const routes = {
  legacy: { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' },
  local: { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' },
  remoteDefault: { connectionId: WINDOW_CONN, mode: 'remote', profile: 'default', targetProfile: 'default' },
  remoteWriter: { connectionId: WINDOW_CONN, mode: 'remote', profile: 'writer', targetProfile: 'writer' },
  otherDefault: { connectionId: OTHER_CONN, mode: 'remote', profile: 'default', targetProfile: 'default' }
}

const defaults = {
  connectionId: host.state.connectionId.get(),
  profile: host.state.profile.get(),
  owner: host.state.focusedSessionOwner.get(),
  view: viewAtom.get()
}

afterEach(() => {
  resetCacheWarmth()
  resetRouteMocks()
  setQueryMock(null)
  host.state.connectionId.set(defaults.connectionId)
  host.state.profile.set(defaults.profile)
  host.state.focusedSessionOwner.set(defaults.owner)
  host.state.busy.set(false)
  host.state.busyBySession.set({})
  focusAtom.set('')
  viewAtom.set(defaults.view)
})

function collect(node, match, out = []) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) collect(child, match, out)
    return out
  }
  if (match(node)) out.push(node)
  collect(node.props?.children, match, out)
  return out
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object') return textOf(node.props?.children)
  return ''
}

function expand(node) {
  if (!node || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') return expand(node.type(node.props || {}))
  if (node.props?.children !== undefined) {
    return { ...node, props: { ...node.props, children: expand(node.props.children) } }
  }
  return node
}

test('summarizeLiveActivity counts waiting, working, quiet, in-memory, subagents and background work', () => {
  const nowSec = 1_797_340_000
  const nowMs = nowSec * 1000
  const active = [
    { id: 'rt-1', session_key: 's-wait', status: 'waiting', last_active: nowSec - 400, title: 'Approval chat' },
    { id: 'rt-2', session_key: 's-work', status: 'working', last_active: nowSec - 30, title: 'Coding chat' },
    { id: 'rt-3', session_key: 's-quiet', status: 'working', last_active: nowSec - 360, title: 'Long build' },
    { id: 'rt-4', session_key: 's-start', status: 'starting', last_active: nowSec - 400, title: 'Cold start' },
    { id: 'rt-5', session_key: 's-idle', status: 'idle', last_active: nowSec - 600, title: 'Idle open chat' }
  ]
  const roster = [
    {
      session_id: 's-work',
      subagents: 2,
      background: 1,
      tasks: [
        { subagent_id: 'sub-1', goal: 'Audit tests', status: 'running', started_at: nowSec - 20 },
        { subagent_id: 'sub-2', goal: 'Check docs', status: 'running', started_at: nowSec - 10 }
      ]
    },
    // Parent turn ended and left active_list, but a background process still runs.
    { session_id: 's-bg-only', subagents: 0, background: 2, tasks: [] }
  ]

  const snap = summarizeLiveActivity(active, roster, nowMs, routes.remoteDefault)
  assert.deepEqual(snap.counts, {
    activeAgents: null,
    waiting: 1,
    working: 3, // s-work, s-quiet, s-start
    quiet: 0,   // off: `last_active` is not the time of the last output
    inMemory: 5,
    subagents: 2,
    background: 3,
    hotCaches: 0
  })

  assert.equal(snap.byStoredId['s-wait'].waiting, true)
  assert.equal(snap.byStoredId['s-wait'].quiet, false, 'a waiting turn is needs-you, not quiet')

  assert.equal(snap.byStoredId['s-work'].working, true)
  assert.equal(snap.byStoredId['s-work'].quiet, false, '30s is under the 5-minute threshold')
  assert.equal(snap.byStoredId['s-work'].subagents, 2)
  assert.equal(snap.byStoredId['s-work'].background, 1)

  assert.equal(snap.byStoredId['s-quiet'].working, true)
  assert.equal(snap.byStoredId['s-quiet'].quiet, false, 'an old last_active is not proof of silence')
  assert.equal(snap.byStoredId['s-quiet'].quietMinutes, 0)

  assert.equal(snap.byStoredId['s-start'].working, true)
  assert.equal(snap.byStoredId['s-start'].quiet, false, 'only working turns count as quiet')

  assert.equal(snap.byStoredId['s-bg-only'].inMemory, false)
  assert.equal(snap.byStoredId['s-bg-only'].background, 2)
  assert.equal(snap.byStoredId['s-bg-only'].subagents, 0)
})

test('summarizeLiveActivity handles exact 5-minute boundary, ms timestamps, and empty inputs', () => {
  const nowMs = 1_797_340_000_000
  const atBoundary = summarizeLiveActivity(
    [
      { id: 'r1', session_key: 'just-under', status: 'working', last_active: nowMs - QUIET_TURN_MS + 1000 },
      { id: 'r2', session_key: 'at-limit', status: 'working', last_active: nowMs - QUIET_TURN_MS }
    ],
    null,
    nowMs,
    routes.legacy
  )
  assert.equal(atBoundary.byStoredId['just-under'].quiet, false)
  assert.equal(atBoundary.byStoredId['at-limit'].quiet, false)
  assert.equal(atBoundary.byStoredId['at-limit'].quietMinutes, 0)

  const empty = summarizeLiveActivity(null, undefined, nowMs, routes.legacy)
  assert.deepEqual(empty.counts, {
    activeAgents: null,
    waiting: 0,
    working: 0,
    quiet: 0,
    inMemory: 0,
    subagents: 0,
    background: 0,
    hotCaches: 0
  })
  assert.deepEqual(Object.keys(empty.byStoredId), [])
  assert.equal(liveStatusForRow(empty, routes.legacy, 'toString'), null, 'null-prototype map ignores Object.prototype keys')
})

// What the gateway sends for a warm cache, in the three shapes it uses (see tests/live/usage_event_contract.py,
// which proves these shapes against the gateway's own code):
const usageTick = until => ({ type: 'session.usage', payload: { usage: { cache_warm_until: until } } })
const turnEnd = until => ({ type: 'message.complete', payload: { usage: { cache_warm_until: until } } })
const keepAlive = until => ({ type: 'session.usage', payload: { prompt_cache_warm_until: until } })
const hear = (runtimeId, event) => recordCacheWarmth({ ...event, session_id: runtimeId })

// Only these RPCs may run in the 10 s poll. `session.usage` is excluded on purpose: it also refreshes the
// Nous account (one portal request per call, tests/live-backend.test.mjs counts them at the source).
const POLL_RPCS = ['session.active_list', 'subagent.roster']

test('fetchLiveActivity sends only session.active_list and subagent.roster, and reads cache warmth from events', async () => {
  const seen = []
  setRouteMockHandler(async (method, params, meta) => {
    seen.push({ method, params, route: meta?.route || null })
    if (method === 'session.active_list') {
      return {
        sessions: [
          { id: 'rt-1', session_key: 's-1', status: 'waiting', last_active: 1000, title: 'Needs OK' },
          { id: 'rt-2', session_key: 's-2', status: 'idle', last_active: 990, title: 'Warm idle' },
          { id: 'rt-3', session_key: 's-3', status: 'idle', last_active: 980, title: 'Cold idle' }
        ]
      }
    }
    if (method === 'subagent.roster') {
      return { sessions: [{ session_id: 's-1', subagents: 1, background: 0, tasks: [{ subagent_id: 'sub-1', goal: 'Search', status: 'running', started_at: 999 }] }] }
    }
    throw new Error(`unexpected ${method}`)
  })
  hear('rt-1', usageTick(1300)) // hot (+295s)
  hear('rt-2', keepAlive(1065)) // hot (+60s, keep-alive frame)
  hear('rt-3', turnEnd(900)) // expired (cold)

  host.state.connectionId.set(WINDOW_CONN)
  host.status = async () => ({ active_agents: 2, active_sessions: 3, gateway_mode: 'multiplex' })
  try {
    for (const r of [routes.legacy, routes.local, routes.remoteDefault]) {
      seen.length = 0
      const snap = await fetchLiveActivity(r, host, 1_005_000)
      assert.deepEqual([...new Set(seen.map(c => c.method))].sort(), [...POLL_RPCS].sort(), 'the poll sends only the two cheap reads')
      assert.equal(snap.activeAvailable, true)
      assert.equal(snap.rosterAvailable, true)
      assert.equal(snap.statusAvailable, true)
      assert.equal(snap.counts.activeAgents, 2)
      assert.equal(snap.counts.waiting, 1)
      assert.equal(snap.counts.subagents, 1)
      assert.equal(snap.counts.hotCaches, 2, 'counts only live sessions whose warm-until deadline is after now')
      assert.equal(snap.byStoredId['s-1'].hotCache, true)
      assert.equal(snap.byStoredId['s-1'].hotCacheMinutes, 5)
      assert.equal(snap.byStoredId['s-2'].hotCache, true)
      assert.equal(snap.byStoredId['s-2'].hotCacheMinutes, 1)
      assert.equal(snap.byStoredId['s-3'].hotCache, false, 'expired deadline is cold')
      assert.equal(snap.route.connectionId, r.connectionId)
      assert.equal(snap.route.profile, r.profile)
    }
  } finally {
    delete host.status
  }
})

test('the poll costs the same two reads for 1 or 60 live sessions, and survives a failing status read', async () => {
  for (const count of [1, 60]) {
    const many = Array.from({ length: count }, (_, i) => ({ id: `rt-${i}`, session_key: `s-${i}`, status: 'idle', last_active: 1000 + i }))
    const seen = []
    setRouteMockHandler(async method => {
      seen.push(method)
      if (method === 'session.active_list') return { sessions: many }
      if (method === 'subagent.roster') return { sessions: [] }
      throw new Error(`unexpected ${method}`) // session.usage / session.stats / session.account_usage would land here
    })
    many.forEach((_, i) => hear(`rt-${i}`, usageTick(2000)))
    host.status = async () => { throw new Error('status offline') }
    try {
      for (const r of [routes.legacy, routes.local, routes.remoteDefault]) {
        seen.length = 0
        const snap = await fetchLiveActivity(r, host, 1_500_000)
        assert.deepEqual(seen.sort(), [...POLL_RPCS].sort(), `${count} sessions on ${r.mode}: two reads, nothing per session`)
        assert.equal(snap.statusAvailable, false)
        assert.equal(snap.counts.activeAgents, null)
        assert.equal(snap.counts.hotCaches, count, 'no cap is needed once warmth is free: every warm session shows')
      }
    } finally {
      delete host.status
    }
  }
})

test('recordCacheWarmth reads the three frame shapes, the latest frame wins and a cold frame clears a warm one', async () => {
  setRouteMockHandler(async method => (method === 'session.active_list'
    ? { sessions: [{ id: 'rt-1', session_key: 's-1', status: 'idle', last_active: 1000 }] }
    : { sessions: [] }))
  const hot = async () => (await fetchLiveActivity(routes.legacy, host, 1_005_000)).byStoredId['s-1'].hotCache

  assert.equal(await hot(), false, 'no event heard yet: nothing is claimed')
  hear('rt-1', usageTick(1300))
  assert.equal(await hot(), true, 'a mid-turn usage tick (nested usage block)')
  hear('rt-1', keepAlive(0))
  assert.equal(await hot(), false, 'a keep-alive frame that says cold now clears the warm deadline')
  hear('rt-1', turnEnd(1300))
  assert.equal(await hot(), true, 'a message.complete frame (nested usage block)')
  hear('rt-1', { type: 'session.usage', payload: { usage: { cache_warm_until: 900 }, prompt_cache_warm_until: 1300 } })
  assert.equal(await hot(), false, 'the nested usage block wins over the top-level field, as in the Desktop')
  hear('rt-1', { type: 'session.usage', payload: { prompt_cache_warm_until: 1300 } })
  assert.equal(await hot(), true, 'the top-level field is read when there is no usage block')
})

test('recordCacheWarmth ignores frames that name no session or carry no usable deadline', async () => {
  setRouteMockHandler(async method => (method === 'session.active_list'
    ? { sessions: [{ id: 'rt-1', session_key: 's-1', status: 'idle', last_active: 1000 }] }
    : { sessions: [] }))
  hear('rt-1', usageTick(1300))
  for (const junk of [
    undefined, null, {}, { payload: null }, { payload: 'x' },
    { session_id: '', payload: { usage: { cache_warm_until: 0 } } },
    { session_id: 'rt-1', payload: { usage: { cache_warm_until: 'soon' } } },
    { session_id: 'rt-1', payload: { usage: { cache_warm_until: null } } },
    { session_id: 'rt-1', payload: { usage: {} } },
    { session_id: 'rt-1', payload: { text: 'hello' } }
  ]) recordCacheWarmth(junk)
  const snap = await fetchLiveActivity(routes.legacy, host, 1_005_000)
  assert.equal(snap.byStoredId['s-1'].hotCache, true, 'junk frames leave the recorded deadline alone')
})

test('a frame for a session that is not live on the polled route never lights a row there', async () => {
  setRouteMockHandler(async method => (method === 'session.active_list'
    ? { sessions: [{ id: 'rt-1', session_key: 's-1', status: 'idle', last_active: 1000 }] }
    : { sessions: [] }))
  hear('rt-other-agent', usageTick(1300))
  const snap = await fetchLiveActivity(routes.legacy, host, 1_005_000)
  assert.deepEqual(Object.keys(snap.byStoredId), ['s-1'])
  assert.equal(snap.counts.hotCaches, 0)
})

test('the warmth record is bounded: the oldest sessions fall out, a refreshed one stays', async () => {
  const total = CACHE_WARM_MAX_ENTRIES + 10
  const ids = Array.from({ length: total }, (_, i) => `rt-${i}`)
  hear('rt-0', usageTick(2000))
  for (const id of ids.slice(1, CACHE_WARM_MAX_ENTRIES)) hear(id, usageTick(2000))
  hear('rt-0', usageTick(2000)) // heard again: now the newest
  for (const id of ids.slice(CACHE_WARM_MAX_ENTRIES)) hear(id, usageTick(2000))
  setRouteMockHandler(async method => (method === 'session.active_list'
    ? { sessions: ids.map(id => ({ id, session_key: `s-${id}`, status: 'idle', last_active: 1000 })) }
    : { sessions: [] }))
  const snap = await fetchLiveActivity(routes.legacy, host, 1_005_000)
  assert.equal(snap.counts.hotCaches, CACHE_WARM_MAX_ENTRIES, 'never holds more than the cap')
  assert.equal(snap.byStoredId['s-rt-0'].hotCache, true, 'a session heard again is kept')
  assert.equal(snap.byStoredId['s-rt-1'].hotCache, false, 'the least recently heard session was dropped')
})

test('register() subscribes the warmth reader to the usage events through ctx.onEvent, and copes with a Desktop that lacks it', async () => {
  const subscribed = []
  plugin.register({
    storage: { get: () => undefined, set: () => {}, remove: () => {} },
    os: {},
    register: () => {},
    onEvent: (type, listener) => { subscribed.push({ type, listener }); return () => {} }
  })
  assert.deepEqual(subscribed.map(s => s.type).sort(), ['gateway.ready', 'message.complete', 'message.complete', 'message.complete', 'message.start', 'message.start', 'plugin.ha-pad.changed', 'plugin.ha-sidebar-navigator.decisions-changed', 'session.info', 'session.usage'],
    'the two frames that carry the deadline, the two turn frames that refresh All agents (preview.10) and that tell how the last turn ended (3.0.0), plus Pad’s change event for Decisions (preview.3), the own engine’s (preview.5) the session frame that says if YOLO is on, and the frame of a new connection, which ends what was known (3.0.0)')
  assert.deepEqual([...CACHE_WARM_EVENT_TYPES].sort(), ['message.complete', 'session.usage'])

  // The registered listener is the one that fills the record.
  setRouteMockHandler(async method => (method === 'session.active_list'
    ? { sessions: [{ id: 'rt-1', session_key: 's-1', status: 'idle', last_active: 1000 }] }
    : { sessions: [] }))
  subscribed[0].listener({ ...usageTick(1300), session_id: 'rt-1' })
  assert.equal((await fetchLiveActivity(routes.legacy, host, 1_005_000)).byStoredId['s-1'].hotCache, true)

  assert.doesNotThrow(() => plugin.register({ storage: { get: () => undefined, set: () => {}, remove: () => {} }, os: {}, register: () => {} }),
    'an older Desktop without ctx.onEvent loads the plugin; hot flags simply stay off')
})

test('fetchLiveActivity degrades gracefully when only one RPC is supported, and rejects if both fail', async () => {
  // Older gateway without subagent.roster
  setRouteMockHandler(async (method) => {
    if (method === 'session.active_list') {
      return { sessions: [{ id: 'rt-1', session_key: 's-1', status: 'working', last_active: 1000 }] }
    }
    throw new Error('method not found: subagent.roster')
  })
  const noRoster = await fetchLiveActivity(routes.legacy, host, 1_010_000)
  assert.equal(noRoster.activeAvailable, true)
  assert.equal(noRoster.rosterAvailable, false)
  assert.equal(noRoster.counts.working, 1)
  assert.equal(noRoster.counts.subagents, 0)

  // Both fail -> rejects with the active_list error
  setRouteMockHandler(async (method) => {
    throw new Error(`boom: ${method}`)
  })
  await assert.rejects(() => fetchLiveActivity(routes.legacy, host), /boom: session\.active_list/)
})

test('liveActivityQuery polls every 10s while mounted and stays disabled without a route', () => {
  assert.equal(LIVE_ACTIVITY_POLL_MS, 10_000)
  const q = liveActivityQuery(routes.remoteDefault)
  assert.equal(q.enabled, true)
  assert.equal(q.refetchInterval, LIVE_ACTIVITY_POLL_MS)
  assert.equal(q.retry, false)
  assert.ok(q.queryKey.includes('live-activity'))

  const disabled = liveActivityQuery(null)
  assert.equal(disabled.enabled, false)
})

test('liveStatusForRow matches only the polled route — never bleeds across agents or machines', () => {
  const snap = summarizeLiveActivity(
    [{ id: 'rt-1', session_key: 'shared-id', status: 'waiting', last_active: 1000 }],
    [],
    1_010_000,
    routes.remoteDefault
  )
  assert.equal(liveStatusForRow(snap, routes.remoteDefault, 'shared-id')?.waiting, true)
  assert.equal(liveStatusForRow(snap, routes.remoteWriter, 'shared-id'), null, 'another agent on the same machine must not inherit status')
  assert.equal(liveStatusForRow(snap, routes.otherDefault, 'shared-id'), null, 'same agent name on another machine must not inherit status')
  assert.equal(liveStatusForRow(snap, routes.remoteDefault, 'other-id'), null)
  assert.equal(liveStatusForRow(null, routes.remoteDefault, 'shared-id'), null)
})

test('SessionStatusIcons renders the background icon with theme tokens and the hot-cache flame; the state itself is the sprite', () => {
  assert.equal(SessionStatusIcons({ liveStatus: null }), null)
  assert.equal(SessionStatusIcons({ liveStatus: { waiting: false, working: true, quiet: false, subagents: 0, background: 0 } }), null)

  const combined = SessionStatusIcons({
    liveStatus: {
      waiting: true,
      working: false,
      quiet: false,
      quietMinutes: 0,
      subagents: 3,
      background: 2,
      tasks: [{ goal: 'Check logs' }]
    }
  })
  const badges = collect(combined, n => Boolean(n.props?.['data-status-icon']))
  assert.deepEqual(badges.map(b => b.props['data-status-icon']), ['background'])
  assert.doesNotMatch(JSON.stringify(combined), /#[0-9a-f]{3,8}|rgb\(/i, 'no hardcoded colour literals')
  assert.equal(textOf(badges[0]).trim(), '2', 'background badge shows the count')

  const quietOnly = expand(SessionStatusIcons({
    liveStatus: { waiting: false, working: true, quiet: true, quietMinutes: 7, subagents: 0, background: 0, hotCache: true, hotCacheMinutes: 4, flame: 'ember', tasks: [] }
  }))
  const quietBadges = collect(quietOnly, n => Boolean(n.props?.['data-status-icon']))
  assert.deepEqual(quietBadges.map(b => b.props['data-status-icon']), ['hot-cache'])
  assert.match(quietBadges[0].props.title, /4m left/)
  assert.equal(quietBadges[0].props['data-flame'], 'ember', 'the flame of tests/cache-flame.test.mjs')
})

test('SessionRow hot-cache icon appears on an idle warm chat without showing the running arc', () => {
  host.state.connectionId.set(WINDOW_CONN)
  const session = { id: 's-warm', title: 'Warm chat', message_count: 4 }
  const tree = expand(SessionRow({
    session,
    focused: false,
    route: routes.remoteDefault,
    allProjects: [],
    liveStatus: { waiting: false, working: false, quiet: false, quietMinutes: 0, subagents: 0, background: 0, hotCache: true, hotCacheMinutes: 3, flame: 'ember', tasks: [] }
  }))
  assert.equal(collect(tree, n => String(n.props?.className || '').includes('arc-row')).length, 0, 'warm idle chat does not spin the running arc')
  assert.deepEqual(collect(tree, n => Boolean(n.props?.['data-status-icon'])).map(n => n.props['data-status-icon']), ['hot-cache'])
})

test('SessionRow renders one sprite for the state, the arc only for background work, and keeps hook order stable', () => {
  host.state.connectionId.set(WINDOW_CONN)
  const session = { id: 's-1', title: 'Deploy pipeline', message_count: 4 }
  const states = [
    null,
    { waiting: true, working: false, quiet: false, quietMinutes: 0, subagents: 0, background: 0, tasks: [] },
    { waiting: false, working: true, quiet: false, quietMinutes: 0, subagents: 0, background: 0, tasks: [] },
    { waiting: false, working: true, quiet: true, quietMinutes: 8, subagents: 2, background: 1, tasks: [] },
    { waiting: false, working: false, quiet: false, quietMinutes: 0, subagents: 0, background: 1, tasks: [] }
  ]

  let baselineHooks = null
  for (const liveStatus of states) {
    let tree
    const hooks = hookSequence(() => {
      tree = SessionRow({ session, focused: false, route: routes.remoteDefault, allProjects: [], liveStatus })
    })
    assert.equal(storeReadsWithoutStore(), 0)
    if (!baselineHooks) baselineHooks = hooks
    else assert.deepEqual(hooks, baselineHooks, 'hook order stays identical across every liveStatus state')

    const expanded = expand(tree)
    const hasArc = collect(expanded, n => String(n.props?.className || '').includes('arc-row')).length > 0
    const iconKinds = collect(expanded, n => Boolean(n.props?.['data-status-icon'])).map(n => n.props['data-status-icon'])
    const sprite = collect(expanded, n => Boolean(n.props?.['data-sprite'])).map(n => n.props['data-sprite']).join()

    if (!liveStatus) {
      assert.equal(hasArc, false)
      assert.equal(sprite, '')
      assert.deepEqual(iconKinds, [])
    } else if (liveStatus.waiting) {
      assert.equal(hasArc, false, 'waiting drops the arc so needs-you stands out cleanly')
      assert.equal(sprite, 'asking')
      assert.deepEqual(iconKinds, [])
    } else if (liveStatus.quiet) {
      assert.equal(hasArc, false, 'the sprite is the one mark')
      assert.equal(sprite, 'crew')
      assert.deepEqual(iconKinds, ['background'])
    } else if (liveStatus.working) {
      assert.equal(hasArc, false, 'the sprite is the one mark')
      assert.equal(sprite, 'working', 'unfocused working row gets its state from session.active_list')
      assert.deepEqual(iconKinds, [])
    } else if (liveStatus.background > 0) {
      assert.equal(hasArc, true, 'background process keeps the running arc')
      assert.equal(sprite, '')
      assert.deepEqual(iconKinds, ['background'])
    }
  }
})

test('LiveActivityBar renders active counts, idle state, scope label, and theme tokens', () => {
  assert.equal(LiveActivityBar({ liveActivity: null }), null)

  const activeSnap = summarizeLiveActivity(
    [
      { id: 'r1', session_key: 'a', status: 'waiting', last_active: 1000, title: 'Confirm push' },
      { id: 'r2', session_key: 'b', status: 'working', last_active: 1000, title: 'Run suite' },
      { id: 'r3', session_key: 'c', status: 'working', last_active: 500, title: 'Slow compile' }
    ],
    [{ session_id: 'b', subagents: 2, background: 1, tasks: [{ goal: 'Lint' }] }],
    1_010_000,
    routes.remoteDefault,
    {
      usageByStoredId: {
        a: { cache_warm_until: 1300 },
        b: { cache_warm_until: 1200 }
      },
      statusSnapshot: { active_agents: 2, gateway_mode: 'multiplex' }
    }
  )

  const parts = formatLiveActivityParts(activeSnap)
  assert.deepEqual(parts.map(p => p.id), ['waiting', 'agents', 'working', 'subagents', 'background', 'hot-cache', 'in-memory'])
  assert.equal(parts[0].text, '1 needs you')
  assert.equal(parts[1].text, '2 agents')
  assert.equal(parts[2].text, '2 running')
  assert.equal(parts.some(p => p.id === 'quiet'), false)
  assert.equal(parts[3].text, '2 subagents')
  assert.equal(parts[4].text, '1 bg')
  assert.equal(parts[5].text, '2 hot')
  assert.equal(parts[6].text, '3 live')

  const bar = LiveActivityBar({ liveActivity: activeSnap, showScope: true })
  const txt = textOf(bar)
  assert.match(txt, /default/)
  assert.match(txt, /1 needs you/)
  assert.match(txt, /2 agents/)
  assert.match(txt, /2 running/)
  assert.doesNotMatch(txt, /quiet/)
  assert.match(txt, /2 subagents/)
  assert.match(txt, /1 bg/)
  assert.match(txt, /2 hot/)
  assert.match(txt, /3 live/)
  assert.doesNotMatch(JSON.stringify(bar), /#[0-9a-f]{3,8}|rgb\(/i, 'no hardcoded colour literals')

  const idleSnap = summarizeLiveActivity(
    [{ id: 'r1', session_key: 'a', status: 'idle', last_active: 1000 }],
    [],
    1_010_000,
    routes.remoteDefault,
    { usageByStoredId: { a: { cache_warm_until: 1200 } }, statusSnapshot: { active_agents: 0 } }
  )
  const idleBar = LiveActivityBar({ liveActivity: idleSnap, showScope: false })
  assert.match(textOf(idleBar), /Idle/)
  assert.match(textOf(idleBar), /1 hot/)
  assert.match(textOf(idleBar), /1 live/)
})

test('AllRecentBrowser, SessionBrowser, ProjectCard and NavigatorShell wire liveActivity strictly to the polled route', () => {
  host.state.connectionId.set(WINDOW_CONN)
  const snap = summarizeLiveActivity(
    [{ id: 'r1', session_key: 's-active', status: 'waiting', last_active: 1000, title: 'Approve' }],
    [{ session_id: 's-active', subagents: 2, background: 0, tasks: [] }],
    1_010_000,
    routes.remoteDefault
  )

  // AllRecentBrowser: same session id on writer must NOT receive default's liveStatus
  setQueryMock(() => ({
    status: 'success',
    data: {
      rows: [
        { session: { id: 's-active', title: 'Default chat', last_active: 200, message_count: 2 }, route: routes.remoteDefault },
        { session: { id: 's-active', title: 'Writer chat', last_active: 100, message_count: 2 }, route: routes.remoteWriter }
      ],
      errors: [],
      capped: [],
      unroutable: 0
    }
  }))
  const allRows = collect(
    AllRecentBrowser({ routes: [routes.remoteDefault, routes.remoteWriter], liveActivity: snap }),
    n => n.type === SessionRow
  )
  assert.equal(allRows.length, 2)
  assert.equal(allRows[0].props.liveStatus?.waiting, true)
  assert.equal(allRows[0].props.liveStatus?.subagents, 2)
  assert.equal(allRows[1].props.liveStatus, null, 'writer row must not get default liveStatus')

  // SessionBrowser passes liveStatus when viewing the polled route
  setQueryMock(opts => opts.queryKey.includes('sessions')
    ? { status: 'success', data: { sessions: [{ id: 's-active', title: 'Default chat', started_at: 200, message_count: 2 }] } }
    : { status: 'success', data: { projects: [] } }
  )
  const timelineRows = collect(SessionBrowser({ route: routes.remoteDefault, liveActivity: snap }), n => n.type === SessionRow)
  assert.equal(timelineRows[0].props.liveStatus?.waiting, true)

  // ProjectCard counts live active sessions on a remote route even when busyBySession is empty
  setQueryMock(() => ({ status: 'pending', data: null }))
  const project = {
    id: 'p1',
    label: 'Navigator',
    path: '/tmp/nav',
    sessionCount: 1,
    previewSessions: [{ id: 's-active', title: 'Approve', message_count: 2 }]
  }
  const card = ProjectCard({ project, allProjects: [project], currentId: '', filterQuery: '', route: routes.remoteDefault, liveActivity: snap })
  assert.match(textOf(card), /1 active/, 'project header shows live active count from liveActivity')

  // NavigatorShell mounts LiveActivityBar when live-activity query has data
  setQueryMock(opts => opts.queryKey.includes('live-activity')
    ? { status: 'success', data: { ...snap, fetchedAt: Date.now() } }
    : { status: 'pending', data: null }
  )
  host.state.connectionId.set('') // legacy active route
  const shell = expand(NavigatorShell({}))
  const bars = collect(shell, n => n.props?.['data-live-activity-bar'] === 'true')
  assert.equal(bars.length, 1, 'NavigatorShell mounts the LiveActivityBar')
  assert.match(textOf(bars[0]), /1 needs you/)
})
