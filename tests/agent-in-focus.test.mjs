// H2: the Decisions and Notes tabs belong to the agent of the chat in focus. What the tab shows and
// what a click changes must be the same agent, also right after the focus moved.
import assert from 'node:assert/strict'
import test from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, queryClient, setQueryMock } from '@hermes/plugin-sdk'
import { renderWith, setEffectRunner } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const button = (tree, label) => walk(tree).find(n => n.type === 'button' && textOf(n).trim() === label)
const settle = () => new Promise(resolve => setTimeout(resolve, 10))
const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const writer = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }
const machine2 = { connectionId: 'machine2', mode: 'remote', profile: 'default', targetProfile: 'default' }

/** A Desktop with two agents: ctx.rest reaches the agent of the chat in focus, as store/focused-agent.ts does. */
async function twoAgents(run) {
  const store = text => ({
    notes: [{ id: 'aa01', kind: 'note', text: `note of ${text}`, created: 5, expires: null }],
    settings: { inject_notes: false, catch_questions: false }, questions: [{ id: 'ab12', kind: 'question', text: `❓ ${text}?`, session: 'chat-1', created: 1 }]
  })
  const stores = { default: store('default'), writer: store('writer') }
  const writes = []
  const focus = profile => host.state.focusedSessionOwner.set({ connectionId: 'local', profile })
  plugin.register({
    register() {}, onEvent() {},
    rest: async (path, opts) => {
      const name = host.state.focusedSessionOwner.get()?.profile || host.state.profile.get()
      const s = stores[name]
      if (opts?.method) { writes.push([name, opts.method, path, opts.body]); return { ok: true, item: { id: 'new1' } } }
      if (path === '/health') return { engine_active: name === 'writer' }
      if (path === '/engine/items') return { items: s.notes, now: Date.now() / 1000 }
      if (path === '/engine/settings') return { settings: s.settings }
      return { api_version: 1, source: path.startsWith('/engine') ? 'engine' : undefined, open: s.questions, trail: [], sessions: { 'chat-1': 1 } }
    }
  })
  // One entry per query key, read once: what React Query shows between two polls.
  const cache = new Map()
  setQueryMock(o => {
    if (o.enabled === false) return { status: 'pending', data: undefined }
    const id = JSON.stringify(o.queryKey)
    if (!cache.has(id)) {
      const entry = { status: 'pending', data: undefined }
      cache.set(id, entry)
      o.queryFn({ queryKey: o.queryKey }).then(data => Object.assign(entry, { status: 'success', data }), error => Object.assign(entry, { status: 'error', error }))
    }
    return cache.get(id)
  })
  const show = async component => { component(); await settle(); await settle(); return component() }
  try {
    focus('writer')
    await run({ stores, writes, focus, show })
  } finally {
    setQueryMock(null)
    host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
    nav.navDialogAtom.set(null)
    nav.notesEditAtom.set(null)
    nav.notesViewAtom.set('pages')
    nav.notesPageAtom.set(0)
    delete host.lastNotificationError
  }
}
const notesTab = () => nav.NotesPanel({ engineActive: true })
const shownNote = tree => walk(tree).find(n => n.type === nav.NoteBody).props
const sharing = tree => walk(tree).find(n => n.props?.role === 'switch')

test('H2 after the focus moves, Notes shows the notes and the switch of the agent in focus', () => twoAgents(async ({ stores, focus, show }) => {
  stores.default.settings.inject_notes = true
  let tree = await show(notesTab)
  assert.equal(shownNote(tree).item.text, 'note of writer')
  assert.equal(sharing(tree).props['aria-checked'], false)
  focus('default')
  assert.doesNotMatch(textOf(notesTab()), /note of writer/, 'not for one render')
  tree = await show(notesTab)
  assert.equal(shownNote(tree).item.text, 'note of default')
  assert.equal(sharing(tree).props['aria-checked'], true)
}))

test('H2 Decisions, its source and its switch follow the agent in focus', () => twoAgents(async ({ focus, show }) => {
  const cards = tree => walk(tree).filter(n => n.type === nav.DecisionCard).map(n => [n.props.item.text, n.props.source])
  assert.deepEqual(cards(await show(nav.DecisionsPanel)), [['❓ writer?', 'engine']])
  focus('default')
  assert.deepEqual(cards(await show(nav.DecisionsPanel)), [['❓ default?', 'pad']], 'the other agent has no engine of its own')
  focus('writer')
  assert.deepEqual(cards(await show(nav.DecisionsPanel)), [['❓ writer?', 'engine']])
}))

test('L3 the head of Decisions names the agent whose questions show', () => twoAgents(async ({ focus, show }) => {
  assert.match(textOf(await show(nav.DecisionsPanel)), /Waiting on you: 1 · agent “writer”/)
  focus('default')
  assert.match(textOf(await show(nav.DecisionsPanel)), /Waiting on you: 1 · agent “default”/)
}))

test('H2 a click on what one agent showed changes nothing when the focus moved to another agent', () => twoAgents(async ({ writes, focus, show }) => {
  nav.notesViewAtom.set('list')
  const tree = await show(notesTab)
  const note = nav.NoteBody(shownNote(tree))
  const form = nav.NewNote({ ...walk(tree).find(n => n.type === nav.NewNote).props, draft: 'x' })
  button(note, 'Edit').props.onClick()
  const editing = nav.NoteBody({ ...shownNote(tree), edit: nav.notesEditAtom.get() })
  const [timer, chat] = walk(note).filter(n => typeof n.props?.onChange === 'function')
  const panel = await show(nav.DecisionsPanel)
  const catching = nav.CatchSwitch(walk(panel).find(n => n.type === nav.CatchSwitch).props)
  const menu = () => { nav.navMenuAtom.set(true); const m = nav.NavMenu({ push: true, agent: shownNote(tree).agent }); nav.navMenuAtom.set(false); return m }
  const openMenu = menu()
  sharing(tree).props.onClick() // the consent dialog of the first agent is open
  const consent = nav.NavDialogs()

  focus('default')
  const clicks = {
    save: () => button(editing, 'Save').props.onClick(),
    timer: () => timer.props.onChange('1d'),
    chat: () => chat.props.onChange(''),
    add: () => button(form, 'Add note').props.onClick(),
    catching: () => walk(catching).find(n => n.props?.role === 'switch').props.onClick(),
    export: () => button(openMenu, 'Export notes').props.onClick(),
    consent: () => consent.props.onConfirm()
  }
  for (const [name, click] of Object.entries(clicks)) {
    delete host.lastNotificationError
    await click()
    await settle()
    assert.deepEqual(writes, [], name)
    assert.match(host.lastNotificationError?.err.message ?? '', /belongs to another agent now/, name)
  }
  focus('writer')
  await clicks.timer()
  await settle()
  assert.deepEqual(writes, [['writer', 'PATCH', '/engine/items/aa01', { ttl: '1d' }]], 'control: with the same agent in focus it works')
}))

test('H2 a note in the edit box is not taken for the note with the same id of another agent', () => twoAgents(async ({ focus, show }) => {
  button(nav.NoteBody(shownNote(await show(notesTab))), 'Edit').props.onClick()
  const editing = tree => walk(nav.NoteBody(shownNote(tree))).some(n => n.type === 'textarea')
  assert.equal(editing(await show(notesTab)), true)
  focus('default')
  assert.equal(editing(await show(notesTab)), false)
  focus('writer')
  assert.equal(editing(await show(notesTab)), true, 'the text is still there')
}))

test('H2 the four cache keys name the connection and the profile', () => twoAgents(async ({ focus }) => {
  const keys = () => {
    const seen = []
    setQueryMock(o => { seen.push(o.queryKey); return { status: 'pending' } })
    nav.NavigatorShell({})
    nav.NotesPanel({ engineActive: true })
    return ['decisions', 'engine-health', 'engine-notes', 'engine-settings'].map(name => JSON.stringify(seen.find(k => k.includes(name))))
  }
  const all = []
  for (const owner of [{ connectionId: 'local', profile: 'default' }, { connectionId: 'local', profile: 'writer' }, { connectionId: 'machine2', profile: 'default' }, null]) {
    host.state.focusedSessionOwner.set(owner)
    all.push(...keys())
  }
  assert.equal(new Set(all).size, 16)
  focus('default')
}))

test('H2 the Notes tab offers the chats of the agent in focus, also on another machine than the window', async () => {
  const prior = { profileRoutes: host.profileRoutes, listPersistedSessions: host.listPersistedSessions }
  host.profileRoutes = async () => [local, writer, machine2]
  host.listPersistedSessions = async () => ({ sessions: [] })
  const slots = []
  const render = () => {
    const effects = []
    setQueryMock(o => (o.queryKey.includes('engine-health') ? { status: 'success', data: 'engine' } : o.queryKey.includes('decisions') ? { status: 'success', data: { open: [], trail: [] } } : { status: 'pending' }))
    setEffectRunner(effect => effects.push(effect))
    try { return { tree: renderWith(slots, () => nav.NavigatorShell({})), effects } } finally { setEffectRunner(null); setQueryMock(null) }
  }
  nav.navTabAtom.set('notes')
  try {
    render().effects.forEach(effect => effect())
    await settle()
    for (const route of [machine2, writer, local]) {
      host.state.focusedSessionOwner.set({ connectionId: route.connectionId, profile: route.profile })
      assert.deepEqual(walk(render().tree).find(n => n.type === nav.NotesPanel).props.engineRoute, route)
    }
  } finally {
    nav.navTabAtom.set('chats')
    nav.browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
    Object.assign(host, prior)
  }
})

test('H2 a card has the title of the chat of its own agent', async () => {
  const priorRead = queryClient.getQueriesData
  const rows = [{ session: { id: 'chat-1', title: 'On machine 2' }, route: machine2 }, { session: { id: 'chat-1', title: 'Here' }, route: writer }]
  queryClient.getQueriesData = () => [[['all'], { rows: [...rows].reverse() }]]
  try {
    await twoAgents(async ({ show }) => {
      const card = walk(await show(nav.DecisionsPanel)).find(n => n.type === nav.DecisionCard)
      assert.equal(card.props.title, 'Here')
    })
  } finally {
    if (priorRead) queryClient.getQueriesData = priorRead
    else delete queryClient.getQueriesData
  }
})

test('L10 the question badge and Asked me mark only the chat of the agent that asked', async () => {
  const prior = { profileRoutes: host.profileRoutes, listPersistedSessions: host.listPersistedSessions, view: nav.viewAtom.get() }
  host.listPersistedSessions = async () => ({ sessions: [] })
  const session = { id: 'chat-1', title: 'Same id', message_count: 2 }
  const routes = [local, writer, machine2]
  setQueryMock(o => {
    if (o.queryKey.includes('decisions')) return { status: 'success', data: { open: [{ id: 'ab12', session: 'chat-1' }], trail: [], sessions: { 'chat-1': 1 } } }
    if (o.queryKey.includes('all-recent')) return { status: 'success', data: { rows: routes.map(route => ({ session, route })) } }
    if (o.queryKey.includes('sessions')) return { status: 'success', data: { sessions: [session] } }
    if (o.queryKey.includes('projects-tree')) return { status: 'success', data: { projects: [{ id: 'p', label: 'P', previewSessions: [session] }] } }
    return { status: 'pending' }
  })
  const asked = tree => walk(tree).filter(n => n.type === nav.SessionRow).map(n => n.props.asked)
  const inShell = type => { const n = walk(nav.NavigatorShell({})).find(x => x.type === type); return n.type(n.props) }
  try {
    for (const owner of [machine2, writer]) {
      host.state.focusedSessionOwner.set({ connectionId: owner.connectionId, profile: owner.profile })
      nav.viewAtom.set('all')
      assert.deepEqual(asked(inShell(nav.AllRecentBrowser)), routes.map(route => (route === owner ? 1 : 0)))
      nav.askedOnlyAtom.set(true)
      assert.deepEqual(walk(inShell(nav.AllRecentBrowser)).filter(n => n.type === nav.SessionRow).map(n => n.props.route), [owner])
      nav.askedOnlyAtom.set(false)
      for (const route of routes) {
        nav.browseStateAtom.set({ manual: true, selected: route, unavailable: null })
        const want = [route === owner ? 1 : 0]
        nav.viewAtom.set('sessions')
        assert.deepEqual(asked(inShell(nav.SessionBrowser)), want, 'Timeline')
        nav.viewAtom.set('projects')
        const card = walk(inShell(nav.ProjectBrowser)).find(n => n.type === nav.ProjectCard)
        assert.deepEqual(asked(nav.ProjectCard(card.props)), want, 'Projects')
      }
    }
  } finally {
    setQueryMock(null)
    nav.askedOnlyAtom.set(false)
    nav.browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    nav.viewAtom.set(prior.view)
    host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
    host.listPersistedSessions = prior.listPersistedSessions
  }
})
