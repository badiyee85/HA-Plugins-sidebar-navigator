// preview.7: the row and project menu items that came back from v1 reach the code they name.
// (The backend calls behind Branch, Export, Where and Move have real-gateway tests in
// tests/live-backend.test.mjs; this file proves the menu entries are wired to them.)
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ProjectCard, SessionRow, getSessionColorOverride, setPluginContext
} from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ').trim()
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const session = { id: 'row-1', title: 'Row one', message_count: 4 }

function memoryContext(extra = {}) {
  const backing = new Map()
  return {
    backing,
    ctx: { storage: { get: (k, d) => (backing.has(k) ? backing.get(k) : d), set: (k, v) => backing.set(k, v), remove: k => backing.delete(k) }, os: {}, ...extra }
  }
}
function menuItem(tree, label) {
  return walk(tree).find(n => n.type === 'ContextMenuItem' && textOf(n) === label)
}

test('New window opens the chat on its own route with intent "window"', async () => {
  resetRouteMocks()
  setQueryMock(null)
  menuItem(SessionRow({ session, route }), 'New window').props.onSelect()
  await settle()
  assert.equal(host.lastOpenedSession?.sessionId, 'row-1')
  assert.equal(host.lastOpenedSession?.options.intent, 'window')
  assert.equal(host.lastOpenedSession?.options.profile, 'default')
})

test('Mark as unread stores the mark for this route, and the menu then offers Mark as read', async () => {
  const { ctx, backing } = memoryContext()
  setPluginContext(ctx)
  resetRouteMocks()
  await menuItem(SessionRow({ session, route }), 'Mark as unread').props.onSelect()
  const stored = [...backing.entries()].find(([k]) => k.includes('unread'))
  assert.deepEqual(stored?.[1], ['row-1'], `unread list stored (${JSON.stringify([...backing.keys()])})`)
  assert.equal(host.lastNotification.message, 'Marked unread in Navigator')
  assert.ok(menuItem(SessionRow({ session, route }), 'Mark as read'), 'a fresh row reads the stored mark')
})

test('Appearance stores the colour per route and mirrors it to the sidebar of the active agent', () => {
  const { ctx } = memoryContext()
  setPluginContext(ctx)
  const colours = []
  const prior = host.sessions
  host.sessions = { setColor: (id, colour) => colours.push([id, colour]) }
  try {
    const swatches = walk(SessionRow({ session, route })).find(n => n.type === 'ColorSwatches')
    assert.ok(swatches, 'the Appearance submenu holds the colour swatches')
    swatches.props.onChange('#3366ff')
    assert.equal(getSessionColorOverride('row-1', route), '#3366ff')
    assert.deepEqual(colours, [['row-1', '#3366ff']])
    swatches.props.onChange(null)
    assert.equal(getSessionColorOverride('row-1', route), null, 'No color clears it')
  } finally {
    host.sessions = prior
  }
})

test('Branch and Export send their backend calls on the row’s route', async () => {
  resetRouteMocks()
  const calls = []
  let live = []
  setRouteMockHandler((method, params) => {
    calls.push(method)
    if (method === 'session.branch_stored') return { stored_session_id: 'row-1-copy' }
    if (method === 'session.active_list') return { sessions: live }
    if (method === 'session.resume') {
      live = [{ id: 'rt-row-1', session_key: 'row-1', status: 'idle', started_at: 100, last_active: 100 }]
      return { session_id: 'rt-row-1' }
    }
    if (method === 'session.history') return { messages: [{ role: 'user', text: 'hi' }] }
    return {}
  })
  const clicked = []
  const priorDocument = globalThis.document
  globalThis.document = { createElement: () => ({ click() { clicked.push(this.download) } }) }
  try {
    menuItem(SessionRow({ session, route }), 'Branch').props.onSelect()
    await settle()
    assert.ok(calls.includes('session.branch_stored'), `branch sent (${calls})`)
    assert.equal(host.lastOpenedSession?.sessionId, 'row-1-copy', 'the branch opens')

    calls.length = 0
    menuItem(SessionRow({ session, route }), 'Export').props.onSelect()
    await settle()
    assert.deepEqual(calls, ['session.active_list', 'session.resume', 'session.history', 'session.active_list', 'session.close'])
    assert.equal(clicked.length, 1, 'one JSON file is offered for download')
    assert.match(clicked[0], /^row-one-row-1\.json$/)
  } finally {
    globalThis.document = priorDocument
    resetRouteMocks()
  }
})

test('project menu: Open Cockpit navigates to the project, Copy path copies its folder', async () => {
  const copied = []
  const { ctx } = memoryContext({ os: { writeClipboard: async value => { copied.push(value); return true } } })
  setPluginContext(ctx)
  resetRouteMocks()
  setQueryMock(() => ({ status: 'pending', data: null }))
  const project = { id: 'alpha', label: 'Alpha', path: '/home/p/alpha', sessionCount: 0, previewSessions: [] }
  try {
    const card = ProjectCard({ project, allProjects: [project], currentId: '', filterQuery: '', route })
    menuItem(card, 'Open Cockpit').props.onSelect()
    assert.equal(host.lastNavigated, '/cockpit?project=alpha')
    menuItem(card, 'Copy path').props.onSelect()
    await settle()
    assert.deepEqual(copied, ['/home/p/alpha'])
  } finally {
    setQueryMock(null)
  }
})
