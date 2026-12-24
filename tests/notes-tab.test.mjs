// Stage 3: the Notes tab (the own engine's notes), the consent dialog, export and clear trail.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, {
  fetchEngineSettings, NotesPanel, NewNote, NoteBody, TtlSelect, NavMenu, NavDialogs,
  noteTimeLeft, navKeyDelta, pagePosition, stepPage, fetchNotes, exportNotes,
  notesViewAtom, notesPageAtom, notesDraftAtom, notesTtlAtom, notesEditAtom, navMenuAtom, navDialogAtom,
  TTL_CHOICES, NOTES_EMPTY_TEXT, NOTES_OFF_TEXT, CONSENT_TEXT, SCOPE_CONSENT_TITLE, SCOPE_CONSENT_TEXT
} from '../desktop-plugin/desktop/plugin.js'
import { setQueryMock } from '@hermes/plugin-sdk'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  // Expand our own small components (plain functions) so their output is visible.
  if (typeof node.type === 'function' && [NewNote, NoteBody, TtlSelect].includes(node.type)) walk(node.type(node.props), out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ')
const button = (tree, label) => walk(tree).find(n => n.type === 'button' && textOf(n).trim() === label)
const tick = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)) }

// Words new user-facing text must not contain: tool and brand names.
const FORBIDDEN = /Pad\b|Scratchpad|Hermes|padctl|navctl/
const NOW = Date.now() / 1000
const notes = [
  { id: 'aa01', kind: 'note', text: 'newest', author: 'user', created: NOW - 10, expires: NOW + 3 * 3600 },
  { id: 'aa02', kind: 'note', text: 'middle', author: 'user', created: NOW - 20, expires: null },
  { id: 'aa03', kind: 'note', text: 'oldest', author: 'user', created: NOW - 30, expires: NOW + 3 * 86400 }
]

/** Load the plugin with a fake ctx.rest that records every call. */
function load({ items = notes, settings = { inject_notes: false }, os = {} } = {}) {
  const calls = []
  plugin.register({
    os,
    register: () => {},
    onEvent: () => {},
    rest: async (path, opts) => {
      calls.push([path, opts?.method || 'GET', opts?.body])
      if (path === '/engine/items' && !opts) return { items: [...items, { id: 'bb01', kind: 'question', text: '❓ q', created: NOW, expires: null }], now: NOW }
      if (path === '/engine/settings' && !opts) return { settings }
      return { ok: true }
    }
  })
  return calls
}

let seenQueries = []
function mock({ items = notes, sharing = false, scope = undefined, notesStatus = 'success' } = {}) {
  seenQueries = []
  setQueryMock(o => {
    seenQueries.push(o)
    const key = o.queryKey.join('/')
    if (key.includes('engine-notes')) return notesStatus === 'success' ? { status: 'success', data: { items, skew: 0 } } : { status: notesStatus, data: null }
    if (key.includes('engine-settings')) return { status: 'success', data: { inject_notes: sharing, ...(scope ? { agent_scope: scope } : {}) } }
    return { status: 'pending', data: null }
  })
}
function reset() {
  setQueryMock(null)
  notesViewAtom.set('pages')
  notesPageAtom.set(0)
  notesDraftAtom.set('')
  notesTtlAtom.set('7d')
  notesEditAtom.set(null)
  navMenuAtom.set(false)
  navDialogAtom.set(null)
}

test('engine off: one calm paragraph, and no notes or settings call', () => {
  const calls = load() // the server half is reachable, but the engine is not active
  mock()
  try {
    const tree = NotesPanel({ engineActive: false })
    assert.equal(tree.props['data-empty-state'], 'notes-off')
    assert.equal(tree.props.children, NOTES_OFF_TEXT)
    const used = seenQueries.filter(o => /engine-(notes|settings)/.test(o.queryKey.join('/')))
    assert.equal(used.length, 2)
    assert.ok(used.every(o => o.enabled === false), 'both queries stay disabled')
    assert.equal(calls.length, 0)
  } finally {
    reset()
  }
})

test('empty: a teaching paragraph and the New page, in Pages and in List', () => {
  load()
  mock({ items: [] })
  try {
    for (const view of ['pages', 'list']) {
      notesViewAtom.set(view)
      const nodes = walk(NotesPanel({ engineActive: true }))
      const para = nodes.find(n => n.props?.['data-empty-state'] === 'notes')
      assert.equal(para?.props.children, NOTES_EMPTY_TEXT, view)
      assert.ok(nodes.find(n => n.type === NewNote), view)
    }
    assert.doesNotMatch(NOTES_EMPTY_TEXT, FORBIDDEN)
  } finally {
    reset()
  }
})

test('pages: newest first, ‹ › and the arrow keys move between pages, never while typing', () => {
  load()
  mock()
  try {
    let tree = NotesPanel({ engineActive: true })
    const label = () => walk(NotesPanel({ engineActive: true })).find(n => n.props?.['data-page-label'])?.props.children
    assert.equal(label(), '1 / 3')
    assert.match(textOf(tree), /newest/)
    tree.props.onKeyDown({ key: 'ArrowRight', target: { tagName: 'DIV' }, preventDefault() {} })
    assert.equal(notesPageAtom.get(), 1)
    assert.equal(label(), '2 / 3')
    assert.match(textOf(NotesPanel({ engineActive: true })), /middle/)
    tree = NotesPanel({ engineActive: true })
    tree.props.onKeyDown({ key: 'ArrowRight', target: { tagName: 'TEXTAREA' }, preventDefault() {} })
    assert.equal(notesPageAtom.get(), 1, 'arrows in a text box move the caret, not the page')
    tree.props.onKeyDown({ key: 'ArrowLeft', target: { tagName: 'DIV' }, preventDefault() {} })
    tree = NotesPanel({ engineActive: true })
    tree.props.onKeyDown({ key: 'ArrowLeft', target: { tagName: 'DIV' }, preventDefault() {} })
    assert.equal(notesPageAtom.get(), -1)
    assert.equal(label(), 'New')
    button(NotesPanel({ engineActive: true }), '›').props.onClick()
    assert.equal(notesPageAtom.get(), 0)
    notesViewAtom.set('list')
    NotesPanel({ engineActive: true }).props.onKeyDown({ key: 'ArrowRight', target: { tagName: 'DIV' }, preventDefault() {} })
    assert.equal(notesPageAtom.get(), 0, 'the list view has no pages')
  } finally {
    reset()
  }
})

test('page helpers: clamp, New is left of the newest', () => {
  assert.equal(pagePosition(0, 3), 0)
  assert.equal(pagePosition(0, 0), -1)
  assert.equal(pagePosition(9, 3), 2)
  assert.equal(stepPage(0, -1, 3), -1)
  assert.equal(stepPage(-1, -1, 3), -1)
  assert.equal(stepPage(2, 1, 3), 2)
  assert.equal(navKeyDelta({ key: 'ArrowLeft', target: { tagName: 'DIV' } }), -1)
  assert.equal(navKeyDelta({ key: 'ArrowRight', shiftKey: true, target: { tagName: 'DIV' } }), 0)
  assert.equal(navKeyDelta({ key: 'ArrowRight', target: { tagName: 'SELECT' } }), 0)
})

test('list: every note with its timer label', () => {
  load()
  mock()
  try {
    notesViewAtom.set('list')
    const nodes = walk(NotesPanel({ engineActive: true }))
    assert.deepEqual(nodes.filter(n => n.props?.['data-note']).map(n => n.props['data-note']), ['aa01', 'aa02', 'aa03'])
    const timers = Object.fromEntries(nodes.filter(n => n.props?.['data-note-timer']).map(n => [n.props['data-note-timer'], n.props.children]))
    assert.equal(timers.aa02, 'kept')
    assert.match(timers.aa01, /^(2|3)h left$/)
    assert.match(timers.aa03, /^(2|3)d left$/)
  } finally {
    reset()
  }
  assert.equal(noteTimeLeft({ expires: 1000 + 120 }, 1000), '2m left')
  assert.equal(noteTimeLeft({ expires: 1000 + 30 }, 1000), '1m left')
  assert.equal(noteTimeLeft({ expires: 900 }, 1000), 'expiring')
  assert.equal(noteTimeLeft({ expires: 1000 + 47 * 3600 }, 1000), '47h left')
  assert.equal(noteTimeLeft({ expires: 1000 + 8 * 86400 }, 1000), '8d left')
})

test('fetchNotes keeps notes only (questions live in Decisions), newest first', async () => {
  load()
  const { items, skew } = await fetchNotes()
  assert.deepEqual(items.map(i => i.id), ['aa01', 'aa02', 'aa03'])
  assert.ok(Math.abs(skew) < 5)
})

test('TTL choices are 1h / 1d / 7d / Keep; new, retime, edit and delete call the engine', async () => {
  assert.deepEqual(TTL_CHOICES.map(([v]) => v), ['1h', '1d', '7d', 'keep'])
  assert.deepEqual(TTL_CHOICES.map(([, l]) => l), ['1h', '1d', '7d', 'Keep'])
  const calls = load()
  mock()
  try {
    const add = NewNote({ draft: '  buy milk ', ttl: '1h' })
    const select = walk(add).find(n => n.type === 'select')
    assert.deepEqual(walk(select).filter(n => n.type === 'option').map(n => n.props.value), ['1h', '1d', '7d', 'keep'])
    assert.equal(button(NewNote({ draft: '  ', ttl: '1h' }), 'Add note').props.disabled, true, 'an empty note cannot be added')
    notesDraftAtom.set('  buy milk ')
    button(add, 'Add note').props.onClick()
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items', 'POST', { text: 'buy milk', ttl: '1h' }])
    assert.equal(notesDraftAtom.get(), '', 'the box empties after a save')

    const body = NoteBody({ item: notes[0], now: NOW, edit: null })
    walk(body).find(n => n.type === 'select').props.onChange({ target: { value: 'keep' } })
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items/aa01', 'PATCH', { ttl: 'keep' }])

    button(body, 'Edit').props.onClick()
    assert.deepEqual(notesEditAtom.get(), { id: 'aa01', text: 'newest' })
    const editing = NoteBody({ item: notes[0], now: NOW, edit: { id: 'aa01', text: 'changed ' } })
    button(editing, 'Save').props.onClick()
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items/aa01', 'PATCH', { text: 'changed' }])
    assert.equal(notesEditAtom.get(), null)

    // Delete asks first (H5); the details are in tests/open-note.test.mjs.
    const before = calls.length
    button(body, 'Delete').props.onClick()
    await tick()
    assert.equal(calls.length, before, 'nothing is sent before the answer')
    await NavDialogs().props.onConfirm()
    assert.deepEqual(calls.at(-1), ['/engine/items/aa01', 'DELETE', undefined])
  } finally {
    reset()
  }
})

test('consent: off by default; turning on opens the dialog and sends nothing yet', () => {
  const calls = load()
  mock({ sharing: false })
  try {
    const sw = walk(NotesPanel({ engineActive: true })).find(n => n.props?.role === 'switch')
    assert.equal(sw.props['aria-checked'], false)
    assert.equal(sw.props.children, 'Let the agent see items of its own chat each turn: Off')
    sw.props.onClick()
    assert.equal(navDialogAtom.get(), 'consent')
    assert.equal(calls.length, 0, 'no server call before the user confirms')
  } finally {
    reset()
  }
})

test('consent dialog: says what is sent; confirm writes consent, cancel does nothing', async () => {
  for (const part of [/model provider/, /every turn/, /newest/, /40 lines and 4,000 characters/, /turn it off here at any time/,
    /tied to the chat it is in/, /belong to no chat, so they stay private/]) {
    assert.match(CONSENT_TEXT, part)
  }
  const calls = load()
  try {
    navDialogAtom.set('consent')
    let dialog = NavDialogs()
    assert.equal(dialog.type, 'ConfirmDialog')
    assert.equal(dialog.props.description, CONSENT_TEXT)
    assert.notEqual(dialog.props.destructive, true)
    dialog.props.onClose()
    assert.equal(navDialogAtom.get(), null)
    assert.equal(calls.length, 0, 'cancel sends nothing')
    navDialogAtom.set('consent')
    dialog = NavDialogs()
    await dialog.props.onConfirm()
    assert.deepEqual(calls, [['/engine/settings', 'POST', { inject_notes: true, consent: true }]])
    assert.equal(navDialogAtom.get(), null)
  } finally {
    reset()
  }
})

test('consent: when on, the switch turns it off at once (withdraw needs no dialog)', async () => {
  const calls = load()
  mock({ sharing: true })
  try {
    const sw = walk(NotesPanel({ engineActive: true })).find(n => n.props?.role === 'switch')
    assert.equal(sw.props.children, 'Let the agent see items of its own chat each turn: On')
    sw.props.onClick()
    await tick()
    assert.deepEqual(calls, [['/engine/settings', 'POST', { inject_notes: false }]])
    assert.equal(navDialogAtom.get(), null)
  } finally {
    reset()
  }
})

test('export: downloads a .json when a document exists, else copies the JSON', async () => {
  const copied = []
  load({ os: { writeClipboard: async text => { copied.push(text); return true } } })
  assert.equal(await exportNotes(null), 'copied')
  const data = JSON.parse(copied[0])
  assert.deepEqual(data.notes.map(n => n.id), ['aa01', 'aa02', 'aa03'])
  assert.deepEqual(Object.keys(data.notes[0]).sort(), ['created', 'expires', 'id', 'text'])
  const anchors = []
  const doc = { createElement: tag => { const a = { tag, click() { this.clicked = true } }; anchors.push(a); return a } }
  assert.equal(await exportNotes(doc), 'downloaded')
  assert.equal(anchors.length, 1)
  assert.ok(anchors[0].clicked)
  assert.match(anchors[0].download, /^navigator-notes-\d{4}-\d{2}-\d{2}\.json$/)
  assert.equal(copied.length, 1, 'a download does not also copy')
})

test('menu: a small ⋯ button; Clear trail asks first, cancel does nothing, confirm clears', async () => {
  const calls = load()
  try {
    let menu = NavMenu({ push: true })
    assert.equal(walk(menu).filter(n => n.props?.role === 'menuitem').length, 0, 'closed by default')
    walk(menu).find(n => n.props?.['aria-label'] === 'More').props.onClick()
    menu = NavMenu({ push: true })
    const items = walk(menu).filter(n => n.props?.role === 'menuitem')
    assert.deepEqual(items.map(textOf).map(s => s.trim()), ['Export notes', 'Clear trail…'])
    items[1].props.onClick()
    assert.equal(navMenuAtom.get(), false, 'the menu closes')
    assert.equal(navDialogAtom.get(), 'clear-trail')
    assert.equal(calls.length, 0, 'nothing is cleared before the confirm')
    let dialog = NavDialogs()
    assert.equal(dialog.type, 'ConfirmDialog')
    assert.equal(dialog.props.destructive, true)
    dialog.props.onClose()
    assert.equal(calls.length, 0)
    navDialogAtom.set('clear-trail')
    dialog = NavDialogs()
    await dialog.props.onConfirm()
    assert.deepEqual(calls, [['/engine/history', 'DELETE', undefined]])
    assert.equal(navDialogAtom.get(), null)
    assert.equal(NavDialogs(), null, 'no dialog mounted when none is open')
  } finally {
    reset()
  }
})

test('a failed call tells the user and changes nothing on screen', async () => {
  plugin.register({ register: () => {}, onEvent: () => {}, rest: async () => { throw new Error('offline') } })
  const { host } = await import('@hermes/plugin-sdk')
  delete host.lastNotificationError
  notesDraftAtom.set('x')
  button(NewNote({ draft: 'x', ttl: '1d' }), 'Add note').props.onClick()
  await tick()
  assert.equal(host.lastNotificationError?.title, 'Could not add the note')
  assert.equal(notesDraftAtom.get(), 'x', 'the text stays so the user can try again')
  reset()
})

// -- session scope: who may see an item -------------------------
const scopeSwitch = body => walk(body).find(n => n.props?.['data-scope-switch'] === 'true')

test('scope: no scope switch while sharing is off (nothing to scope yet)', () => {
  load()
  mock({ sharing: false })
  try {
    assert.equal(scopeSwitch(NotesPanel({ engineActive: true })), undefined)
  } finally {
    reset()
  }
})

test('scope: sharing on shows the scope switch, Off by default (also when the server sends no scope)', () => {
  load()
  mock({ sharing: true })
  try {
    const sw = scopeSwitch(NotesPanel({ engineActive: true }))
    assert.equal(sw.props.role, 'switch')
    assert.equal(sw.props['aria-checked'], false)
    assert.equal(sw.props.children, 'Let every chat see every item: Off')
  } finally {
    reset()
  }
})

test('scope: turning every-chat on opens its own dialog and sends nothing yet', () => {
  const calls = load()
  mock({ sharing: true, scope: 'session' })
  try {
    scopeSwitch(NotesPanel({ engineActive: true })).props.onClick()
    assert.equal(navDialogAtom.get(), 'scope-consent')
    assert.equal(calls.length, 0, 'no server call before the user confirms')
  } finally {
    reset()
  }
})

test('scope dialog: says what is sent and to whom; confirm writes scope consent, cancel does nothing', async () => {
  assert.match(SCOPE_CONSENT_TITLE, /every chat/)
  for (const part of [/model provider/, /every turn of every chat/, /newest/, /including the notes you write here/, /go back to this chat only here at any time/]) {
    assert.match(SCOPE_CONSENT_TEXT, part)
  }
  const calls = load()
  try {
    navDialogAtom.set('scope-consent')
    let dialog = NavDialogs()
    assert.equal(dialog.type, 'ConfirmDialog')
    assert.equal(dialog.props.title, SCOPE_CONSENT_TITLE)
    assert.equal(dialog.props.description, SCOPE_CONSENT_TEXT)
    assert.notEqual(dialog.props.destructive, true)
    dialog.props.onClose()
    assert.equal(navDialogAtom.get(), null)
    assert.equal(calls.length, 0, 'cancel sends nothing')
    navDialogAtom.set('scope-consent')
    dialog = NavDialogs()
    await dialog.props.onConfirm()
    assert.deepEqual(calls, [['/engine/settings', 'POST', { agent_scope: 'all', scope_consent: true }]])
    assert.equal(navDialogAtom.get(), null)
  } finally {
    reset()
  }
})

test('scope: when every chat is on, the switch goes back to this chat only at once (no dialog)', async () => {
  const calls = load()
  mock({ sharing: true, scope: 'all' })
  try {
    const sw = scopeSwitch(NotesPanel({ engineActive: true }))
    assert.equal(sw.props['aria-checked'], true)
    assert.equal(sw.props.children, 'Let every chat see every item: On')
    sw.props.onClick()
    await tick()
    assert.deepEqual(calls, [['/engine/settings', 'POST', { agent_scope: 'session' }]])
    assert.equal(navDialogAtom.get(), null)
  } finally {
    reset()
  }
})

test('scope: the empty state says notes are private and what lets the agent see them', () => {
  assert.match(NOTES_EMPTY_TEXT, /belong to no chat/)
  assert.match(NOTES_EMPTY_TEXT, /let every chat see every item/)
  assert.doesNotMatch(NOTES_EMPTY_TEXT, /Notes are not sent to the model unless you switch on sharing/)
})

test('scope: the settings read keeps only the two known scopes; anything else, or nothing, means this chat only', async () => {
  for (const [sent, want] of [[undefined, 'session'], ['session', 'session'], ['all', 'all'], ['ALL', 'session'], ['everything', 'session'], [true, 'session'], [null, 'session'], [['all'], 'session']]) {
    load({ settings: { inject_notes: true, ...(sent === undefined ? {} : { agent_scope: sent }) } })
    const got = await fetchEngineSettings()
    assert.equal(got.agent_scope, want, `server sent ${JSON.stringify(sent)}`)
    assert.equal(got.inject_notes, true)
  }
})

// -- a note tied to one chat ---------------------------------------------
// New names are read from the module namespace, so on a tree without them a test fails on its own assertion.
import * as P from '../desktop-plugin/desktop/plugin.js'

const ROUTE = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const OTHER = { connectionId: 'remote-1', mode: 'remote', profile: 'default', targetProfile: 'default' }
const OTHER_PROFILE = { connectionId: 'local', mode: 'local', profile: 'work', targetProfile: 'work' }
const recentRows = [
  { session: { id: 'chatB', title: 'Roster banner' }, route: ROUTE },
  { session: { id: 'chatR', title: 'Remote chat' }, route: OTHER },
  { session: { id: 'chatW', title: 'Work chat' }, route: OTHER_PROFILE },
  { session: { id: 'chatC', title: '', preview: 'Trip budget' }, route: ROUTE },
  { session: { id: 'chatD' }, route: ROUTE }
]
const chatSelect = tree => walk(tree).find(n => n.type === 'select' && /a chat/.test(n.props?.['aria-label'] || ''))
const optionsOf = select => walk(select).filter(n => n.type === 'option').map(n => [n.props.value, n.props.children])
const walkAll = node => {
  const out = walk(node)
  for (const n of [...out]) if (typeof n.type === 'function' && n.type.name === 'ChatSelect') out.push(...walk(n.type(n.props)))
  return out
}
const CHATS = [{ id: 'chatB', label: 'Roster banner' }, { id: 'chatC', label: 'Trip budget' }]
function mockWithChats(opts = {}) {
  mock(opts)
  const inner = seenQueries
  setQueryMock(o => {
    inner.push(o)
    const key = o.queryKey.join('/')
    if (key.includes('all-recent')) return { status: 'success', data: { rows: recentRows } }
    if (key.includes('engine-notes')) return { status: 'success', data: { items: opts.items || notes, skew: 0 } }
    if (key.includes('engine-settings')) return { status: 'success', data: { inject_notes: Boolean(opts.sharing) } }
    return { status: 'pending', data: null }
  })
}

test('note chat choices: only the chats of the agent whose engine serves the tab, newest first, with a title', () => {
  assert.equal(typeof P.noteChatChoices, 'function', 'noteChatChoices is exported')
  assert.deepEqual(P.noteChatChoices(recentRows, ROUTE), [
    { id: 'chatB', label: 'Roster banner' }, { id: 'chatC', label: 'Trip budget' }, { id: 'chatD', label: 'Untitled chat' }])
  assert.deepEqual(P.noteChatChoices(recentRows, OTHER).map(c => c.id), ['chatR'])
  assert.deepEqual(P.noteChatChoices(recentRows, null), [], 'no engine agent known: no chat to offer')
  assert.deepEqual(P.noteChatChoices(undefined, ROUTE), [])
})

test('new note: the chat picker defaults to No chat (private); with no chat the POST body is exactly {text, ttl}', async () => {
  const calls = load()
  mock()
  try {
    const form = P.NewNote({ draft: 'buy milk', ttl: '1d', chat: '', chats: CHATS })
    const select = chatSelect(walkAll(form))
    assert.ok(select, 'the New-note form has a chat picker')
    assert.equal(select.props.value, '')
    assert.deepEqual(optionsOf(select), [['', 'No chat (private)'], ['chatB', 'Roster banner'], ['chatC', 'Trip budget']])
    notesDraftAtom.set('buy milk')
    button(form, 'Add note').props.onClick()
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items', 'POST', { text: 'buy milk', ttl: '1d' }])
  } finally {
    reset()
  }
})

test('new note tied to a chat sends its session; the picker goes back to private after the save', async () => {
  const calls = load()
  mock()
  try {
    const picker = chatSelect(walkAll(P.NewNote({ draft: 'x', ttl: '1d', chat: '', chats: CHATS })))
    picker.props.onChange({ target: { value: 'chatB' } })
    assert.equal(P.notesChatAtom?.get(), 'chatB')
    notesDraftAtom.set('banner is blue')
    const form = P.NewNote({ draft: 'banner is blue', ttl: '7d', chat: 'chatB', chats: CHATS })
    assert.equal(chatSelect(walkAll(form)).props.value, 'chatB')
    button(form, 'Add note').props.onClick()
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items', 'POST', { text: 'banner is blue', ttl: '7d', session: 'chatB' }])
    assert.equal(P.notesChatAtom.get(), '', 'the next note starts private again')
  } finally {
    P.notesChatAtom?.set('')
    reset()
  }
})

test('each note shows its chat or Private; its picker re-links (PATCH session) and unlinks (PATCH session null)', async () => {
  const calls = load()
  mock()
  try {
    const linked = { ...notes[0], ref: { session: 'chatB', row: null } }
    let body = walkAll(P.NoteBody({ item: linked, now: NOW, edit: null, chats: CHATS }))
    assert.equal(body.find(n => n.props?.['data-note-chat'] === 'aa01')?.props.children, 'Chat: Roster banner')
    const picker = chatSelect(body)
    assert.equal(picker.props.value, 'chatB')
    picker.props.onChange({ target: { value: 'chatC' } })
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items/aa01', 'PATCH', { session: 'chatC' }])
    picker.props.onChange({ target: { value: '' } })
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items/aa01', 'PATCH', { session: null }])
    body = walkAll(P.NoteBody({ item: notes[1], now: NOW, edit: null, chats: CHATS }))
    assert.equal(body.find(n => n.props?.['data-note-chat'] === 'aa02')?.props.children, 'Private: no chat')
    assert.equal(chatSelect(body).props.value, '')
  } finally {
    reset()
  }
})

test('a note tied to a chat outside the recent list still shows as linked and can be unlinked', async () => {
  const calls = load()
  mock()
  try {
    const item = { ...notes[0], ref: { session: 'chatOld', row: null } }
    const body = walkAll(P.NoteBody({ item, now: NOW, edit: null, chats: CHATS }))
    assert.equal(body.find(n => n.props?.['data-note-chat'] === 'aa01')?.props.children, 'Chat: a chat not in the recent list')
    const picker = chatSelect(body)
    assert.equal(picker.props.value, 'chatOld')
    assert.deepEqual(optionsOf(picker).map(([v]) => v), ['', 'chatOld', 'chatB', 'chatC'])
    picker.props.onChange({ target: { value: '' } })
    await tick()
    assert.deepEqual(calls.at(-1), ['/engine/items/aa01', 'PATCH', { session: null }])
  } finally {
    reset()
  }
})

test('Notes tab: reads the same chat list as All agents and gives the engine agent\'s chats to the form and to each note', () => {
  load()
  mockWithChats()
  try {
    notesViewAtom.set('list')
    const nodes = walkAll(NotesPanel({ engineActive: true, routes: [ROUTE, OTHER, OTHER_PROFILE], engineRoute: ROUTE }))
    const recent = seenQueries.find(o => o.queryKey.join('/').includes('all-recent'))
    assert.ok(recent, 'the tab reads the all-agents list')
    assert.equal(recent.enabled, true)
    const pickers = nodes.filter(n => n.type === 'select' && /a chat/.test(n.props?.['aria-label'] || ''))
    assert.equal(pickers.length, 4, 'one in the form, one on each of the three notes')
    for (const p of pickers) assert.deepEqual(optionsOf(p).map(([v]) => v), ['', 'chatB', 'chatC', 'chatD'])
  } finally {
    reset()
  }
})

test('Notes tab with the engine off: the chat list is not read either', () => {
  load()
  mockWithChats()
  try {
    NotesPanel({ engineActive: false, routes: [ROUTE], engineRoute: ROUTE })
    const recent = seenQueries.filter(o => o.queryKey.join('/').includes('all-recent'))
    assert.ok(recent.length === 1 && recent[0].enabled === false)
  } finally {
    reset()
  }
})

test('texts: a note tied to a chat goes only to that chat; a note with no chat is private', () => {
  assert.match(CONSENT_TEXT, /A note you tie to one chat is sent only to that chat/)
  assert.match(CONSENT_TEXT, /never to another one/)
  assert.match(NOTES_EMPTY_TEXT, /Tie a note to one chat/)
  assert.match(NOTES_EMPTY_TEXT, /no other chat sees it/)
  assert.doesNotMatch(NOTES_EMPTY_TEXT, FORBIDDEN) // the consent text already names the app that restarts
})
