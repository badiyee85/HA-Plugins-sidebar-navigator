// A component must call the same hooks in the same order on every render, or
// React throws ("Rendered more hooks than during the previous render") and the
// row, and the Navigator under it, goes blank. SessionRow once read the focused
// busy flag with a hook that only ran while its own session was the focused one,
// so opening a session changed the hook count of that row.
import assert from 'node:assert/strict'
import test from 'node:test'
import { ProjectCard, SessionRow, focusAtom } from '../desktop-plugin/desktop/plugin.js'
import { host, setQueryMock } from './sdk-stub.mjs'
import { hookSequence, storeReadsWithoutStore } from './hook-counter.mjs'

const route = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const session = { id: 'sess-1', title: 'Hook order fixture', message_count: 2 }

function render({ focused, focusedBusy, busyBySession = {} }) {
  focusAtom.set(focused ? session.id : '')
  host.state.busy?.set(focusedBusy)
  host.state.busyBySession.set(busyBySession)
  let tree
  const hooks = hookSequence(() => { tree = SessionRow({ session, focused, route, allProjects: [] }) })
  return { hooks, tree, missingStores: storeReadsWithoutStore() }
}

function showsBusy(node) {
  if (!node || typeof node !== 'object') return false
  if (Array.isArray(node)) return node.some(showsBusy)
  // The running sprite (until 3.0.0-dev the moving border).
  if (node.props?.state === 'working') return true
  return showsBusy(node.props?.children)
}

test('SessionRow calls the same hooks whether or not its session is the focused one', () => {
  const idle = render({ focused: false, focusedBusy: false })
  const focused = render({ focused: true, focusedBusy: false })
  const focusedAndBusy = render({ focused: true, focusedBusy: true })
  const notFocusedButBusy = render({ focused: false, focusedBusy: true })

  assert.ok(idle.hooks.length > 0, 'the render recorded its hooks')
  for (const other of [focused, focusedAndBusy, notFocusedButBusy]) {
    assert.deepEqual(other.hooks, idle.hooks)
    assert.equal(other.missingStores, 0)
  }
})

test('SessionRow still shows activity for the focused session and for a per-session busy flag', () => {
  assert.equal(showsBusy(render({ focused: true, focusedBusy: true }).tree), true, 'focused session that is busy')
  assert.equal(showsBusy(render({ focused: true, focusedBusy: false }).tree), false, 'focused session that is idle')
  assert.equal(showsBusy(render({ focused: false, focusedBusy: true }).tree), false, 'busy focus belongs to another session')
  assert.equal(showsBusy(render({ focused: false, focusedBusy: false, busyBySession: { [session.id]: true } }).tree), true, 'per-session flag')
})

test('SessionRow keeps its hook order on a Desktop that has no focused busy flag', () => {
  const original = host.state.busy
  try {
    delete host.state.busy
    const idle = render({ focused: false, focusedBusy: false })
    const focused = render({ focused: true, focusedBusy: false })
    assert.deepEqual(focused.hooks, idle.hooks)
    assert.equal(showsBusy(focused.tree), false)
    // The real useValue throws on a missing store, so the row needs its own stand-in atom.
    assert.equal(idle.missingStores + focused.missingStores, 0, 'every hook read got a store')
  } finally {
    host.state.busy = original
  }
})


// preview.8 (N1): an older Desktop has no host.state.busyBySession. The real useValue throws on a
// missing store, so every row and project card (and the Navigator under them) went blank.
test('SessionRow and ProjectCard read no missing store on a Desktop without busyBySession', () => {
  const original = host.state.busyBySession
  setQueryMock(() => ({ status: 'pending', data: null }))
  try {
    delete host.state.busyBySession
    hookSequence(() => SessionRow({ session, focused: false, route, allProjects: [] }))
    assert.equal(storeReadsWithoutStore(), 0, 'SessionRow')
    const project = { id: 'p', label: 'P', path: '/p', sessionCount: 1, previewSessions: [session] }
    hookSequence(() => ProjectCard({ project, allProjects: [project], currentId: '', filterQuery: '', route }))
    assert.equal(storeReadsWithoutStore(), 0, 'ProjectCard')
  } finally {
    host.state.busyBySession = original
    setQueryMock(null)
  }
})
