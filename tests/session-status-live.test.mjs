// Live status on a session row, asserted through the plugin's own SessionRow.
//
// Desktop keeps one status store, keyed by stored chat id and fed from the machine
// the window is connected to. `SessionStatusDot` reads it. Until v0.10.1 the row drew
// that dot only for a route with `mode: 'local'`, so a Desktop connected to a remote
// Hermes showed a neutral grey dot on every row. These tests render the row once per
// route type, because a branch on the route type hides the feature on the type the
// suite never renders.
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import { SessionRow, focusAtom, isWindowMachineRoute, setSessionColorOverride } from '../desktop-plugin/desktop/plugin.js'
import { SessionStatusDot, host } from './sdk-stub.mjs'

const WINDOW_CONNECTION = 'conn-remote-window'
const OTHER_CONNECTION = 'conn-remote-other'

const routes = {
  legacy: { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' },
  local: { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' },
  remoteWindow: { connectionId: WINDOW_CONNECTION, mode: 'remote', profile: 'default', targetProfile: 'default' },
  remoteWindowOtherAgent: { connectionId: WINDOW_CONNECTION, mode: 'remote', profile: 'writer', targetProfile: 'writer' },
  remoteOther: { connectionId: OTHER_CONNECTION, mode: 'remote', profile: 'default', targetProfile: 'default' }
}
const session = { id: 'stored-1', title: 'Status fixture', message_count: 2 }

const defaults = {
  connectionId: host.state.connectionId.get(),
  owner: host.state.focusedSessionOwner.get()
}

afterEach(() => {
  host.state.connectionId.set(defaults.connectionId)
  host.state.focusedSessionOwner.set(defaults.owner)
  host.state.busy.set(false)
  host.state.busyBySession.set({})
  focusAtom.set('')
})

function find(node, match) {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, match)
      if (hit) return hit
    }
    return null
  }
  return match(node) ? node : find(node.props?.children, match)
}

// What the row draws in its status slot: the indicator component, rendered.
function statusMark(tree) {
  const indicator = find(tree, node => typeof node.type === 'function' && node.type.name === 'SessionStatusIndicator')
  assert.ok(indicator, 'the row has a status indicator')
  return indicator.type(indicator.props)
}

// The mark of a chat that works: the running sprite (until 3.0.0-dev the moving border).
const showsWork = tree => Boolean(find(tree, node => node.props?.state === 'working'))

// A Desktop window that is connected to a remote Hermes.
function onRemoteWindow() {
  host.state.connectionId.set(WINDOW_CONNECTION)
}

function row(route, { focused = false } = {}) {
  return SessionRow({ session, focused, route, allProjects: [] })
}

test('a chat on the remote machine the window is connected to shows the official status dot', () => {
  onRemoteWindow()
  const mark = statusMark(row(routes.remoteWindow))
  assert.equal(mark.type, SessionStatusDot, 'the row draws SessionStatusDot, not its own neutral dot')
  assert.equal(mark.props.storedSessionId, session.id, 'keyed by the stored chat id, as the status store is')
  assert.equal(mark.props.session, session)
})

test('another agent on the window machine shows the official status dot too', () => {
  onRemoteWindow()
  assert.equal(statusMark(row(routes.remoteWindowOtherAgent)).type, SessionStatusDot)
})

test('local and legacy routes keep the official status dot', () => {
  for (const name of ['legacy', 'local']) {
    assert.equal(statusMark(row(routes[name])).type, SessionStatusDot, name)
  }
  onRemoteWindow()
  for (const name of ['legacy', 'local']) {
    assert.equal(statusMark(row(routes[name])).type, SessionStatusDot, `${name}, window on a remote machine`)
  }
})

test('a chat on a machine the window is not connected to keeps the neutral dot and the Navigator colour', () => {
  onRemoteWindow()
  const plain = statusMark(row(routes.remoteOther))
  assert.equal(plain.type, 'span', 'Desktop holds no status for that machine')
  assert.equal(plain.props.style, undefined)

  setSessionColorOverride(session.id, 'rgb(1, 2, 3)', routes.remoteOther)
  try {
    const coloured = statusMark(row(routes.remoteOther))
    assert.equal(coloured.type, 'span')
    assert.equal(coloured.props.style.backgroundColor, 'rgb(1, 2, 3)')
  } finally {
    setSessionColorOverride(session.id, null, routes.remoteOther)
  }
})

test('a remote route is not the window machine while the window is on another connection', () => {
  assert.equal(isWindowMachineRoute(routes.remoteWindow), false, 'window is local in the stub by default')
  assert.equal(statusMark(row(routes.remoteWindow)).type, 'span')
  onRemoteWindow()
  assert.equal(isWindowMachineRoute(routes.remoteWindow), true)
  assert.equal(isWindowMachineRoute(routes.remoteOther), false)
  assert.equal(isWindowMachineRoute(null), false)
})

test('the window connection is also read from host.activeConnectionId when Desktop publishes none', () => {
  host.state.connectionId.set(null)
  assert.equal(statusMark(row(routes.remoteWindow)).type, 'span', 'no connection id known at all')
  host.activeConnectionId = () => WINDOW_CONNECTION
  try {
    assert.equal(statusMark(row(routes.remoteWindow)).type, SessionStatusDot)
    assert.equal(statusMark(row(routes.remoteOther)).type, 'span')
    host.activeConnectionId = () => { throw new Error('gateway not ready') }
    assert.equal(statusMark(row(routes.remoteWindow)).type, 'span', 'a failing read is no connection, not a crash')
  } finally {
    delete host.activeConnectionId
  }
})

test('the focused chat shows its activity on a remote window machine', () => {
  onRemoteWindow()
  host.state.focusedSessionOwner.set({ connectionId: WINDOW_CONNECTION, profile: 'default' })
  focusAtom.set(session.id)

  host.state.busy.set(true)
  assert.equal(showsWork(row(routes.remoteWindow, { focused: true })), true, 'focused and in a turn')

  host.state.busy.set(false)
  assert.equal(showsWork(row(routes.remoteWindow, { focused: true })), false, 'focused and idle')

  host.state.busy.set(true)
  focusAtom.set('another-chat')
  assert.equal(showsWork(row(routes.remoteWindow, { focused: false })), false, 'the turn belongs to another chat')
})
