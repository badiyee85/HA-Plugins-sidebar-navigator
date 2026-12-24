// The row menu's Archive must archive the chat in Hermes, not hide it.
// Runs the plugin's own function against the REAL gateway handlers in a throwaway home.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { addToSelection, archiveSession, fetchSessionMessages, keepRecentRow, renameSession, selectionAtom, selectionFor } from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { liveBackendAvailable, startGateway } from './live/gateway.mjs'

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const skip = liveBackendAvailable() ? false : 'no Hermes checkout with a working Python found'

let gw
before(async () => { if (!skip) gw = await startGateway() })
after(async () => { await gw?.stop() })

const notes = []
function useBackend(override) {
  resetRouteMocks()
  notes.length = 0
  host.notify = note => notes.push(note.kind)
  host.notifyError = () => notes.push('error')
  const sent = []
  setRouteMockHandler(async (method, params) => {
    sent.push(method)
    if (override?.[method]) return override[method](params)
    return gw.call(method, params)
  })
  return sent
}

let counter = 0
async function seed(extra = {}) {
  const id = `arch-${++counter}`
  await gw.seed({ sessions: [{ id, title: `Title ${id}`, cwd: '/tmp', messages: 4, ...extra }] })
  return id
}
const flags = id => gw.call('__flags__', { id })
const ended = id => gw.call('__ended__', { id })
const NOT_ENDED = { at: null, reason: null }
// The real recent-list handler, then the plugin's own row filter: what the list shows.
const recent = async () => (await gw.call('__recent__', {})).rows.filter(keepRecentRow).map(row => row.id)
const liveRows = async id => (await gw.call('session.active_list', {})).sessions.filter(s => s.session_key === id)

test('stored: a chat that is not open is archived, not hidden, and leaves no live runtime', { skip }, async () => {
  const sent = useBackend()
  const id = await seed()
  assert.ok((await recent()).includes(id), 'control: the chat is in the recent list first')
  await archiveSession(id, route)
  assert.deepEqual(await flags(id), { archived: true, hidden: false })
  assert.ok(!(await recent()).includes(id), 'it left the recent list')
  assert.deepEqual(await liveRows(id), [], 'no live runtime')
  assert.deepEqual(await ended(id), NOT_ENDED, 'a chat that is marked ended can be pruned')
  assert.deepEqual(sent, ['session.active_list', 'session.archive'], 'the running check, then one call')
  assert.deepEqual(notes, ['success'])
})

test('Export and Rename of a chat that is not open mark it ended, as the README says (real gateway)', { skip }, async () => {
  useBackend()
  const [exported, renamed] = [await seed(), await seed()]
  await fetchSessionMessages({ id: exported }, route)
  await renameSession({ id: renamed }, route, 'Renamed')
  for (const id of [exported, renamed]) assert.equal((await ended(id)).reason, 'tui_close')
})

test('open: a chat that is already open is archived and is not closed', { skip }, async () => {
  const sent = useBackend()
  const id = await seed()
  await gw.call('session.resume', { session_id: id, lazy: true })
  await archiveSession(id, route)
  assert.deepEqual(await flags(id), { archived: true, hidden: false })
  assert.ok(!sent.includes('session.close'), 'Navigator never closes a chat it did not open')
  assert.equal((await liveRows(id)).length, 1)
})

test('pinned: an archived pinned chat leaves the list and is unpinned', { skip }, async () => {
  useBackend()
  const pins = []
  host.sessions = { pin: (sessionId, value) => pins.push([sessionId, value]) }
  const id = await seed({ pinned: true })
  await archiveSession(id, route)
  assert.deepEqual(await flags(id), { archived: true, hidden: false })
  assert.ok(!(await recent()).includes(id))
  assert.deepEqual(pins, [[id, false]])
  assert.deepEqual(await ended(id), NOT_ENDED)
})

test('old backend: without session.archive the user gets an error and nothing is hidden', { skip }, async () => {
  const sent = useBackend({ 'session.archive': () => { throw new Error('unknown method: session.archive') } })
  const id = await seed()
  await archiveSession(id, route)
  assert.deepEqual(await flags(id), { archived: false, hidden: false })
  assert.deepEqual(sent, ['session.active_list', 'session.archive'], 'no silent fallback to hide, and the chat is not opened')
  assert.deepEqual(notes, ['error'])
})

// Desktop refuses before it sends (this window never resumed the chat); a canonical backend refuses
// an old revision. Both need a resume first. v1's live-backend test runs Desktop's own protocol class.
const NEVER_RESUMED = 'Session revision unavailable; reopen the session before editing metadata'

test('a refusal that asks for a new revision: the chat is resumed once, then archived', { skip }, async () => {
  for (const refusal of [NEVER_RESUMED, 'revision_conflict']) {
    let resumed = false
    const sent = useBackend({
      'session.resume': params => { resumed = true; return gw.call('session.resume', params) },
      'session.archive': params => {
        if (!resumed) throw new Error(refusal)
        return gw.call('session.archive', params)
      }
    })
    const id = await seed()
    await archiveSession(id, route)
    assert.deepEqual(notes, ['success'], refusal)
    assert.deepEqual(await flags(id), { archived: true, hidden: false })
    assert.deepEqual(sent, ['session.active_list', 'session.archive', 'session.active_list', 'session.resume', 'session.archive', 'session.active_list', 'session.close'])
  }
})

test('every other refusal is shown, and the chat is not resumed for it', { skip }, async () => {
  for (const refusal of ['session not found', 'session_busy', 'timed out']) {
    const sent = useBackend({ 'session.archive': () => { throw new Error(refusal) } })
    await archiveSession(await seed(), route)
    assert.deepEqual(notes, ['error'], refusal)
    assert.deepEqual(sent, ['session.active_list', 'session.archive'])
  }
})

test('the resume after such a refusal fails: an error shows and nothing is written', { skip }, async () => {
  const sent = useBackend({
    'session.archive': () => { throw new Error(NEVER_RESUMED) },
    'session.resume': () => { throw new Error('session not found') }
  })
  const id = await seed()
  await archiveSession(id, route)
  assert.deepEqual(await flags(id), { archived: false, hidden: false })
  assert.equal(sent.filter(method => method === 'session.archive').length, 1)
  assert.deepEqual(notes, ['error'])
})

// preview.8 (B2): a row Archive of a ticked chat drops it from the bulk selection; the other ticks stay.
test('row Archive of a ticked chat drops it from the bulk selection (real gateway)', { skip }, async () => {
  useBackend()
  const [gone, kept] = [await seed(), await seed()]
  selectionAtom.set(addToSelection({ active: true, routeKey: '', ids: [] }, route, [gone, kept]))
  try {
    await archiveSession(gone, route)
    assert.deepEqual(await flags(gone), { archived: true, hidden: false }, 'control: the chat is archived in Hermes')
    assert.deepEqual(selectionFor(selectionAtom.get(), route), [kept], 'only the archived chat left the selection')
  } finally {
    selectionAtom.set({ active: false, routeKey: '', ids: [] })
  }
})

test('a refused row Archive keeps the chat ticked (real gateway)', { skip }, async () => {
  useBackend({ 'session.archive': () => { throw new Error('unknown method: session.archive') } })
  const id = await seed()
  selectionAtom.set(addToSelection({ active: true, routeKey: '', ids: [] }, route, [id]))
  try {
    await archiveSession(id, route)
    assert.deepEqual(await flags(id), { archived: false, hidden: false })
    assert.deepEqual(selectionFor(selectionAtom.get(), route), [id], 'still ticked, so the user can retry')
  } finally {
    selectionAtom.set({ active: false, routeKey: '', ids: [] })
  }
})
