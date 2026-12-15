// Live activity summary line and title-suffix status icons (v0.11.0).
//
// Contract: one active-agent poll (`session.active_list` + `subagent.roster`, every 10s
// while Navigator is open) feeds BOTH the live summary bar and per-row suffix icons
// (needs you, quiet, subagents with count, background processes with count).
// Scoped strictly to the polled route so another agent or machine never inherits status.
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import {
  AllRecentBrowser,
  LIVE_ACTIVITY_POLL_MS,
  LIVE_USAGE_CAP,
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
  summarizeLiveActivity,
  viewAtom
} from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { hookSequence, storeReadsWithoutStore } from './hook-counter.mjs'

const WINDOW_CONN = 'conn-brain'
const OTHER_CONN = 'conn-other'

const routes = {
  legacy: { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' },
  local: { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' },
  remoteDefault: { connectionId: WINDOW_CONN, mode: 'remote', profile: 'default', targetProfile: 'default' },
  remoteTabby: { connectionId: WINDOW_CONN, mode: 'remote', profile: 'tabby', targetProfile: 'tabby' },
  otherDefault: { connectionId: OTHER_CONN, mode: 'remote', profile: 'default', targetProfile: 'default' }
}

const defaults = {
  connectionId: host.state.connectionId.get(),
  profile: host.state.profile.get(),
  owner: host.state.focusedSessionOwner.get(),
  view: viewAtom.get()
}

afterEach(() => {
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
    quiet: 1,   // only s-quiet: s-wait is waiting, s-start is starting, s-work is < 5m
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
  assert.equal(snap.byStoredId['s-quiet'].quiet, true)
  assert.equal(snap.byStoredId['s-quiet'].quietMinutes, 6)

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
  assert.equal(atBoundary.byStoredId['at-limit'].quiet, true)
  assert.equal(atBoundary.byStoredId['at-limit'].quietMinutes, 5)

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

test('fetchLiveActivity polls session.active_list, subagent.roster, session.usage and host.status', async () => {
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
    if (method === 'session.usage') {
      if (params.session_id === 'rt-1') return { cache_warm_until: 1300 } // hot (+295s)
      if (params.session_id === 'rt-2') return { prompt_cache_warm_until: 1065 } // hot (+60s, canonical key)
      if (params.session_id === 'rt-3') return { cache_warm_until: 900 } // expired (cold)
    }
    throw new Error(`unexpected ${method}`)
  })

  host.state.connectionId.set(WINDOW_CONN)
  host.status = async () => ({ active_agents: 2, active_sessions: 3, gateway_mode: 'multiplex' })
  try {
    for (const r of [routes.legacy, routes.local, routes.remoteDefault]) {
      seen.length = 0
      const snap = await fetchLiveActivity(r, host, 1_005_000)
      const methods = seen.map(c => c.method)
      assert.ok(methods.includes('session.active_list'))
      assert.ok(methods.includes('subagent.roster'))
      const usageCalls = seen.filter(c => c.method === 'session.usage')
      assert.deepEqual(usageCalls.map(c => c.params.session_id), ['rt-1', 'rt-2', 'rt-3'], 'queries usage by runtime id')
      assert.equal(snap.activeAvailable, true)
      assert.equal(snap.rosterAvailable, true)
      assert.equal(snap.statusAvailable, true)
      assert.equal(snap.usageChecked, 3)
      assert.equal(snap.counts.activeAgents, 2)
      assert.equal(snap.counts.waiting, 1)
      assert.equal(snap.counts.subagents, 1)
      assert.equal(snap.counts.hotCaches, 2, 'counts only live sessions whose cache_warm_until > now')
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

test('fetchLiveActivity caps session.usage reads to LIVE_USAGE_CAP newest-active sessions and survives status/usage failures', async () => {
  assert.equal(LIVE_USAGE_CAP, 20)
  const many = Array.from({ length: 26 }, (_, i) => ({
    id: `rt-${i}`,
    session_key: `s-${i}`,
    status: 'idle',
    last_active: 1000 + i
  }))
  const usageIds = []
  setRouteMockHandler(async (method, params) => {
    if (method === 'session.active_list') return { sessions: many }
    if (method === 'subagent.roster') return { sessions: [] }
    if (method === 'session.usage') {
      usageIds.push(params.session_id)
      if (params.session_id === 'rt-25') throw new Error('transient usage err')
      return { cache_warm_until: 2000 }
    }
    throw new Error(`unexpected ${method}`)
  })
  host.status = async () => { throw new Error('status offline') }
  try {
    const snap = await fetchLiveActivity(routes.legacy, host, 1_500_000)
    assert.equal(usageIds.length, LIVE_USAGE_CAP, 'never fans out past LIVE_USAGE_CAP')
    assert.equal(usageIds[0], 'rt-25', 'picks newest-active sessions first')
    assert.equal(usageIds[LIVE_USAGE_CAP - 1], 'rt-6')
    assert.equal(snap.statusAvailable, false)
    assert.equal(snap.counts.activeAgents, null)
    assert.equal(snap.usageChecked, LIVE_USAGE_CAP - 1)
    assert.equal(snap.counts.hotCaches, LIVE_USAGE_CAP - 1)
  } finally {
    delete host.status
  }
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
  assert.equal(liveStatusForRow(snap, routes.remoteTabby, 'shared-id'), null, 'another agent on the same machine must not inherit status')
  assert.equal(liveStatusForRow(snap, routes.otherDefault, 'shared-id'), null, 'same agent name on another machine must not inherit status')
  assert.equal(liveStatusForRow(snap, routes.remoteDefault, 'other-id'), null)
  assert.equal(liveStatusForRow(null, routes.remoteDefault, 'shared-id'), null)
})

test('SessionStatusIcons renders needs-you, quiet, subagents with count, and background icons with theme tokens', () => {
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
  assert.deepEqual(badges.map(b => b.props['data-status-icon']), ['needs-you', 'subagents', 'background'])

  // Warning ink uses Desktop's semantic token, never hardcoded hex/rgb
  assert.match(String(badges[0].props.style?.color || ''), /--ui-status-warning/)
  assert.doesNotMatch(JSON.stringify(combined), /#[0-9a-f]{3,8}|rgb\(/i, 'no hardcoded colour literals')
  assert.equal(textOf(badges[1]).trim(), '3', 'subagents badge shows the count')
  assert.match(badges[1].props.title, /Check logs/, 'subagents tooltip includes task goal')
  assert.equal(textOf(badges[2]).trim(), '2', 'background badge shows the count')

  const quietOnly = SessionStatusIcons({
    liveStatus: { waiting: false, working: true, quiet: true, quietMinutes: 7, subagents: 0, background: 0, hotCache: true, hotCacheMinutes: 4, tasks: [] }
  })
  const quietBadges = collect(quietOnly, n => Boolean(n.props?.['data-status-icon']))
  assert.deepEqual(quietBadges.map(b => b.props['data-status-icon']), ['quiet', 'hot-cache'])
  assert.match(quietBadges[0].props.title, /7 min/)
  assert.match(quietBadges[1].props.title, /4m left/)
  assert.match(String(quietBadges[1].props.style?.color || ''), /--ui-green/)
})

test('SessionRow hot-cache icon appears on an idle warm chat without showing the running arc', () => {
  host.state.connectionId.set(WINDOW_CONN)
  const session = { id: 's-warm', title: 'Warm chat', message_count: 4 }
  const tree = expand(SessionRow({
    session,
    focused: false,
    route: routes.remoteDefault,
    allProjects: [],
    liveStatus: { waiting: false, working: false, quiet: false, quietMinutes: 0, subagents: 0, background: 0, hotCache: true, hotCacheMinutes: 3, tasks: [] }
  }))
  assert.equal(collect(tree, n => String(n.props?.className || '').includes('arc-row')).length, 0, 'warm idle chat does not spin the running arc')
  assert.deepEqual(collect(tree, n => Boolean(n.props?.['data-status-icon'])).map(n => n.props['data-status-icon']), ['hot-cache'])
})

test('SessionRow renders title-suffix icons, drives unfocused running arc, and keeps hook order stable', () => {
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

    if (!liveStatus) {
      assert.equal(hasArc, false)
      assert.deepEqual(iconKinds, [])
    } else if (liveStatus.waiting) {
      assert.equal(hasArc, false, 'waiting drops the arc so needs-you stands out cleanly')
      assert.deepEqual(iconKinds, ['needs-you'])
    } else if (liveStatus.quiet) {
      assert.equal(hasArc, true, 'quiet working turn still shows the running arc')
      assert.deepEqual(iconKinds, ['quiet', 'subagents', 'background'])
    } else if (liveStatus.working) {
      assert.equal(hasArc, true, 'unfocused working row gets the live arc from session.active_list')
      assert.deepEqual(iconKinds, [])
    } else if (liveStatus.background > 0) {
      assert.equal(hasArc, true, 'background process keeps the running arc')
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
  assert.deepEqual(parts.map(p => p.id), ['waiting', 'agents', 'working', 'quiet', 'subagents', 'background', 'hot-cache', 'in-memory'])
  assert.equal(parts[0].text, '1 needs you')
  assert.equal(parts[1].text, '2 agents')
  assert.equal(parts[2].text, '2 running')
  assert.equal(parts[3].text, '1 quiet')
  assert.equal(parts[4].text, '2 subagents')
  assert.equal(parts[5].text, '1 bg')
  assert.equal(parts[6].text, '2 hot')
  assert.equal(parts[7].text, '3 live')

  const bar = LiveActivityBar({ liveActivity: activeSnap, showScope: true })
  const txt = textOf(bar)
  assert.match(txt, /default/)
  assert.match(txt, /1 needs you/)
  assert.match(txt, /2 agents/)
  assert.match(txt, /2 running/)
  assert.match(txt, /1 quiet/)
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

  // AllRecentBrowser: same session id on tabby must NOT receive default's liveStatus
  setQueryMock(() => ({
    status: 'success',
    data: {
      rows: [
        { session: { id: 's-active', title: 'Default chat', last_active: 200, message_count: 2 }, route: routes.remoteDefault },
        { session: { id: 's-active', title: 'Tabby chat', last_active: 100, message_count: 2 }, route: routes.remoteTabby }
      ],
      errors: [],
      capped: [],
      unroutable: 0
    }
  }))
  const allRows = collect(
    AllRecentBrowser({ routes: [routes.remoteDefault, routes.remoteTabby], liveActivity: snap }),
    n => n.type === SessionRow
  )
  assert.equal(allRows.length, 2)
  assert.equal(allRows[0].props.liveStatus?.waiting, true)
  assert.equal(allRows[0].props.liveStatus?.subagents, 2)
  assert.equal(allRows[1].props.liveStatus, null, 'tabby row must not get default liveStatus')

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
    ? { status: 'success', data: snap }
    : { status: 'pending', data: null }
  )
  host.state.connectionId.set('') // legacy active route
  const shell = expand(NavigatorShell({}))
  const bars = collect(shell, n => n.props?.['data-live-activity-bar'] === 'true')
  assert.equal(bars.length, 1, 'NavigatorShell mounts the LiveActivityBar')
  assert.match(textOf(bars[0]), /1 needs you/)
})
