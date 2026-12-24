// The list of machines and profiles (the route catalogue): a machine that goes away and comes back,
// and a read of the list that fails.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock } from '@hermes/plugin-sdk'
import { renderWith, setEffectRunner } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const settle = () => new Promise(resolve => setTimeout(resolve, 10))
const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const machine2 = { connectionId: 'machine2', mode: 'remote', profile: 'default', targetProfile: 'default' }
const NO_CHOICE = { manual: false, selected: null, unavailable: null }

test('M12 a chosen profile that was away is selected again when it comes back', () => {
  let state = { manual: true, selected: machine2, unavailable: null }
  for (const routes of [[], [local], []]) {
    state = nav.reconcileBrowseState(state, routes, 'local', 'default')
    assert.deepEqual(state, { manual: true, selected: null, unavailable: machine2 }, 'the choice is kept over several reads')
  }
  assert.deepEqual(nav.reconcileBrowseState(state, [local, machine2], 'local', 'default'), { manual: true, selected: machine2, unavailable: null })
  // The same name on another backend is not the profile that the user chose.
  const other = { ...machine2, targetProfile: 'someone-else' }
  assert.equal(nav.reconcileBrowseState(state, [other], 'local', 'default').selected, null)
})

/** The shell with one mounted state, on a Desktop whose machine list the test controls. */
async function withShell(run) {
  const prior = { list: host.listPersistedSessions, routes: host.profileRoutes, view: nav.viewAtom.get() }
  const machines = { reads: 0, answer: async () => [local, machine2] }
  host.listPersistedSessions = async () => ({ sessions: [] })
  host.profileRoutes = async () => { machines.reads += 1; return machines.answer() }
  nav.browseStateAtom.set(NO_CHOICE)
  const slots = []
  const effects = []
  const render = () => {
    setQueryMock(() => ({ status: 'pending' }))
    setEffectRunner(effect => effects.push(effect))
    try {
      return renderWith(slots, () => nav.NavigatorShell({}))
    } finally {
      setEffectRunner(null)
      setQueryMock(null)
    }
  }
  const mount = async () => { render(); effects.splice(0).forEach(effect => effect()); await settle() }
  const refresh = async () => {
    walk(render()).find(n => n.type === 'button' && /^Refresh chats from all agents/.test(n.props.title || '')).props.onClick()
    await settle()
  }
  const list = () => walk(render()).find(n => n.type === nav.AllRecentBrowser)
  const words = () => {
    setQueryMock(() => ({ status: 'success', data: { rows: [] } }))
    try { return textOf(nav.AllRecentBrowser(list().props)) } finally { setQueryMock(null) }
  }
  try {
    await run({ machines, mount, refresh, list, words, render })
  } finally {
    nav.browseStateAtom.set(NO_CHOICE)
    nav.viewAtom.set(prior.view)
    Object.assign(host, { listPersistedSessions: prior.list, profileRoutes: prior.routes })
    resetRouteMocks()
  }
}

test('M1 Refresh in All agents reads the machines again: one that was offline comes back', () => withShell(async s => {
  nav.viewAtom.set('all')
  s.machines.answer = async () => [local]
  await s.mount()
  assert.deepEqual(s.list().props.routes, [local])
  s.machines.answer = async () => [local, machine2]
  const before = s.machines.reads
  await s.refresh()
  assert.equal(s.machines.reads, before + 1)
  assert.deepEqual(s.list().props.routes, [local, machine2])
}))

test('M1 a failed read of the machines shows its error, and Refresh recovers', () => withShell(async s => {
  nav.viewAtom.set('all')
  s.machines.answer = async () => { throw new Error('gateway offline') }
  await s.mount()
  assert.match(s.words(), /Couldn’t load the agents: gateway offline/)
  assert.doesNotMatch(s.words(), /Loading agents/)
  s.machines.answer = async () => []
  await s.refresh()
  assert.match(s.words(), /No profile routes are currently available\. Try refresh\./, 'one full stop')
  s.machines.answer = async () => [local]
  await s.refresh()
  assert.deepEqual(s.list().props.routes, [local])
  assert.doesNotMatch(s.words(), /gateway offline/)
}))

test('M1 a Refresh that fails keeps the machines on the screen and says so; the chosen profile stays', () => withShell(async s => {
  nav.viewAtom.set('all')
  await s.mount()
  nav.browseStateAtom.set({ manual: true, selected: machine2, unavailable: null })
  s.machines.answer = async () => { throw new Error('gateway offline') }
  await s.refresh()
  assert.deepEqual(s.list().props.routes, [local, machine2])
  assert.match(s.words(), /Couldn’t read the list of machines again: gateway offline/)
  assert.deepEqual(nav.browseStateAtom.get().selected, machine2)
  nav.viewAtom.set('projects')
  const selector = walk(s.render()).find(n => n.type === nav.ProfileSelector)
  assert.match(textOf(nav.ProfileSelector(selector.props)), /gateway offline/)
}))
