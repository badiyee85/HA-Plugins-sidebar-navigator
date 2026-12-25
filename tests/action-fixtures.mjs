// Shared fixtures for the tests of actions that change a chat (0.12.2): routes, a small gateway
// with the rules that matter, and helpers to reach a row's menu. Case ids in the test names
// (A1, B2 …) are those of docs/FIX-BRIEF-0.12.2.md.
import { SessionRow, selectionAtom } from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'

export const legacy = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
export const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
export const machineB = { connectionId: 'machine-b', mode: 'remote', profile: 'work', targetProfile: 'work' }
export const EMPTY = { active: false, routeKey: '', ids: [] }
export const settle = () => new Promise(resolve => setTimeout(resolve, 25))

export function find(node, predicate, hits = []) {
  if (!node || typeof node !== 'object') return hits
  if (Array.isArray(node)) {
    for (const kid of node) find(kid, predicate, hits)
    return hits
  }
  if (predicate(node)) hits.push(node)
  return find(node.props?.children, predicate, hits)
}
export const says = (node, label) => find(node, n => n.props?.children === label).length > 0
export const menuItem = (session, route, label) =>
  find(SessionRow({ session, focused: false, allProjects: [], route }), n => n.type === 'ContextMenuItem' && says(n, label))[0]

// The gateway rules that matter here: title and history take a live runtime id only, archive also
// takes a stored id, a second resume of a live chat returns the same runtime and moves
// `last_active`, and close ends it for everybody.
export function fakeGateway({ live = {}, refuse = {}, during = {} } = {}) {
  let clock = 100
  const runtimes = new Map()
  const state = { calls: [], archived: [], hidden: [], deleted: [], runtimes }
  const start = (key, status = 'idle') => {
    clock += 1
    runtimes.set(`rt-${key}`, { id: `rt-${key}`, session_key: key, status, started_at: clock, last_active: clock })
    return runtimes.get(`rt-${key}`)
  }
  for (const [key, status] of Object.entries(live)) start(key, status)
  state.resume = key => {
    const known = runtimes.get(`rt-${key}`)
    if (!known) return start(key)
    clock += 1
    known.last_active = clock
    return known
  }
  state.sent = method => state.calls.filter(call => call[0] === method).map(call => call[1])
  setRouteMockHandler(async (method, params) => {
    state.calls.push([method, params])
    if (refuse[method]) throw new Error(refuse[method])
    during[method]?.(state)
    const needsRuntime = ['session.title', 'session.history'].includes(method)
    if (needsRuntime && !runtimes.has(params.session_id)) throw new Error('session not found')
    if (method === 'session.active_list') return { sessions: [...runtimes.values()].map(row => ({ ...row })) }
    if (method === 'session.resume') return { session_id: state.resume(params.session_id).id }
    if (method === 'session.close') return { closed: runtimes.delete(params.session_id) }
    // Whose chat is open? As Hermes since 0.21.6 answers; this gateway has one profile.
    if (method === 'session.archive' && !params.session_id) throw new Error('session_id required')
    if (method === 'config.get' && params.key === 'profile') return { home: '/dummy', display: '~/.hermes' }
    if (method === 'session.status') return { output: `Hermes TUI Status\n\nSession ID: ${runtimes.get(params.session_id)?.session_key}\nPath: ~/.hermes\nTitle: Path: /x` }
    if (method === 'session.archive') state.archived.push(runtimes.get(params.session_id)?.session_key ?? params.session_id)
    if (method === 'session.set_hidden') state.hidden.push(params.session_id)
    if (method === 'session.delete') {
      // As tui_gateway/methods_session.py: any open chat is refused, idle or not.
      if (runtimes.has(`rt-${params.session_id}`)) throw new Error('cannot delete an active session')
      state.deleted.push(params.session_id)
    }
    if (method === 'session.history') return { messages: [{ role: 'user', text: 'dummy' }] }
    return {}
  })
  return state
}

export function reset() {
  resetRouteMocks()
  selectionAtom.set(EMPTY)
  host.state.busyBySession.set({})
}
