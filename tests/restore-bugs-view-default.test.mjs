// preview.8 (B11): the first view is chosen when the Navigator renders, not when the module loads.
// A Desktop that publishes host.listPersistedSessions after the plugin module is evaluated must
// still open on All agents. Own file: the module must load while the host lacks the function.
import assert from 'node:assert/strict'
import test from 'node:test'
import { host, setQueryMock } from './sdk-stub.mjs'

delete host.listPersistedSessions
const nav = await import('../desktop-plugin/desktop/plugin.js')

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const pressed = tree => tree.find(n => n.type === 'button' && n.props?.['aria-pressed'] === true && ['All agents', 'Projects', 'Timeline'].includes(n.props.children))?.props.children

test('B11: without listPersistedSessions the Navigator opens on Projects (unchanged)', () => {
  setQueryMock(() => ({ status: 'pending', data: null }))
  try {
    assert.equal(pressed(walk(nav.NavigatorShell({}))), 'Projects')
  } finally {
    setQueryMock(null)
  }
})

test('B11: a host that gets listPersistedSessions after the module loaded opens on All agents', () => {
  setQueryMock(() => ({ status: 'pending', data: null }))
  host.listPersistedSessions = async () => ({ sessions: [] })
  try {
    const tree = walk(nav.NavigatorShell({}))
    assert.equal(pressed(tree), 'All agents')
    assert.ok(tree.some(n => n.type === nav.AllRecentBrowser), 'the all-agents list renders')
  } finally {
    delete host.listPersistedSessions
    setQueryMock(null)
  }
})

test('B11: a view the user picked stays picked', () => {
  setQueryMock(() => ({ status: 'pending', data: null }))
  host.listPersistedSessions = async () => ({ sessions: [] })
  try {
    nav.viewAtom.set('sessions')
    assert.equal(pressed(walk(nav.NavigatorShell({}))), 'Timeline')
  } finally {
    delete host.listPersistedSessions
    setQueryMock(null)
  }
})
