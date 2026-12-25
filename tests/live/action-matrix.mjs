// Each row action and bulk action, on each kind of chat, from each view, on a REAL shared gateway (canonical_bridge.py)
// behind Desktop's own protocol class. The clicks are those of the user, and the effect is read back from Hermes.
// Case ids: view/kind/state/action. `expectedMatrix` is the promise (K1: the Archive of a reset chat).
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from '../sdk-stub.mjs'
import { renderWith } from '../react-stub.mjs'
import { desktopOn } from './desktop-client.mjs'

// One kind of route for each view, so each is covered.
const VIEWS = {
  all: { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' },
  projects: { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' },
  timeline: { connectionId: 'machine-b', mode: 'remote', profile: 'default', targetProfile: 'default' }
}
const READ = '/api/profiles/sessions?limit=500&offset=0&min_messages=0&archived=exclude&order=created&profile='
const STATES = ['open', 'closed', 'busy']
const LOCAL = ['plain', 'compacted', 'reset']
const STORED = ['telegram', 'api_server']
const TARGET = { id: 'dummy', label: 'Dummy', path: '/var' }
const BULK_TARGET = { id: 'dummy-2', label: 'Dummy 2', path: '/usr' }

export const AT_WORK = 'This chat is at work now. Try again when it finishes.'
export const READ_ONLY = 'Hermes keeps this chat as read-only history, so it cannot be renamed, branched or moved. That is usual for messaging, API and scheduled chats.'

const DONE = {
  sprite: 'none',
  open: 'opens the chat',
  rename: 'Renamed session',
  export: 'Session exported successfully',
  branch: 'Branched to new session | with the last message',
  move: 'Moved to Dummy | moved',
  'bulk move': 'Moved 1 session | moved',
  archive: 'Session archived | out of the list',
  'bulk archive': 'Archived 1 session | out of the list',
  delete: 'Session deleted | gone',
  'bulk delete': 'Deleted 1 session | gone'
}
const BUSY = {
  ...DONE,
  sprite: 'asking',
  move: `${AT_WORK} | not moved`,
  'bulk move': '1 skipped (running) | not moved',
  archive: 'This chat is still at work. Archive it when it finishes. | in the list',
  'bulk archive': '1 skipped (running) | in the list',
  delete: 'This chat is still at work. Delete it when it finishes. | still there',
  'bulk delete': '1 skipped (running) | still there'
}
const HISTORY = {
  ...DONE,
  rename: READ_ONLY,
  branch: READ_ONLY,
  move: `${READ_ONLY} | not moved`,
  'bulk move': `1 failed (${READ_ONLY}) | not moved`
}

export function expectedMatrix() {
  const out = {}
  const add = (view, kind, state, table) => { for (const [action, text] of Object.entries(table)) out[`${view}/${kind}/${state}/${action}`] = text }
  for (const view of Object.keys(VIEWS)) {
    for (const kind of LOCAL) for (const state of STATES) add(view, kind, state, state === 'busy' ? BUSY : DONE)
    // Projects lists no messaging and no API chat.
    for (const kind of STORED) if (view !== 'projects') add(view, kind, 'closed', HISTORY)
  }
  return out
}

/** Draws the components inside a tree too, as React does. */
function draw(node, out = []) {
  if (Array.isArray(node)) node.forEach(n => draw(n, out))
  else if (node && typeof node === 'object') {
    out.push(node)
    draw(typeof node.type === 'function' ? node.type(node.props) : node.props?.children, out)
  }
  return out
}
const words = node => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('') : typeof node === 'object' ? words(node.props?.children) : String(node))

/** Runs one click to its end: the text that the user reads then. */
async function told(click) {
  const prior = [host.notify, host.notifyError]
  try {
    const answer = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the click gave the user no answer')), 60000)
      const tell = text => { clearTimeout(timer); resolve(text) }
      host.notify = note => { if (note.kind !== 'info' || /skipped/.test(note.message)) tell(note.message) }
      host.notifyError = error => tell(error.message)
    })
    await Promise.all([answer, click()])
    return await answer
  } finally {
    [host.notify, host.notifyError] = prior
  }
}

/** { case: what the user reads | what Hermes holds then }, for the plugin module `nav`. */
export async function actionMatrix(nav, gw, { log = () => {} } = {}) {
  const out = {}
  const request = await desktopOn(gw)
  const stored = () => gw.call('__rows__')
  let serial = 0
  globalThis.document ??= { createElement: () => ({ click() {} }) }
  host.ensureAgent = async () => {}
  resetRouteMocks()
  // As Desktop's store/gateway.ts: a call for a named route carries its profile.
  setRouteMockHandler((method, params, to) => request(method, to ? { ...params, profile: to.route.profile } : params))
  // The ticket of this gateway is for one profile, and it is the only one, so "all" is that one.
  host.listPersistedSessions = (_route, { profile }) => gw.call('__http__', { path: READ + (profile === 'all' ? 'default' : profile) })
  nav.setPluginContext({ rest: path => gw.call('__http__', { path: `/api/plugins/ha-sidebar-navigator${path}` }) })

  async function change(id, operation) {
    const held = await gw.call('session.resume', { session_id: id })
    await gw.call('session.mutate', { session_id: id, request_id: `m-${++serial}`, expected_revision: held.revision, expected_generation: held.execution_generation, operation, payload: {} })
    const tip = Object.entries(await stored()).find(([, row]) => row.parent === id)?.[0]
    if (!tip) throw new Error(`control: ${operation} gave the chat no second id`)
    return tip
  }
  /** A new chat: { ids, last }, the first id first. `last`: a word of its last message. */
  async function make(kind, state) {
    serial += 1
    if (STORED.includes(kind)) {
      const id = `${kind}-${serial}`
      await gw.call('__seed__', { sessions: [{ id, source: kind, title: id, at: 1000 + serial, cwd: '/tmp' }] })
      return { ids: [id], last: `message 1 of ${id}` }
    }
    const last = `chat${serial}x`
    const text = `${last} `.repeat(kind === 'compacted' ? 40 : 1).trim()
    const { id } = await gw.call('__chat__', { text, turns: kind === 'compacted' ? 4 : 1 })
    const ids = [id]
    if (kind !== 'plain') ids.push(await change(id, kind === 'reset' ? 'reset' : 'compress'))
    if (kind === 'reset') await gw.call('__turn__', { session_id: id, text })
    if (state === 'closed') await gw.call('__close__', { session_id: id })
    if (state === 'busy') {
      await gw.call('__start__', { session_id: id, text: 'delete the dummy' })
      for (let i = 0; ; i += 1) {
        const live = (await gw.call('session.active_list')).sessions.find(row => row.id === id)
        if (live?.status === 'waiting') break
        if (i > 600) throw new Error('control: the chat does not wait for an approval')
        await new Promise(resolve => setTimeout(resolve, 50))
      }
    }
    return { ids, last }
  }

  async function look(view, chat) {
    const route = VIEWS[view]
    nav.resetSessionListWire()
    nav.invalidateRoute(route)
    const [activity, data] = await Promise.all([
      nav.fetchLiveActivity(route),
      view === 'all' ? nav.fetchAllRecent([route])
        : view === 'timeline' ? nav.sessionListQuery(route).queryFn()
          : nav.requestForRoute(route, 'projects.tree', { preview_limit: 100 })
    ])
    const page = { all: 'all-recent', timeline: 'sessions', projects: 'projects-tree' }[view]
    setQueryMock(options => ({ status: 'success', data: options.queryKey.includes(page) ? data : { projects: [TARGET] } }))
    const props = { liveActivity: activity }
    const tree = draw(view === 'all' ? nav.AllRecentBrowser({ routes: [route], ...props })
      : view === 'timeline' ? nav.SessionBrowser({ route, ...props }) : nav.ProjectBrowser({ route, ...props }))
    const rows = tree.filter(n => n.type === nav.SessionRow && chat.ids.includes(n.props.session.id)).map(n => n.props)
    if (rows.length !== 1) throw new Error(`control: ${view} shows the chat ${rows.length} times`)
    return rows[0]
  }

  async function act(view, action, chat, row) {
    const route = VIEWS[view]
    const id = row.session.id
    const slots = []
    const tree = () => draw(renderWith(slots, () => nav.SessionRow({ ...row, allProjects: [TARGET] })))
    const item = label => tree().find(n => n.type === 'ContextMenuItem' && words(n) === label).props.onSelect
    const bulk = () => {
      nav.selectionAtom.set({ active: true, routeKey: nav.routeKey(route), ids: [id] })
      return draw(nav.BulkBar({ route }))
    }
    nav.selectionAtom.set({ active: false, routeKey: '', ids: [] })
    if (action === 'sprite') return tree().find(n => n.props?.['data-sprite'])?.props['data-sprite'] ?? 'none'
    if (action === 'open') {
      delete host.lastOpenedSession
      tree().find(n => n.type === 'button').props.onClick()
      for (let i = 0; i < 100 && !host.lastOpenedSession; i += 1) await new Promise(resolve => setTimeout(resolve, 20))
      return (await request('session.resume', { session_id: host.lastOpenedSession.sessionId })).session_id === chat.ids[0] ? 'opens the chat' : 'opens another chat'
    }
    if (action === 'rename') return told(async () => {
      item('Rename…')()
      tree().find(n => n.type === 'Input').props.onChange({ target: { value: `Name ${++serial}` } })
      await tree().find(n => n.type === 'Button' && words(n) === 'Save').props.onClick()
    })
    if (action === 'export') return told(async () => item('Export')())
    if (action === 'branch') {
      delete host.lastOpenedSession
      const text = await told(async () => item('Branch')())
      if (!host.lastOpenedSession) return text
      const copy = await nav.fetchSessionMessages({ id: host.lastOpenedSession.sessionId }, route)
      return `${text} | ${JSON.stringify(copy).includes(chat.last) ? 'with' : 'without'} the last message`
    }
    const text = await told({
      move: async () => item('Dummy')(),
      archive: async () => item('Archive')(),
      delete: async () => { item('Delete')(); await tree().find(n => n.type === 'ConfirmDialog').props.onConfirm() },
      'bulk move': async () => bulk().find(n => n.type === nav.WhereDialog).props.onPick(BULK_TARGET),
      'bulk archive': async () => bulk().find(n => n.type === 'button' && n.props.title?.startsWith('Archive')).props.onClick(),
      'bulk delete': async () => bulk().find(n => n.type === 'ConfirmDialog').props.onConfirm()
    }[action])
    const db = await stored()
    const left = chat.ids.filter(key => db[key])
    if (action.endsWith('delete')) return `${text} | ${left.length === 0 ? 'gone' : left.length === chat.ids.length ? 'still there' : 'partly gone'}`
    if (action.endsWith('archive')) {
      const listed = (await host.listPersistedSessions(route, { profile: 'default' })).sessions.some(session => chat.ids.includes(session.id))
      return `${text} | ${listed ? 'in the list' : 'out of the list'}`
    }
    return `${text} | ${db[chat.ids.at(-1)].cwd === (action === 'move' ? TARGET : BULK_TARGET).path ? 'moved' : 'not moved'}`
  }

  try {
    for (const [view, route] of Object.entries(VIEWS)) {
      host.state.connectionId.set(route.mode === 'legacy' ? 'local' : route.connectionId)
      host.state.focusedSessionOwner.set({ connectionId: route.mode === 'legacy' ? '' : route.connectionId, profile: 'default' })
      const cells = new Set(Object.keys(expectedMatrix()).filter(id => id.startsWith(`${view}/`)).map(id => id.split('/').slice(1, 3).join('/')))
      for (const cell of cells) {
        const [kind, state] = cell.split('/')
        const keep = ['sprite', 'open', 'rename', 'export', 'branch', 'move', 'bulk move']
        // A chat at work must still be there after each of them.
        const chats = state === 'busy' ? [[...keep, 'delete', 'bulk delete', 'archive', 'bulk archive']] : [[...keep, 'archive'], ['bulk archive'], ['delete'], ['bulk delete']]
        for (const actions of chats) {
          const chat = await make(kind, state)
          const row = await look(view, chat)
          for (const action of actions) {
            let seen
            try {
              seen = await act(view, action, chat, row)
            } catch (error) {
              seen = `HARNESS: ${error.message}`
            }
            out[`${view}/${cell}/${action}`] = seen
            log(`${view}/${cell}/${action}: ${seen}`)
          }
        }
      }
    }
  } finally {
    setQueryMock(null)
    nav.selectionAtom.set({ active: false, routeKey: '', ids: [] })
    host.state.connectionId.set('local')
    host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
    delete host.listPersistedSessions
    host.ensureAgent = undefined
    nav.setPluginContext({})
    nav.resetSessionListWire()
    resetRouteMocks()
  }
  return out
}
