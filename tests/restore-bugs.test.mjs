// preview.8: the faults found when the views of the public line came back. Each test acts at the user boundary (a click handler, a
// palette action, a rendered row) and fails on the commit before its fix.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { renderWith } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ').trim()

function memoryStorage() {
  const backing = new Map()
  return { backing, storage: { get: (k, d) => (backing.has(k) ? backing.get(k) : d), set: (k, v) => backing.set(k, v), remove: k => backing.delete(k) } }
}

const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const EMPTY = { active: false, routeKey: '', ids: [] }

test('B6: "Recent Chats From All Agents" from the Decisions tab opens the Chats tab on All agents', () => {
  const registered = []
  const { storage } = memoryStorage()
  nav.default.register({ storage, os: {}, register: c => registered.push(c) })
  const action = registered.find(c => c.data?.id === 'navigator.all-recent').data
  const prior = host.navigate
  host.navigate = path => { host.lastNavigated = path }
  try {
    for (const tab of ['decisions', 'notes']) {
      nav.navTabAtom.set(tab)
      nav.viewAtom.set('projects')
      action.run()
      assert.equal(nav.navTabAtom.get(), 'chats', `from the ${tab} tab the list shows`)
      assert.equal(nav.viewAtom.get(), 'all')
      assert.equal(host.lastNavigated, '/navigator')
    }
  } finally {
    host.navigate = prior
    nav.navTabAtom.set('chats')
  }
})

test('B1: "Select all" in the Timeline ticks only the rows that show, not the ones behind "Show more"', () => {
  const sessions = Array.from({ length: 150 }, (_, i) => ({ id: `s${i}`, title: `T${i}`, message_count: 2, last_active: 1000 - i }))
  setQueryMock(o => (o.queryKey.includes('sessions') ? { status: 'success', data: { sessions } } : { status: 'success', data: { projects: [] } }))
  try {
    nav.selectionAtom.set({ active: true, routeKey: '', ids: [] })
    const tree = walk(nav.SessionBrowser({ route: local }))
    const shown = tree.filter(n => n.type === nav.SessionRow).map(n => n.props.session.id)
    assert.equal(shown.length, 100, 'one page of rows shows')
    const box = tree.find(n => n.type === nav.SelectBox)
    assert.ok(box, 'the select-all box shows in select mode')
    box.props.onToggle()
    assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), local), shown, 'exactly the shown rows are ticked')
    // Ticked again (all shown rows ticked): it clears them.
    walk(nav.SessionBrowser({ route: local })).find(n => n.type === nav.SelectBox).props.onToggle()
    assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), local), [])
  } finally {
    nav.selectionAtom.set(EMPTY)
    setQueryMock(null)
  }
})

test('B1: "Select all" in a project card ticks only the rows that show', () => {
  const previewSessions = Array.from({ length: 150 }, (_, i) => ({ id: `p${i}`, title: `P${i}`, message_count: 2 }))
  const project = { id: 'alpha', label: 'Alpha', path: '/home/p/alpha', sessionCount: 150, previewSessions }
  setQueryMock(() => ({ status: 'pending', data: null }))
  try {
    nav.selectionAtom.set({ active: true, routeKey: '', ids: [] })
    const tree = walk(nav.ProjectCard({ project, allProjects: [project], currentId: '', filterQuery: '', route: local }))
    const shown = tree.filter(n => n.type === nav.SessionRow).map(n => n.props.session.id)
    assert.equal(shown.length, 100)
    tree.find(n => n.type === nav.SelectBox).props.onToggle()
    assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), local), shown)
  } finally {
    nav.selectionAtom.set(EMPTY)
    setQueryMock(null)
  }
})

test('B1: with fewer rows than a page, "Select all" still ticks every row (unchanged)', () => {
  const sessions = Array.from({ length: 7 }, (_, i) => ({ id: `f${i}`, title: `F${i}`, message_count: 2 }))
  setQueryMock(o => (o.queryKey.includes('sessions') ? { status: 'success', data: { sessions } } : { status: 'success', data: { projects: [] } }))
  try {
    nav.selectionAtom.set({ active: true, routeKey: '', ids: [] })
    walk(nav.SessionBrowser({ route: local })).find(n => n.type === nav.SelectBox).props.onToggle()
    assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), local), sessions.map(s => s.id))
  } finally {
    nav.selectionAtom.set(EMPTY)
    setQueryMock(null)
  }
})

test('B1: a folded project card offers no select-all (its rows do not show)', () => {
  const previewSessions = Array.from({ length: 3 }, (_, i) => ({ id: `q${i}`, title: `Q${i}`, message_count: 2 }))
  const project = { id: 'beta', label: 'Beta', path: '/home/p/beta', sessionCount: 3, previewSessions }
  const props = { project, allProjects: [project], currentId: '', filterQuery: '', route: local }
  setQueryMock(() => ({ status: 'pending', data: null }))
  try {
    nav.selectionAtom.set({ active: true, routeKey: '', ids: [] })
    const slots = []
    const open = walk(renderWith(slots, () => nav.ProjectCard(props)))
    assert.ok(open.find(n => n.type === nav.SelectBox), 'control: an open card has the box')
    // Fold the card with its header, as the user does.
    open.find(n => n.type === 'div' && typeof n.props?.onClick === 'function' && String(n.props.className).includes('cursor-pointer')).props.onClick()
    const folded = walk(renderWith(slots, () => nav.ProjectCard(props)))
    assert.equal(folded.filter(n => n.type === nav.SessionRow).length, 0, 'the folded card shows no rows')
    assert.equal(folded.find(n => n.type === nav.SelectBox), undefined, 'and no box that would tick them')
  } finally {
    nav.selectionAtom.set(EMPTY)
    setQueryMock(null)
  }
})

test('B2: a row Archive on one profile leaves the ticks of another profile alone', async () => {
  const other = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }
  resetRouteMocks()
  setRouteMockHandler((method, params) => (method === 'session.active_list' ? { sessions: [] } : method === 'session.resume' ? { session_id: `rt-${params.session_id}` } : {}))
  nav.selectionAtom.set(nav.addToSelection({ active: true, routeKey: '', ids: [] }, other, ['t1', 't2']))
  try {
    await nav.archiveSession('d1', local)
    assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), other), ['t1', 't2'])
  } finally {
    nav.selectionAtom.set(EMPTY)
    resetRouteMocks()
  }
})

// B3 and B4: rows draw Navigator's unread mark and colour, and follow a change made elsewhere
// (another row of the same chat, or another Desktop window through the storage event).
function mountedRow(session, route) {
  const slots = []
  return () => walk(renderWith(slots, () => nav.SessionRow({ session, route })))
}
function registerWithStorageEvent() {
  const { storage, backing } = memoryStorage()
  const listeners = []
  const priorWindow = globalThis.window
  globalThis.window = globalThis.window || {}
  try {
    nav.default.register({ storage, os: {}, register: () => {}, addEventListener: (target, type, fn) => listeners.push([type, fn]) })
  } finally {
    if (priorWindow === undefined) delete globalThis.window
  }
  const storageEvent = listeners.find(([type]) => type === 'storage')[1]
  return { storage, backing, fireStorage: key => storageEvent({ key: `hermes.plugin.ha-sidebar-navigator.${key}` }) }
}
const titleSpan = tree => tree.find(n => n.type === 'span' && String(n.props?.className || '').includes('min-w-0 flex-1 truncate'))
const menuLabel = (tree, re) => tree.some(n => n.type === 'span' && re.test(String(n.props?.children ?? '')))

test('B3: Mark as unread draws a mark on the row, and Mark as read takes it away', async () => {
  registerWithStorageEvent()
  const session = { id: 'u-row', title: 'Unread row', message_count: 2 }
  const render = mountedRow(session, local)
  assert.equal(titleSpan(render()).props['data-unread'], undefined, 'control: no mark at first')
  await render().find(n => n.type === 'ContextMenuItem' && menuLabel(walk(n), /^Mark as unread$/)).props.onSelect()
  const marked = render()
  assert.equal(titleSpan(marked).props['data-unread'], 'true', 'the row shows the mark')
  assert.equal(titleSpan(marked).props.style?.fontWeight, 600, 'as a bold title')
  assert.ok(menuLabel(marked, /^Mark as read$/))
  await marked.find(n => n.type === 'ContextMenuItem' && menuLabel(walk(n), /^Mark as read$/)).props.onSelect()
  assert.equal(titleSpan(render()).props['data-unread'], undefined)
})

test('B3: a mark set by another row of the same chat, or by another window, shows on the next render', async () => {
  const { backing, fireStorage } = registerWithStorageEvent()
  const session = { id: 'u-two', title: 'Two rows', message_count: 2 }
  const timelineRow = mountedRow(session, local)
  const cardRow = mountedRow(session, local)
  timelineRow()
  await cardRow().find(n => n.type === 'ContextMenuItem' && menuLabel(walk(n), /^Mark as unread$/)).props.onSelect()
  assert.equal(titleSpan(timelineRow()).props['data-unread'], 'true', 'the other mounted row follows')
  // Another Desktop window clears it: the storage changes under us and the event arrives.
  const key = [...backing.keys()].find(k => k.startsWith('unread.'))
  backing.delete(key)
  fireStorage(key)
  const after = timelineRow()
  assert.equal(titleSpan(after).props['data-unread'], undefined, 'the row follows the other window')
  assert.ok(menuLabel(after, /^Mark as unread$/))
})

test('B4: an Appearance colour is drawn on a row of the window’s machine, on any agent', () => {
  registerWithStorageEvent()
  const writerLocal = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }
  for (const route of [local, writerLocal]) {
    const render = mountedRow({ id: `c-${route.profile}`, title: 'Colour row', message_count: 2 }, route)
    assert.equal(render().filter(n => n.props?.['data-session-color']).length, 0, 'control: no colour at first')
    render().find(n => n.type === 'ColorSwatches').props.onChange('#3366ff')
    const tree = render()
    const indicator = tree.find(n => n.type?.name === 'SessionStatusIndicator')
    assert.equal(indicator.type(indicator.props).type?.name, 'SessionStatusDot', 'the live status dot stays')
    const bar = tree.find(n => n.props?.['data-session-color'])
    assert.equal(bar?.props.style?.backgroundColor, '#3366ff', `the colour shows on ${route.profile}`)
  }
})

test('B4: a row on another machine keeps its coloured dot (unchanged)', () => {
  registerWithStorageEvent()
  const remote = { connectionId: 'far-box', mode: 'remote', profile: 'default', targetProfile: 'default' }
  nav.setSessionColorOverride('c-far', '#ff8800', remote)
  const tree = walk(nav.SessionRow({ session: { id: 'c-far', title: 'Far', message_count: 2 }, route: remote }))
  const indicator = tree.find(n => n.type?.name === 'SessionStatusIndicator')
  assert.equal(indicator?.props.colorOverride, '#ff8800')
})

test('B4: a colour changed in another window shows on the next render', () => {
  const { backing, fireStorage } = registerWithStorageEvent()
  const render = mountedRow({ id: 'c-win', title: 'Window row', message_count: 2 }, local)
  render().find(n => n.type === 'ColorSwatches').props.onChange('#3366ff')
  const key = [...backing.keys()].find(k => k.startsWith('colors.'))
  backing.set(key, { 'c-win': '#22aa44' })
  fireStorage(key)
  const tree = render()
  assert.equal(tree.find(n => n.props?.['data-session-color'])?.props.style?.backgroundColor, '#22aa44')
  assert.equal(tree.find(n => n.type === 'ColorSwatches').props.value, '#22aa44', 'the picker shows it too')
})

test('B5: in All agents, + and the background "New session (choose location)…" do not act on a hidden profile', () => {
  const writer = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }
  const priorList = host.listPersistedSessions
  host.listPersistedSessions = async () => ({ sessions: [] })
  setQueryMock(() => ({ status: 'pending', data: null }))
  nav.browseStateAtom.set({ manual: true, selected: writer, unavailable: null })
  try {
    nav.viewAtom.set('all')
    const tree = walk(nav.NavigatorShell({}))
    assert.equal(tree.filter(n => n.type === nav.ProfileSelector).length, 0, 'control: All agents shows no profile')
    const plus = tree.find(n => n.type === 'button' && n.props?.children?.props?.name === 'add')
    assert.equal(plus.props.disabled, true, '+ is off, as in v1')
    assert.match(plus.props.title, /Projects or Timeline/)
    const background = tree.find(n => n.type === 'ContextMenuItem' && textOf(n) === 'New session (choose location)…')
    assert.equal(background.props.disabled, true, 'the background item is off too')
    background.props.onSelect?.()
    assert.equal(nav.whereStateAtom.get().open, false, 'nothing opens on writer')

    // Control: in Projects the same + opens the chooser on the profile the selector shows.
    nav.viewAtom.set('projects')
    const projects = walk(nav.NavigatorShell({}))
    const plusP = projects.find(n => n.type === 'button' && n.props?.children?.props?.name === 'add')
    assert.equal(plusP.props.disabled, false)
    plusP.props.onClick()
    assert.equal(nav.whereStateAtom.get().route?.profile, 'writer')
  } finally {
    nav.closeWhereDialog()
    nav.browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    nav.viewAtom.set('all')
    setQueryMock(null)
    host.listPersistedSessions = priorList
  }
})

test('B7: a chat with a question that waits on the user has its mark in the Timeline and in a project card', () => {
  const asked = { 'a-1': 2 }
  const sessions = [{ id: 'a-1', title: 'Asked', message_count: 2 }, { id: 'a-2', title: 'Quiet', message_count: 2 }]
  const decisions = { api_version: 1, source: 'pad', open: [{ id: 'q1', session: 'a-1' }, { id: 'q2', session: 'a-1' }], trail: [], sessions: asked }
  setQueryMock(o => {
    if (o.queryKey.includes('decisions')) return { status: 'success', data: decisions }
    if (o.queryKey.includes('sessions')) return { status: 'success', data: { sessions } }
    if (o.queryKey.includes('projects-tree')) return { status: 'success', data: { projects: [{ id: 'alpha', label: 'Alpha', path: '/a', sessionCount: 2, previewSessions: sessions }] } }
    return { status: 'success', data: { projects: [] } }
  })
  nav.browseStateAtom.set({ manual: true, selected: local, unavailable: null })
  try {
    // Timeline, through the shell as the user opens it.
    nav.viewAtom.set('sessions')
    const timeline = walk(nav.NavigatorShell({})).find(n => n.type === nav.SessionBrowser)
    const timelineRows = walk(nav.SessionBrowser(timeline.props)).filter(n => n.type === nav.SessionRow)
    assert.equal(timelineRows.find(r => r.props.session.id === 'a-1').props.asked, 2)
    assert.equal(timelineRows.find(r => r.props.session.id === 'a-2').props.asked || 0, 0)

    // Projects: shell -> ProjectBrowser -> ProjectCard -> SessionRow.
    nav.viewAtom.set('projects')
    const browser = walk(nav.NavigatorShell({})).find(n => n.type === nav.ProjectBrowser)
    const card = walk(nav.ProjectBrowser(browser.props)).find(n => n.type === nav.ProjectCard)
    const cardRows = walk(nav.ProjectCard(card.props)).filter(n => n.type === nav.SessionRow)
    assert.equal(cardRows.find(r => r.props.session.id === 'a-1').props.asked, 2)
    // The mark itself: SessionRow draws the asking sprite with that count.
    const row = walk(nav.SessionRow(cardRows.find(r => r.props.session.id === 'a-1').props))
    assert.ok(row.some(n => n.props?.state === 'asking' && n.props.count === 2))
  } finally {
    nav.browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    nav.viewAtom.set('all')
    setQueryMock(null)
  }
})

test('B8: a Timeline read that hits the 500-chat cap says that older chats are not listed', () => {
  const make = n => Array.from({ length: n }, (_, i) => ({ id: `cap${i}`, title: `C${i}`, message_count: 2, last_active: 10000 - i }))
  const note = tree => tree.find(n => n.props?.['data-cap-note'])
  try {
    setQueryMock(o => (o.queryKey.includes('sessions') ? { status: 'success', data: { sessions: make(500) } } : { status: 'success', data: { projects: [] } }))
    const capped = note(walk(nav.SessionBrowser({ route: local })))
    assert.ok(capped, 'the cap is said')
    assert.match(textOf(capped), /500/)
    assert.match(textOf(capped), /older chats are not listed/i)
    setQueryMock(o => (o.queryKey.includes('sessions') ? { status: 'success', data: { sessions: make(499) } } : { status: 'success', data: { projects: [] } }))
    assert.equal(note(walk(nav.SessionBrowser({ route: local }))), undefined, 'below the cap: no note')
  } finally {
    setQueryMock(null)
  }
})
