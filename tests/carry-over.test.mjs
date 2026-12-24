// A person who updates to 3.0.0 keeps every mark: tags, pins, colours, unread marks, saved views.
//
// tests/fixtures/desktop-storage.json holds what Desktop's localStorage contained after the REAL old
// builds ran: the public 0.12.2 (plugin id `ha-sidebar-navigator`), and 2.0.0-preview.12-dev (plugin id
// `sidebar-navigator-v2forked`). The public line has the same id as 3.0.0, so its marks stay where they
// are. The preview's marks are copied once, and its own copies are never changed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host } from './sdk-stub.mjs'

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/desktop-storage.json', import.meta.url), 'utf8'))
const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const remote = { connectionId: 'machine-b', mode: 'remote', profile: 'work', targetProfile: 'work' }
const PREVIEW = 'hermes.plugin.sidebar-navigator-v2forked.'
const OWN = 'hermes.plugin.ha-sidebar-navigator.'

// A page storage with a size limit, and Desktop's ctx.storage on top of it (it swallows a quota error).
function desktop(entries) {
  const data = new Map(Object.entries(entries))
  const box = { limit: Infinity }
  const size = skip => [...data].reduce((sum, [k, v]) => sum + (k === skip ? 0 : k.length + v.length), 0)
  const localStorage = {
    getItem: k => data.get(k) ?? null,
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
      const raw = localStorage.getItem(OWN + k)
      return raw === null ? fallback : JSON.parse(raw)
    },
    set: (k, v) => { try { localStorage.setItem(OWN + k, JSON.stringify(v)) } catch { /* swallowed by Desktop */ } },
    remove: k => localStorage.removeItem(OWN + k)
  }
  const start = () => plugin.register({ storage, os: {}, register() {} })
  return { data, start, fill: (room = 0) => { box.limit = size() + room }, free: () => { box.limit = Infinity } }
}

function withDesktop(entries, run) {
  return async () => {
    const saved = { window: globalThis.window, sessions: host.sessions }
    const box = desktop(entries)
    globalThis.window = { localStorage: pageOf(box), location: { hash: '' }, addEventListener() {} }
    delete host.sessions
    try {
      box.start()
      await run(box)
    } finally {
      if (saved.window === undefined) delete globalThis.window
      else globalThis.window = saved.window
      if (saved.sessions !== undefined) host.sessions = saved.sessions
      nav.setPluginContext({})
      nav.setPluginStorage(null)
    }
  }
}
const pageOf = box => ({
  getItem: k => box.data.get(k) ?? null,
  setItem: () => { throw new Error('the plugin writes only through ctx.storage') },
  removeItem: k => { box.data.delete(k) },
  key: i => [...box.data.keys()][i] ?? null,
  get length() { return box.data.size }
})

const marks = route => ({
  tags: nav.readSessionTagsMap(route),
  pins: ['chat-1', 'chat-3', 'chat-4'].filter(id => nav.isSessionPinned(id, {}, route)),
  colours: Object.fromEntries(['chat-1', 'chat-6'].map(id => [id, nav.getSessionColorOverride(id, route)]).filter(([, c]) => c)),
  unread: ['chat-2', 'chat-7'].filter(id => unreadShown(id, route)),
  views: nav.getSavedViews(route).map(({ name, query, mode }) => [name, query, mode])
})
// The row draws an unread chat with a bold title.
function unreadShown(id, route) {
  const nodes = []
  const walk = node => {
    if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') { nodes.push(node); walk(node.props?.children) }
  }
  walk(nav.SessionRow({ session: { id, title: 'T' }, route }))
  return nodes.some(n => n.props?.children === 'Mark as read')
}
const previewCopy = data => [...data].filter(([key]) => key.startsWith(PREVIEW))

test('a user of the public 0.12.2 keeps every mark, and nothing is written at the start',
  withDesktop(fixtures['public 0.12.2'], ({ data }) => {
    assert.deepEqual(Object.fromEntries([...data]), fixtures['public 0.12.2'])
    assert.deepEqual(marks(local), {
      tags: { 'chat-1': ['work', 'urgent'], 'chat-2': ['later'] },
      pins: ['chat-3'],
      colours: { 'chat-1': '#3366ff' },
      unread: ['chat-2'],
      views: [['Work', '#work', 'projects'], ['Late', '#later', 'sessions']]
    })
    assert.deepEqual(marks(remote), { tags: { 'chat-9': ['remote'] }, pins: ['chat-1'], colours: {}, unread: [], views: [] })
  }))

test('a user of only the preview keeps every mark, for each agent, and the preview’s copies stay',
  withDesktop(fixtures['preview 12 only'], ({ data, start }) => {
    const expected = {
      tags: { 'chat-1': ['solo'] },
      pins: ['chat-1'],
      colours: { 'chat-1': '#3366ff' },
      unread: ['chat-2'],
      views: [['Solo', '#solo', 'projects']]
    }
    assert.deepEqual(marks(local), expected)
    assert.deepEqual(marks(remote).tags, { 'chat-9': ['away'] })
    assert.deepEqual(previewCopy(data), Object.entries(fixtures['preview 12 only']), 'the old copies are unchanged')

    // The preview's data goes away later: the marks are Navigator's own by then.
    for (const [key] of previewCopy(data)) data.delete(key)
    start()
    assert.deepEqual(marks(local), expected)
    assert.deepEqual(marks(remote).tags, { 'chat-9': ['away'] })
  }))

test('a user of 0.12.2 who moved to the preview keeps the preview’s marks and gets back those that the preview did not copy',
  withDesktop(fixtures['public 0.12.2, then preview 12'], ({ data }) => {
    assert.deepEqual(marks(local), {
      tags: { 'chat-1': ['work'], 'chat-2': ['later'], 'chat-5': ['new'] }, // `urgent` was removed in the preview
      pins: ['chat-3', 'chat-4'],
      colours: { 'chat-1': '#ff6633', 'chat-6': '#33cc66' }, // the newer colour of chat-1 wins
      unread: ['chat-2', 'chat-7'],
      views: [['work', '#work report', 'sessions'], ['Mine', '#new', 'projects'], ['Late', '#later', 'sessions']]
    })
    assert.deepEqual(marks(remote), { tags: { 'chat-9': ['remote'] }, pins: ['chat-1'], colours: {}, unread: [], views: [] },
      'an agent that the preview never opened')
    assert.equal(nav.pinnedOnlyAtom.get(), true, 'the Pinned filter stays on')
    assert.deepEqual(JSON.parse(data.get(`${OWN}beforePreview.sessionTags.v2.local.default`)), { 'chat-1': ['work', 'urgent'], 'chat-2': ['later'] },
      'the replaced tags are kept aside')
  }))

test('the carry-over runs once: a mark removed in 3.0.0 does not come back at the next start',
  withDesktop(fixtures['public 0.12.2, then preview 12'], async ({ start }) => {
    nav.writeSessionTagsMap(local, { 'chat-1': ['work'] })
    nav.setSessionColorOverride('chat-6', null, local)
    await nav.toggleSessionPin('chat-4', true, local)
    await nav.toggleSessionPin('chat-3', true, local)
    await nav.toggleSessionUnread('chat-7', true, local)
    for (const view of nav.getSavedViews(local)) nav.deleteView(local, view.id)
    nav.setPinnedOnly(false)
    start()
    assert.deepEqual(marks(local), { tags: { 'chat-1': ['work'] }, pins: [], colours: { 'chat-1': '#ff6633' }, unread: ['chat-2'], views: [] })
    assert.equal(nav.pinnedOnlyAtom.get(), false)
  }))

test('tags that were all removed in the preview do not come back from the public line’s old copy', () => {
  const entries = { ...fixtures['public 0.12.2'], [`${PREVIEW}v1TagsImported.v2.local.default`]: 'true' }
  return withDesktop(entries, () => assert.deepEqual(nav.readSessionTagsMap(local), {}))()
})

test('tags of a preview that never copied the public tags are added to them', () => {
  const entries = {
    [`${OWN}sessionTags.v2.local.default`]: JSON.stringify({ s1: ['work', 'urgent'], s2: ['school'] }),
    [`${PREVIEW}sessionTags.v2.local.default`]: JSON.stringify({ s1: ['mine'] })
  }
  return withDesktop(entries, () => assert.deepEqual(nav.readSessionTagsMap(local), { s1: ['mine', 'work', 'urgent'], s2: ['school'] }))()
})

test('with full storage the marks show, no old copy is touched, and a later start stores them',
  async () => {
    const fixture = fixtures['public 0.12.2, then preview 12']
    const saved = globalThis.window
    const box = desktop(fixture)
    const priorSessions = host.sessions
    delete host.sessions
    globalThis.window = { localStorage: pageOf(box), location: { hash: '' }, addEventListener() {} }
    try {
      box.fill()
      for (const round of ['first', 'second']) {
        box.start()
        assert.deepEqual(marks(local).pins, ['chat-3', 'chat-4'], `${round} start`)
        assert.deepEqual(marks(local).tags['chat-5'], ['new'], `${round} start`)
        assert.deepEqual(marks(local).views.length, 3, `${round} start`)
        assert.deepEqual(previewCopy(box.data), previewCopy(new Map(Object.entries(fixture))))
      }
      box.free()
      // The next change stores the held marks too, and closes the carry-over of that key.
      await nav.toggleSessionPin('chat-4', true, local)
      assert.deepEqual(JSON.parse(box.data.get(`${OWN}pins.v2.local.default`)), ['chat-3'])
      box.start()
      assert.deepEqual(marks(local).pins, ['chat-3'], 'the unpinned chat does not come back')
      assert.equal(marks(local).views.length, 3)
      assert.ok(box.data.has(`${OWN}views.v2.local.default`))
    } finally {
      globalThis.window = saved
      if (saved === undefined) delete globalThis.window
      if (priorSessions !== undefined) host.sessions = priorSessions
      nav.setPluginContext({})
      nav.setPluginStorage(null)
    }
  })

test('damaged preview data changes nothing', () => {
  const entries = {
    [`${OWN}sessionTags.v2.local.default`]: JSON.stringify({ s1: ['mine'] }),
    [`${PREVIEW}sessionTags.v2.local.default`]: '{not json',
    [`${PREVIEW}pins.v2.local.default`]: '"text"',
    [`${PREVIEW}colors.v2.local.default`]: '[1]'
  }
  return withDesktop(entries, () => {
    assert.deepEqual(marks(local), { tags: { s1: ['mine'] }, pins: [], colours: {}, unread: [], views: [] })
  })()
})
