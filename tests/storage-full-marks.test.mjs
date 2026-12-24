// A mark that the browser storage did not
// take must not look saved, and the only copy of old tags must not be deleted.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { renderWith } from './react-stub.mjs'

const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const writer = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }
const PREFIX = 'hermes.plugin.ha-sidebar-navigator.'
const OLD_KEY = 'hermes.desktop.sessionTags.v2.local.default'
const PREVIEW_KEY = 'hermes.plugin.sidebar-navigator-v2forked.sessionTags.v2.local.default'

// A browser storage with a size limit, and Desktop's plugin storage on top of it: the write
// swallows the quota error, as `rawWrite` in apps/desktop/src/lib/storage.ts does.
function desktop() {
  const data = new Map()
  const box = { limit: Infinity }
  const size = skip => [...data].reduce((sum, [k, v]) => sum + (k === skip ? 0 : k.length + v.length), 0)
  const localStorage = {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      if (size(k) + k.length + v.length > box.limit) throw new Error('QuotaExceededError')
      data.set(k, String(v))
    },
    removeItem: k => { data.delete(k) },
    key: i => [...data.keys()][i] ?? null,
    get length() { return data.size }
  }
  const storage = {
    get: (k, fallback) => {
      const raw = localStorage.getItem(PREFIX + k)
      return raw === null ? fallback : JSON.parse(raw)
    },
    set: (k, v) => { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)) } catch { /* swallowed by Desktop */ } },
    remove: k => localStorage.removeItem(PREFIX + k)
  }
  return {
    data,
    localStorage,
    storage,
    fill: (room = 0) => { box.limit = size() + room },
    free: () => { box.limit = Infinity },
    restart: () => nav.setPluginStorage(storage)
  }
}

function withDesktop(run) {
  return async () => {
    const saved = { window: globalThis.window, notify: host.notify, notifyError: host.notifyError, sessions: host.sessions }
    const box = desktop()
    const said = []
    const errors = []
    globalThis.window = { localStorage: box.localStorage, location: { hash: '' } }
    host.notify = note => said.push(note)
    host.notifyError = (err, title) => errors.push(`${title}: ${err.message}`)
    resetRouteMocks()
    box.restart()
    try {
      await run({ ...box, said, errors })
    } finally {
      if (saved.window === undefined) delete globalThis.window
      else globalThis.window = saved.window
      host.notify = saved.notify
      host.notifyError = saved.notifyError
      if (saved.sessions === undefined) delete host.sessions
      else host.sessions = saved.sessions
      setQueryMock(null)
      resetRouteMocks()
      nav.setPluginStorage(null)
    }
  }
}

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const button = (tree, label) => walk(tree).find(n => n.props?.onClick && n.props.children === label)
const menuItem = (tree, label) => walk(tree).find(n => n.type === 'ContextMenuItem' && walk(n).some(s => s.props?.children === label))
const settle = () => new Promise(resolve => setTimeout(resolve, 5))
const session = { id: 'chat-1', title: 'Chat one', message_count: 2 }

test('bulk tag with full storage: an error, no "Tagged" message, no tag, and the dialog stays open', withDesktop(({ fill, restart, said, errors }) => {
  fill()
  const slots = []
  let open = true
  const render = () => renderWith(slots, () => nav.BulkTagDialog({ open, onOpenChange: v => { open = v }, ids: ['chat-1', 'chat-2'], route: local }))
  walk(render()).find(n => n.type === 'Input').props.onChange({ target: { value: 'keep' } })
  button(render(), 'Add tag').props.onClick()
  assert.deepEqual(said, [], 'no success message')
  assert.equal(errors.length, 1)
  assert.match(errors[0], /storage/i)
  assert.equal(open, true, 'the user can try again')
  assert.deepEqual(nav.getSessionTags('chat-1', local), [], 'the list does not show a tag that is not stored')
  restart()
  assert.deepEqual(nav.getSessionTags('chat-1', local), [])
}))

test('tag dialog with full storage: add and remove tell the user, and the shown tags are the stored tags', withDesktop(({ fill, restart, errors }) => {
  nav.addSessionTag('chat-1', 'old', local)
  fill()
  const slots = []
  const render = () => renderWith(slots, () => nav.TagDialog({ open: true, onOpenChange() {}, session, route: local }))
  walk(render()).find(n => n.type === 'Input').props.onChange({ target: { value: 'new' } })
  button(render(), 'Add').props.onClick()
  assert.equal(errors.length, 1)
  assert.deepEqual(nav.getSessionTags('chat-1', local), ['old'])
  assert.equal(walk(render()).find(n => n.type === 'Input').props.value, 'new', 'the typed name stays')
  // A remove makes the value smaller, so it lands with full storage.
  walk(render()).find(n => n.type === nav.TagPill && n.props.onRemove).props.onRemove('old')
  assert.equal(errors.length, 1)
  restart()
  assert.deepEqual(nav.getSessionTags('chat-1', local), [])
}))

test('a tag toggle with full storage tells the user, and the shown tags are the stored tags', withDesktop(({ fill, free, errors }) => {
  fill()
  nav.toggleSessionTag('chat-1', 'keep', local)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /storage/i)
  assert.deepEqual(nav.getSessionTags('chat-1', local), [])
  free()
  nav.toggleSessionTag('chat-1', 'keep', local)
  assert.deepEqual(nav.getSessionTags('chat-1', local), ['keep'], 'control: with space it is saved')
  assert.equal(errors.length, 1)
}))

test('pin on another agent and unread mark with full storage: the menu shows an error, not "Pinned chat"', withDesktop(async ({ fill, errors, said }) => {
  fill()
  const row = nav.SessionRow({ session, route: writer })
  menuItem(row, 'Pin').props.onSelect()
  await menuItem(row, 'Mark as unread').props.onSelect()
  await settle()
  assert.deepEqual(said, [])
  assert.equal(errors.length, 2)
  assert.equal(nav.isSessionPinned('chat-1', session, writer), false)
}))

test('pin on the active agent with full storage: Desktop still gets the pin', withDesktop(async ({ fill, errors, said }) => {
  const pins = []
  host.sessions = { pin: (...args) => pins.push(args) }
  fill()
  menuItem(nav.SessionRow({ session, route: local }), 'Pin').props.onSelect()
  await settle()
  assert.deepEqual(pins, [['chat-1', true]])
  assert.deepEqual(errors, [])
  assert.deepEqual(said.map(n => n.message), ['Pinned chat'])
  nav.clearPendingPins()
}))

test('colour with full storage: an error, and the row keeps the stored colour', withDesktop(({ fill, errors }) => {
  fill()
  const swatches = walk(nav.SessionRow({ session, route: local })).find(n => n.type === 'ColorSwatches')
  swatches.props.onChange('#3366ff')
  assert.equal(errors.length, 1)
  assert.equal(nav.getSessionColorOverride('chat-1', local), null)
}))

test('saved view with full storage: save says why, and the view is not in the list', withDesktop(({ fill, restart }) => {
  fill()
  const result = nav.saveView(local, { name: 'Mine', query: '#keep', mode: 'sessions' })
  assert.equal(result.ok, false)
  const note = nav.summarizeSaveView(result, 'Mine')
  assert.equal(note.kind, 'error')
  assert.match(note.message, /storage/i)
  restart()
  assert.deepEqual(nav.getSavedViews(local), [])
}))

test('a storage that refuses to clear: Delete view says so, not "Deleted view"', withDesktop(({ storage, said, errors }) => {
  nav.saveView(local, { name: 'Mine', query: '#keep', mode: 'sessions' })
  storage.remove = () => {} // a blocked storage: Desktop swallows the error
  const bar = nav.SavedViewsBar({ route: local })
  walk(bar).find(n => n.props?.title === 'Delete view').props.onClick()
  assert.deepEqual(said, [])
  assert.equal(errors.length, 1)
  assert.equal(nav.getSavedViews(local).length, 1)
}))

test('Delete of a chat whose marks cannot be cleared is still a success, and the user is told', withDesktop(async ({ storage, said, errors }) => {
  nav.addSessionTag('chat-1', 'keep', local)
  storage.remove = () => {}
  setRouteMockHandler(method => (method === 'session.active_list' ? { sessions: [] } : {}))
  const outcome = await nav.bulkMutate('delete', ['chat-1'], local)
  assert.deepEqual(outcome.done, ['chat-1'])
  assert.deepEqual(said.map(n => n.kind), ['success'])
  assert.equal(errors.length, 1)
}))

test('the Pinned filter works with full storage; it is only not remembered', withDesktop(({ fill, errors }) => {
  fill()
  nav.setPinnedOnly(true)
  assert.equal(nav.pinnedOnlyAtom.get(), true)
  assert.deepEqual(errors, [])
  nav.setPinnedOnly(false)
}))

test('a storage that throws gives the same result as one that swallows the error', withDesktop(({ storage }) => {
  storage.set = () => { throw new Error('QuotaExceededError') }
  assert.throws(() => nav.addSessionTag('chat-1', 'keep', local))
  assert.deepEqual(nav.getSessionTags('chat-1', local), [])
}))

const oldTags = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`chat-${i}`, ['important']]))

test('old tags with full storage: all show, the old copy stays, and the next start with room moves them', withDesktop(({ data, fill, free, restart }) => {
  data.set(OLD_KEY, JSON.stringify(oldTags))
  fill(100)
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200, 'the tags show')
  assert.ok(data.has(OLD_KEY), 'the only stored copy stays')
  nav.invalidateTagsCache() // another window wrote something
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200, 'and still show')
  restart()
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200, 'also after a restart')
  free()
  restart()
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200)
  assert.equal(data.has(OLD_KEY), false, 'moved: the old copy goes')
}))

test('old tags: after a later tag write that lands, a removed tag does not come back', withDesktop(({ data, fill, free, restart }) => {
  data.set(OLD_KEY, JSON.stringify({ 'chat-1': ['old'], 'chat-2': ['old'] }))
  fill()
  nav.readSessionTagsMap(local)
  free()
  nav.removeSessionTag('chat-1', 'old', local)
  nav.removeSessionTag('chat-2', 'old', local)
  restart()
  assert.deepEqual(nav.readSessionTagsMap(local), {})
}))

test('copy of the preview’s tags with full storage: they show, the preview keeps its copy, and the next start copies them', withDesktop(({ data, fill, free, restart }) => {
  data.set(PREVIEW_KEY, JSON.stringify(oldTags))
  fill(100)
  restart()
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200)
  restart()
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200, 'not marked as copied')
  free()
  restart()
  nav.readSessionTagsMap(local)
  assert.ok(data.has(PREVIEW_KEY), 'the old copy is never deleted')
  data.delete(PREVIEW_KEY) // the preview is removed
  restart()
  assert.equal(Object.keys(nav.readSessionTagsMap(local)).length, 200, 'now they are Navigator’s own')
}))
