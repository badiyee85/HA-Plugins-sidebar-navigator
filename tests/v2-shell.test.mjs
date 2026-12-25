// Shell contract tests: the Chats tab holds All agents (default), Projects and Timeline of the
// public line, beside the Decisions and Notes tabs of the preview line.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, * as pluginModule from '../desktop-plugin/desktop/plugin.js'
const {
  NavigatorShell, SessionRow, AllRecentBrowser, LiveActivityBar, ProfileSelector, WhereDialog,
  ProjectBrowser, SessionBrowser, SavedViewsBar, BulkBar, browseStateAtom, selectionAtom, viewAtom,
  whereStateAtom, closeWhereDialog
} = pluginModule
import { host, queryClient, resetRouteMocks, setQueryMock, setRouteMockHandler } from '@hermes/plugin-sdk'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ')
const count = (nodes, type) => nodes.filter(n => n.type === type).length

const route = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const writer = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }

test('v2 shell: All agents is the default view, with the live bar and the v1 view switch', () => {
  host.listPersistedSessions = host.listPersistedSessions || (async () => ({ sessions: [] }))
  viewAtom.set('all')
  const nodes = walk(NavigatorShell({}))
  assert.equal(count(nodes, AllRecentBrowser), 1, 'All agents list')
  assert.equal(count(nodes, LiveActivityBar), 1, 'live "needs you" bar stays')
  assert.equal(count(nodes, ProfileSelector), 0, 'All agents needs no profile selector')
  assert.equal(count(nodes, SavedViewsBar), 0, 'saved views belong to one agent (as in v1)')
  assert.equal(count(nodes, WhereDialog), 1, 'the Where chooser is mounted (closed)')
  const labels = nodes.filter(n => n.type === 'button').map(n => textOf(n).trim())
  for (const label of ['All agents', 'Projects', 'Timeline']) assert.ok(labels.includes(label), `${label} switch (${labels})`)
  const select = nodes.find(n => n.type === 'button' && /^Bulk actions work on one agent/.test(n.props.title || ''))
  assert.equal(select?.props.disabled, true, 'bulk select is off in All agents, as in v1')
  assert.doesNotMatch(textOf({ props: { children: nodes } }), /preview|\bv2\b/i, 'one product, no preview label')
})

test('v2 shell: Projects and Timeline show the chosen profile, its saved views and the select button', () => {
  browseStateAtom.set({ manual: true, selected: writer, unavailable: null })
  try {
    for (const [view, browser] of [['projects', ProjectBrowser], ['sessions', SessionBrowser]]) {
      viewAtom.set(view)
      const nodes = walk(NavigatorShell({}))
      assert.equal(count(nodes, browser), 1, `${view}: its browser`)
      assert.equal(nodes.find(n => n.type === browser).props.route, writer, `${view}: on the chosen profile`)
      assert.equal(count(nodes, AllRecentBrowser), 0)
      assert.equal(count(nodes, ProfileSelector), 1, `${view}: profile selector`)
      assert.equal(nodes.find(n => n.type === SavedViewsBar)?.props.route, writer, `${view}: saved views of that profile`)
      const select = nodes.find(n => n.type === 'button' && /^Select sessions for bulk actions/.test(n.props.title || ''))
      assert.equal(select?.props.disabled, false, `${view}: bulk select is on`)
      assert.ok(!nodes.some(n => n.type === 'button' && /\bPinned\b/.test(textOf(n))), `${view}: no Pinned toggle (it filters All agents only)`)
    }
    selectionAtom.set({ active: true, routeKey: '', ids: [] })
    const nodes = walk(NavigatorShell({}))
    assert.equal(nodes.find(n => n.type === BulkBar)?.props.route, writer, 'select mode shows the bulk bar for the chosen profile')
  } finally {
    selectionAtom.set({ active: false, routeKey: '', ids: [] })
    browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    viewAtom.set('all')
  }
})

test('v1 features are back in the module (saved views, bulk select)', () => {
  for (const name of ['SavedViewsBar', 'SaveViewDialog', 'BulkBar', 'BulkTagDialog', 'SelectBox', 'bulkMutate', 'bulkTag',
    'saveView', 'getSavedViews', 'sanitizeViews', 'selectionAtom', 'selectionFor', 'toggleSelection']) {
    assert.equal(name in pluginModule, true, `${name} is exported`)
  }
})

const rowSession = { id: 's1', title: 'One', message_count: 2, cwd: '/home/p/alpha' }

// The top-level entries of the row menu (a submenu counts by its trigger text).
function topMenu(row) {
  const content = walk(row).find(n => n.type === 'ContextMenuContent')
  return [content.props.children].flat(Infinity).filter(n => n && typeof n === 'object')
}
const entryText = n => (n.type === 'ContextMenuSub' ? textOf(walk(n).find(c => c.type === 'ContextMenuSubTrigger')) : textOf(n)).trim()
const moveSub = row => topMenu(row).find(n => n.type === 'ContextMenuSub' && entryText(n) === 'Move to project')

test('row menu: the full v1 menu is back (v1 README "Session menu" list, plus the Where chooser)', () => {
  setQueryMock(null)
  const entries = topMenu(SessionRow({ session: rowSession, route })).filter(n => n.type !== 'ContextMenuSeparator')
  assert.deepEqual(entries.map(entryText), [
    'New window', 'Rename…', 'Pin', 'Mark as unread', 'Appearance', 'Copy ID', 'Tags…',
    'New session (choose location)…', 'Branch', 'Export', 'Move to project', 'Archive', 'Delete'
  ])
  const inProject = topMenu(SessionRow({ session: rowSession, route, project: { id: 'p1', label: 'Alpha', path: '/home/p/alpha' } }))
    .filter(n => n.type !== 'ContextMenuSeparator').map(entryText)
  assert.ok(inProject.includes('New session in Alpha'), 'a row inside a project offers its fast path')
})

test('v2 Move to project: no project read until the submenu opens; then the row’s own agent', () => {
  const seen = []
  setQueryMock(options => { seen.push(options); return { status: 'pending', data: null } })
  try {
    const row = SessionRow({ session: rowSession, route, allProjects: [] })
    const projectReads = seen.filter(o => o.queryKey.includes('projects-list'))
    assert.equal(projectReads.length, 1, 'one project query is declared')
    assert.equal(projectReads[0].enabled, false, 'it does not run just because the row is shown')
    assert.ok(projectReads[0].queryKey.includes(route.profile), 'it is keyed to the row’s own agent')
    assert.equal(typeof moveSub(row).props.onOpenChange, 'function', 'opening the submenu switches the read on')
  } finally {
    setQueryMock(null)
  }
})

test('v2 Move to project lists the agent’s other projects and moves the chat on its own route', async () => {
  resetRouteMocks()
  const projects = [
    { id: 'alpha', label: 'Alpha', path: '/home/p/alpha' },
    { id: 'beta', label: 'Beta', path: '/home/p/beta' },
    { id: 'home', label: 'Home', isNoProject: true }
  ]
  setQueryMock(options => (options.queryKey.includes('projects-list') ? { status: 'success', data: { projects } } : { status: 'pending', data: null }))
  const calls = []
  setRouteMockHandler((method, params, meta) => { calls.push([method, params, meta?.route?.profile]); return method === 'session.active_list' ? { sessions: [] } : {} })
  const invalidated = []
  const original = queryClient.invalidateQueries
  queryClient.invalidateQueries = async q => { invalidated.push(q.queryKey) }
  try {
    const sub = moveSub(SessionRow({ session: rowSession, route, allProjects: [] }))
    const choices = walk(sub).filter(n => n.type === 'ContextMenuItem')
    assert.deepEqual(choices.map(n => n.props.children), ['Beta'], 'the current project and Home are not offered')
    choices[0].props.onSelect()
    await new Promise(r => setTimeout(r, 10))
    const move = calls.find(c => c[0] === 'session.workspace.move')
    assert.ok(move, `move sent (${JSON.stringify(calls)})`)
    assert.deepEqual(move[1], { session_key: 's1', cwd: '/home/p/beta' })
    assert.ok(invalidated.some(k => k[0] === plugin.id && k[1] === 'all-recent'), 'the all-agents list refreshes at once')
  } finally {
    queryClient.invalidateQueries = original
    setQueryMock(null)
    resetRouteMocks()
  }
})

test('Where chooser opened from a row of another agent lists THAT agent’s projects (v1 read the chosen profile’s)', () => {
  const seen = []
  setQueryMock(options => { seen.push(options); return { status: 'pending', data: null } })
  browseStateAtom.set({ manual: true, selected: route, unavailable: null })
  try {
    viewAtom.set('all')
    const rowMenu = topMenu(SessionRow({ session: rowSession, route: writer }))
    rowMenu.find(n => entryText(n) === 'New session (choose location)…').props.onSelect()
    assert.deepEqual(whereStateAtom.get(), { open: true, route: writer })
    seen.length = 0
    const nodes = walk(NavigatorShell({}))
    const dialog = nodes.find(n => n.type === WhereDialog)
    assert.equal(dialog.props.route, writer, 'the dialog creates the chat on the row’s agent')
    const read = seen.find(o => o.queryKey.includes('projects-list'))
    assert.ok(read, 'the chooser declares a project read')
    assert.equal(read.enabled, true, 'it runs while the chooser is open')
    assert.ok(read.queryKey.includes('writer') && !read.queryKey.includes('default'), `keyed to the row’s agent (${read.queryKey})`)
  } finally {
    closeWhereDialog()
    browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    setQueryMock(null)
  }
})

test('the plugin registers under the public identity: id, route, palette ids and labels', () => {
  assert.equal(plugin.id, 'ha-sidebar-navigator')
  assert.equal(plugin.name, 'Sidebar Navigator')
  const registered = []
  const mem = new Map()
  plugin.register({
    storage: { get: k => mem.get(k), set: (k, v) => mem.set(k, v), remove: k => mem.delete(k) },
    os: {},
    register: c => registered.push(c)
  })
  const paths = registered.map(c => c.data?.path).filter(Boolean)
  assert.ok(paths.length > 0 && paths.every(p => p === '/navigator'), `paths: ${paths}`)
  const paletteIds = registered.filter(c => c.data?.id).map(c => c.data.id)
  assert.deepEqual(paletteIds.sort(), ['navigator.all-recent', 'navigator.open', 'navigator.pinned'])
  assert.equal(registered.find(c => c.id === 'navigator-nav').data.label, 'Navigator')
  assert.equal(registered.find(c => c.id === 'navigator-pane').title, 'Navigator')
})
