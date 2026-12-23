// A change that Desktop's storage did not keep is an error, and no old copy is deleted for it.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BulkTagDialog,
  SaveViewDialog,
  SessionRow,
  TagDialog,
  addSessionTag,
  getSavedViews,
  getSessionColorOverride,
  getSessionTags,
  invalidateTagsCache,
  isSessionPinned,
  readSessionTagsMap,
  setPluginStorage,
  toggleSessionPin,
  toggleSessionTag,
  writeSessionTagsMap
} from '../desktop-plugin/desktop/plugin.js'
import { local, find, reset } from './action-fixtures.mjs'
import { setStateRunner } from './react-stub.mjs'
import { host } from './sdk-stub.mjs'

// Desktop storage as `lib/storage.ts` behaves: a write that does not fit is dropped without an error.
function quotaStorage() {
  const data = new Map()
  const storage = {
    data,
    full: false,
    get: (key, fallback) => (data.has(key) ? JSON.parse(data.get(key)) : fallback),
    set: (key, value) => { if (!storage.full) data.set(key, JSON.stringify(value)) },
    remove: key => { data.delete(key) }
  }
  return storage
}

function withFullStorage(run) {
  reset()
  const storage = quotaStorage()
  setPluginStorage(storage)
  storage.data.clear()
  return Promise.resolve(run(storage)).finally(() => {
    setStateRunner(null)
    setPluginStorage(null)
  })
}

test('D1 bulk tag with full storage shows an error, not a success, and shows no tag', () => withFullStorage(storage => {
  storage.full = true
  setStateRunner(initial => (initial === '' ? 'keep' : initial)) // the typed tag name
  const dialog = BulkTagDialog({ open: true, onOpenChange: () => {}, ids: ['s1', 's2'], route: local })
  find(dialog, n => n.type === 'Button' && n.props.children === 'Add tag')[0].props.onClick()
  assert.equal(host.lastNotification, undefined, 'no "Tagged 2 sessions"')
  assert.match(String(host.lastNotificationError?.err?.message), /storage/i)
  assert.deepEqual(getSessionTags('s1', local), [], 'the screen shows what is stored')
}))

test('D1 the tag dialog reports a tag that could not be saved, and keeps the stored tags', () => withFullStorage(storage => {
  addSessionTag('other', 'keep', local)
  addSessionTag('s1', 'first', local)
  storage.full = true
  const dialog = () => TagDialog({ open: true, onOpenChange: () => {}, session: { id: 's1' }, route: local })
  find(dialog(), n => n.type === 'button' && n.props.children === '+ keep')[0].props.onClick()
  assert.match(String(host.lastNotificationError?.err?.message), /storage/i)
  assert.deepEqual(getSessionTags('s1', local), ['first'])

  delete host.lastNotificationError
  storage.full = false
  find(dialog(), n => n.type === 'button' && n.props.children === '+ keep')[0].props.onClick()
  assert.equal(host.lastNotificationError, undefined)
  assert.deepEqual(getSessionTags('s1', local), ['first', 'keep'], 'control: with space it is saved')
}))

test('D1 a tag toggle that could not be saved is reported', () => withFullStorage(storage => {
  storage.full = true
  toggleSessionTag('s1', 'keep', local)
  assert.match(String(host.lastNotificationError?.err?.message), /storage/i)
  assert.deepEqual(getSessionTags('s1', local), [])

  delete host.lastNotificationError
  storage.full = false
  toggleSessionTag('s1', 'keep', local)
  assert.deepEqual(getSessionTags('s1', local), ['keep'], 'control: with space it is saved')
  assert.equal(host.lastNotificationError, undefined)
}))

test('D1 a colour and a saved view that could not be saved are reported', () => withFullStorage(storage => {
  storage.full = true
  const row = SessionRow({ session: { id: 's1', title: 'One' }, focused: false, allProjects: [], route: local })
  find(row, n => n.type === 'ColorSwatches')[0].props.onChange('#112233')
  assert.match(String(host.lastNotificationError?.err?.message), /storage/i)
  assert.equal(getSessionColorOverride('s1', local), null)

  const closed = []
  const dialog = SaveViewDialog({ open: true, onOpenChange: value => closed.push(value), route: local, query: '#keep', mode: 'sessions' })
  const result = find(dialog, n => n.type === 'Button' && n.props.children === 'Save')[0].props.onClick()
  assert.equal(result.ok, false)
  assert.equal(host.lastNotification.kind, 'error')
  assert.match(host.lastNotification.message, /storage/i)
  assert.deepEqual([closed, getSavedViews(local)], [[], []], 'the dialog stays open and no view is shown')
}))

test('D2 a pin that could not be saved is an error', () => withFullStorage(async storage => {
  storage.full = true
  await assert.rejects(() => toggleSessionPin('s1', false, local), /storage/i)
  assert.equal(isSessionPinned('s1', {}, local), false)
}))

const LEGACY_KEY = 'hermes.desktop.sessionTags.v2.local.default'
function withPageStorage(entries, run) {
  const page = new Map(Object.entries(entries))
  globalThis.window = { localStorage: { getItem: key => page.get(key) ?? null, removeItem: key => page.delete(key) } }
  return Promise.resolve(run(page)).finally(() => { delete globalThis.window })
}

test('D3 an import of old tags that does not fit keeps the old copy, shows the tags and tries again', () =>
  withFullStorage(storage => withPageStorage({ [LEGACY_KEY]: JSON.stringify({ s1: ['old'] }) }, page => {
    storage.full = true
    assert.deepEqual(readSessionTagsMap(local), { s1: ['old'] }, 'the tags still show')
    assert.ok(page.has(LEGACY_KEY), 'the only copy is not deleted')

    invalidateTagsCache() // another window wrote to storage
    assert.deepEqual(readSessionTagsMap(local), { s1: ['old'] }, 'and they show after a cache reset')

    storage.full = false
    invalidateTagsCache()
    assert.deepEqual(readSessionTagsMap(local), { s1: ['old'] })
    assert.equal(page.has(LEGACY_KEY), false, 'the old copy goes once the new copy exists')
    setPluginStorage(storage) // a Desktop restart
    assert.deepEqual(readSessionTagsMap(local), { s1: ['old'] })
  })))

test('D3 tags that a later edit saves do not come back after the user removes them', () =>
  withFullStorage(storage => withPageStorage({ [LEGACY_KEY]: JSON.stringify({ s1: ['old'] }) }, page => {
    storage.full = true
    readSessionTagsMap(local)
    storage.full = false
    addSessionTag('s2', 'new', local)
    assert.deepEqual(readSessionTagsMap(local), { s1: ['old'], s2: ['new'] }, 'the edit saves old and new tags together')
    assert.equal(page.has(LEGACY_KEY), false)
    writeSessionTagsMap(local, {})
    setPluginStorage(storage)
    assert.deepEqual(readSessionTagsMap(local), {})
  })))

test('D5 a malformed old copy is ignored and kept', () =>
  withFullStorage(() => withPageStorage({ [LEGACY_KEY]: '{not json' }, page => {
    assert.deepEqual(readSessionTagsMap(local), {})
    assert.ok(page.has(LEGACY_KEY))
  })))
