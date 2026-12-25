// One chat, more than one id (case ids D1 and so on).
// The gateway here has the rules of a shared (canonical) gateway behind Desktop, as recorded from a real one.
import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { renderWith } from './react-stub.mjs'
import { EMPTY, fakeGateway, find, legacy, local, machineB, settle } from './action-fixtures.mjs'
import { AT_WORK, READ_ONLY } from './live/action-matrix.mjs'

const refusal = (reason, message = reason) => Object.assign(new Error(message), { data: { reason } })
const unknown = method => refusal('unknown_method', `unknown method: ${method} — not available on this Hermes backend`)

let serial = 0
/** A chat with `segments` ids and its row in All agents and Projects: the newest id, and all ids in `_lineage_ids`. */
function chat(segments = 2) {
  serial += 1
  const ids = Array.from({ length: segments }, (_, i) => (i === 0 ? `local-${serial}` : `seg-${serial}-${i}`))
  const row = { id: ids.at(-1), title: `Chat ${serial}`, message_count: 4, profile: 'default', last_active: 100 + serial }
  return { ids, first: ids[0], tip: ids.at(-1), row: segments > 1 ? { ...row, _lineage_ids: ids } : row }
}

function sharedGateway(chats, { status = {}, refuse = {}, during = {}, notAttached = [] } = {}) {
  const state = { calls: [], deleted: [], branched: [], moved: [], archived: [], status }
  const owner = id => chats.find(c => c.ids.includes(id))
  const attached = new Set()
  const byFirst = id => { if (owner(id)?.first !== id || (notAttached.includes(id) && !attached.has(id))) throw new Error('Session revision unavailable; reopen the session before editing metadata') }
  state.sent = method => state.calls.filter(call => call[0] === method).map(call => call[1])
  setRouteMockHandler(async (method, params) => {
    state.calls.push([method, params])
    if (refuse[method]) throw refuse[method]
    during[method]?.(state)
    if (method === 'session.active_list') return { sessions: chats.filter(c => state.status[c.first]).map(c => ({ id: c.first, session_key: c.first, status: state.status[c.first], started_at: 1, last_active: 1 })) }
    if (['session.delete', 'session.close'].includes(method)) throw unknown(method)
    if (method === 'session.resume') {
      attached.add(owner(params.session_id).first)
      return { session_id: owner(params.session_id).first, revision: 7, execution_generation: 3 }
    }
    if (method === 'session.mutate') {
      assert.deepEqual([params.operation, params.expected_revision, params.expected_generation, params.payload], ['delete', 7, 3, {}])
      assert.ok(params.request_id)
      if ((state.status[owner(params.session_id).first] ?? 'idle') !== 'idle') throw refusal('session_busy')
      state.deleted.push(owner(params.session_id).first)
    }
    if (method === 'session.archive') { byFirst(params.session_id); state.archived.push(params.session_id) }
    if (method === 'session.workspace.move') { byFirst(params.session_key); state.moved.push([params.session_key, params.cwd]) }
    if (method === 'session.branch_stored') { byFirst(params.parent_session_id); state.branched.push(params.parent_session_id); return { stored_session_id: 'copy' } }
    return {}
  })
  return state
}

const words = node => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('') : typeof node === 'object' ? words(node.props?.children) : String(node))
function draw(node, out = []) {
  if (Array.isArray(node)) node.forEach(n => draw(n, out))
  else if (node && typeof node === 'object') {
    out.push(node)
    draw(typeof node.type === 'function' ? node.type(node.props) : node.props?.children, out)
  }
  return out
}
const PROJECT = { id: 'p', label: 'Dummy', path: '/dummy/b' }
/** One item of the row menu, to its end. */
async function click(label, row, route = legacy) {
  const slots = []
  const tree = () => draw(renderWith(slots, () => nav.SessionRow({ session: row, focused: false, allProjects: [PROJECT], route })))
  tree().find(n => n.type === 'ContextMenuItem' && words(n) === label).props.onSelect()
  if (label === 'Delete') await tree().find(n => n.type === 'ConfirmDialog').props.onConfirm()
  await settle()
}
const show = (row, route = legacy) => draw(nav.SessionRow({ session: row, focused: false, allProjects: [], route }))
const methods = state => state.calls.map(([method]) => method)
const CHANGES = ['session.delete', 'session.mutate', 'session.archive', 'session.workspace.move', 'session.branch_stored', 'session.close', 'session.resume']
const changes = state => methods(state).filter(method => CHANGES.includes(method))

beforeEach(() => {
  resetRouteMocks()
  setQueryMock(null)
  nav.selectionAtom.set(EMPTY)
  nav.focusAtom.set('')
  host.state.busyBySession.set({})
})

test('D4 R1 a compacted chat at work is refused by row and bulk Delete and Archive, and nothing is sent to change it', async () => {
  for (const status of ['working', 'waiting', 'starting', 'some-new-status']) {
    for (const route of [legacy, local, machineB]) {
      const c = chat(3)
      const state = sharedGateway([c], { status: { [c.first]: status } })
      for (const label of ['Delete', 'Archive']) {
        delete host.lastNotification
        await click(label, c.row, route)
        assert.match(String(host.lastNotification?.message), /still at work/, `${label} ${status} ${route.mode}`)
      }
      for (const action of ['delete', 'archive', 'move']) {
        const outcome = await nav.bulkMutate(action, [c.tip], route, { cwd: '/dummy/b' })
        assert.deepEqual([outcome.done, outcome.skipped], [[], [c.tip]], `bulk ${action}`)
      }
      assert.deepEqual(changes(state), [], `${status} ${route.mode}`)
    }
  }
})

test("D4 Desktop's own busy map refuses it too, when it names the first id", async () => {
  const c = chat()
  const state = sharedGateway([c])
  show(c.row)
  host.state.busyBySession.set({ [c.first]: true })
  assert.deepEqual((await nav.bulkMutate('delete', [c.tip], legacy)).skipped, [c.tip])
  assert.deepEqual(changes(state), [])
})

test('D4 a compacted chat that starts a turn during a bulk Delete stays, and its turn is not ended', async () => {
  const [a, late] = [chat(), chat()]
  const state = sharedGateway([a, late], { status: { [late.first]: 'idle' }, during: { 'session.mutate': now => { now.status[late.first] = 'working' } } })
  for (const c of [a, late]) show(c.row)
  const outcome = await nav.bulkMutate('delete', [a.tip, late.tip], legacy)
  assert.deepEqual([outcome.done, outcome.failed.map(f => f.id)], [[a.tip], [late.tip]])
  assert.match(outcome.failed[0].error.message, /at work now/)
  assert.deepEqual([state.sent('session.close'), state.deleted], [[], [a.first]])
})

test('D1 D2 D7 Delete on a shared gateway: the answer "unknown method" leads to one fenced delete of the whole chat', async () => {
  for (const route of [legacy, local, machineB]) for (const segments of [1, 2, 3]) {
    const [a, b] = [chat(segments), chat(segments)]
    const state = sharedGateway([a, b], { status: { [a.first]: 'idle' } })
    await click('Delete', a.row, route)
    assert.equal(host.lastNotification.message, 'Session deleted')
    show(b.row, route)
    assert.deepEqual((await nav.bulkMutate('delete', [b.tip], route)).done, [b.tip])
    assert.deepEqual(state.deleted, [a.first, b.first])
    assert.deepEqual(state.sent('session.mutate').map(params => params.session_id), [a.first, b.first])
    assert.notEqual(...state.sent('session.mutate').map(params => params.request_id))
  }
})

test('D5 a turn that starts after the running check: Hermes refuses the delete, and the user reads why', async () => {
  const c = chat()
  const startsLate = { 'session.resume': state => { state.status[c.first] = 'working' } }
  let state = sharedGateway([c], { during: startsLate })
  await click('Delete', c.row)
  assert.equal(host.lastNotificationError.err.message, AT_WORK)
  assert.deepEqual(state.deleted, [])
  state = sharedGateway([c], { during: startsLate })
  const outcome = await nav.bulkMutate('delete', [c.tip], legacy)
  assert.deepEqual([outcome.done, outcome.failed.length], [[], 1])
  assert.equal(host.lastNotification.message, `1 failed (${AT_WORK})`)
})

test('D3 D6 a delete that fails for another reason tries no second way; a standalone gateway gets one call', async () => {
  const c = chat()
  const state = sharedGateway([c], { refuse: { 'session.delete': new Error('session not found') } })
  await click('Delete', c.row)
  assert.deepEqual(changes(state), ['session.delete'])
  assert.match(host.lastNotificationError.err.message, /session not found/)

  const own = fakeGateway()
  const other = chat()
  await click('Delete', other.row)
  assert.deepEqual([own.deleted, changes(own)], [[other.tip], ['session.delete']], 'the id of the row, as before')
})

test('D9 the window leaves a deleted chat that it shows under the other id', async () => {
  host.state.focusedSessionOwner.set({ connectionId: '', profile: 'default' })
  try {
    for (const status of [undefined, 'idle']) {
      const c = chat()
      delete host.lastNavigated
      let leftFirst
      sharedGateway([c], { status: { [c.first]: status }, during: { 'session.resume': () => { leftFirst = host.lastNavigated === '/' } } })
      nav.focusAtom.set(c.first)
      await click('Delete', c.row)
      assert.deepEqual([host.lastNavigated, leftFirst], ['/', status === 'idle'], 'an open chat is left before the delete')
    }
  } finally {
    host.state.focusedSessionOwner.set({ connectionId: 'local', profile: 'default' })
  }
})

test('M1 D10 marks stay under the id of the row until a Delete, which removes them under each id of that chat only', async () => {
  const [c, other] = [chat(), chat()]
  sharedGateway([c, other])
  for (const id of [c.first, c.tip, other.tip]) {
    nav.setSessionTags(id, [`tag-${id}`], legacy)
    nav.setSessionColorOverride(id, '#123456', legacy)
    await nav.toggleSessionUnread(id, false, legacy)
    await nav.toggleSessionPin(id, false, legacy)
  }
  const marks = id => [nav.getSessionTags(id, legacy).length, Boolean(nav.getSessionColorOverride(id, legacy)), nav.isSessionPinned(id, {}, legacy)]
  const tree = show(c.row)
  assert.ok(tree.some(n => n.props?.['data-unread']) && tree.some(n => n.props?.['data-pinned-indicator']) && tree.some(n => n.props?.['data-session-color']))
  assert.deepEqual(tree.find(n => n.type === nav.SessionTagBadges).props.tags, [`tag-${c.tip}`], 'the marks of the id that the row has today')
  await click('Branch', c.row)
  await click('Dummy', c.row)
  assert.deepEqual([marks(c.first), marks(c.tip)], [[1, true, true], [1, true, true]], 'Branch and Move leave them')
  await click('Delete', c.row)
  assert.deepEqual([marks(c.first), marks(c.tip), marks(other.tip)], [[0, false, false], [0, false, false], [1, true, true]])
})

test('D10 a read that was in flight does not bring the chat back under its other id', async () => {
  const c = chat()
  sharedGateway([c])
  await click('Delete', c.row, local)
  const late = { ...c.row, id: c.first, _lineage_ids: undefined }
  const { rows } = await nav.fetchAllRecent([local], { listPersistedSessions: async () => ({ sessions: [late, chat().row] }) }, {})
  assert.equal(rows.length, 1)
})

test('B1 B2 B4 Branch and Move of a compacted chat go to the id that Hermes gives, once', async () => {
  for (const route of [legacy, local, machineB]) for (const status of [undefined, 'idle']) {
    host.ensureAgent = async () => {}
    const c = chat(3)
    const state = sharedGateway([c], { status: { [c.first]: status } })
    await click('Branch', c.row, route)
    await click('Dummy', c.row, route)
    assert.equal(host.lastNotificationError, undefined)
    assert.deepEqual((await nav.bulkMutate('move', [c.tip], route, { cwd: '/dummy/c' })).done, [c.tip])
    assert.deepEqual([state.branched, state.moved], [[c.first], [[c.first, '/dummy/b'], [c.first, '/dummy/c']]])
    assert.equal(host.lastOpenedSession.sessionId, 'copy')
  }
  host.ensureAgent = undefined
})

test('B3 B4 a plain chat needs one call; a Branch or Move that may have worked is not sent again', async () => {
  const c = chat(1)
  let state = sharedGateway([c])
  await click('Branch', c.row)
  await click('Dummy', c.row)
  assert.deepEqual(changes(state), ['session.branch_stored', 'session.workspace.move'])
  const lost = new Error('request timed out after 30s: session.mutate')
  state = sharedGateway([c], { refuse: { 'session.branch_stored': lost, 'session.workspace.move': lost } })
  await click('Branch', c.row)
  await click('Dummy', c.row)
  assert.deepEqual(changes(state), ['session.branch_stored', 'session.workspace.move'])
})

test('R2 R3 each view shows the sprite, the questions and the active count of a compacted chat', () => {
  const c = chat(3)
  const activity = nav.summarizeLiveActivity([{ id: c.first, session_key: c.first, status: 'working' }], [{ session_id: c.tip, subagents: 2, tasks: [{ goal: 'count' }] }], Date.now(), local)
  // The Timeline row has the first id.
  const timelineRow = { ...c.row, id: c.first }
  setQueryMock(({ queryKey }) => ({
    status: 'success',
    data: queryKey.includes('all-recent') ? { rows: [{ session: c.row, route: local }] }
      : queryKey.includes('sessions') ? { sessions: [timelineRow] }
        : { projects: [{ ...PROJECT, sessionCount: 1, previewSessions: [c.row] }] }
  }))
  const askedAgent = { connectionId: 'local', profile: 'default', resolved: true }
  const views = props => ({
    all: draw(nav.AllRecentBrowser({ routes: [local], askedAgent, ...props })),
    projects: draw(nav.ProjectBrowser({ route: local, askedAgent, ...props })),
    timeline: draw(nav.SessionBrowser({ route: local, askedAgent, ...props }))
  })
  for (const [view, tree] of Object.entries(views({ liveActivity: activity }))) {
    const [sprite] = tree.filter(n => n.type === nav.StateSprite)
    assert.deepEqual([sprite?.props.state, sprite?.props.count], ['crew', 2], view)
    if (view === 'projects') assert.ok(tree.some(n => n.props?.title === '1 active session'))
  }
  for (const [view, tree] of Object.entries(views({ askedSessions: { [c.ids[1]]: 1, [c.tip]: 1 } }))) {
    assert.equal(tree.find(n => n.type === nav.StateSprite)?.props.count, 2, `${view}: questions`)
  }
  assert.equal(draw(nav.AllRecentBrowser({ routes: [local], askedAgent, askedSessions: { [c.ids[1]]: 1 }, askedOnly: true })).filter(n => n.type === nav.SessionRow).length, 1)
  host.state.busyBySession.set({ [c.first]: true })
  assert.equal(show(c.row, local).find(n => n.type === nav.StateSprite)?.props.state, 'working', "Desktop's busy map")
  assert.ok(views({}).projects.some(n => n.props?.title === '1 active session'), "Desktop's busy map on the project card")
})

test('R2 a Timeline row learns the other ids of its chat from the read of the saved chats', async () => {
  const c = chat()
  setRouteMockHandler(async (method, params) => (params.scope === 'live' ? { scope: 'live', sessions: [{ id: c.first, message_count: 4 }] } : { scope: 'stored', sessions: [] }))
  host.listPersistedSessions = async () => ({ sessions: [c.row] })
  nav.resetSessionListWire()
  try {
    const { sessions } = await nav.sessionListQuery(legacy).queryFn()
    assert.deepEqual(sessions.map(row => row.id), [c.first])
    const activity = nav.summarizeLiveActivity([], [{ session_id: c.tip, subagents: 1 }], Date.now(), legacy)
    assert.equal(nav.liveStatusForRow(activity, legacy, sessions[0])?.subagents, 1)
  } finally {
    delete host.listPersistedSessions
    nav.resetSessionListWire()
  }
})

test('O1 Rename of a compacted chat that is open goes to the id that Hermes gives, and closes nothing', async () => {
  const c = chat()
  let state = sharedGateway([c], { status: { [c.first]: 'idle' } })
  show(c.row)
  await nav.renameSession(c.row, legacy, 'New name')
  assert.deepEqual(state.sent('session.title'), [{ session_id: c.first, title: 'New name' }])
  assert.deepEqual(state.sent('session.close'), [])
  try {
    for (const [focused, closes] of [[c.first, 0], ['another', 1]]) {
      host.state.focusedStoredSessionId.set(focused)
      state = sharedGateway([c], { during: { 'session.title': now => { now.status[c.first] = 'idle' } } })
      await nav.renameSession(c.row, legacy, 'New name')
      assert.equal(state.sent('session.close').length, closes, focused)
    }
  } finally {
    host.state.focusedStoredSessionId.set('')
  }
})

test('R4 one chat that is ticked under two ids is deleted once, and both ticks go', async () => {
  const c = chat()
  const state = sharedGateway([c])
  show({ ...c.row, id: c.first })
  show(c.row)
  nav.selectSessions(legacy, [c.first, c.tip])
  const outcome = await nav.bulkMutate('delete', [c.first, c.tip], legacy)
  assert.deepEqual([outcome.done.length, outcome.failed.length, state.deleted], [1, 0, [c.first]])
  assert.deepEqual(nav.selectionFor(nav.selectionAtom.get(), legacy), [])
})

test('R5 the ids of a chat count for its own agent and machine only', async () => {
  const c = chat()
  sharedGateway([c], { status: { [c.first]: 'working' } })
  show(c.row, machineB)
  const ids = [c.tip]
  assert.deepEqual(nav.partitionBusy(ids, machineB, new Set([c.first])).skipped, ids)
  assert.deepEqual(nav.partitionBusy(ids, local, new Set([c.first])).runnable, ids)
})

test('E1 E2 a refusal of Hermes is told in plain words; an unknown error keeps its text', async () => {
  const c = chat(1)
  const rename = async () => {
    const slots = []
    const tree = () => draw(renderWith(slots, () => nav.SessionRow({ session: c.row, route: legacy })))
    tree().find(n => n.type === 'ContextMenuItem' && words(n) === 'Rename…').props.onSelect()
    tree().find(n => n.type === 'Input').props.onChange({ target: { value: 'New name' } })
    await tree().find(n => n.type === 'Button' && words(n) === 'Save').props.onClick()
    await settle()
  }
  const cases = [
    [refusal('session_read_only'), READ_ONLY],
    [new Error('session_read_only'), READ_ONLY],
    [refusal('runtime_coordination_required'), /another place, for example a messaging app/],
    [refusal('unknown_execution'), /does not know how the last turn/],
    [refusal('some_new_code'), /^some_new_code$/],
    [new Error('disk is full'), /^disk is full$/]
  ]
  for (const [error, said] of cases) {
    const refuse = { 'session.title': error, 'session.branch_stored': error, 'session.workspace.move': error, 'session.archive': error, 'session.delete': error }
    for (const act of [rename, () => click('Branch', c.row), () => click('Dummy', c.row), () => click('Archive', c.row), () => click('Delete', c.row)]) {
      delete host.lastNotificationError
      sharedGateway([c], { refuse })
      await act()
      const { message } = host.lastNotificationError.err
      if (typeof said === 'string') assert.equal(message, said)
      else assert.match(message, said)
    }
    const outcome = await nav.bulkMutate('move', [c.tip], legacy, { cwd: '/dummy/b' })
    assert.equal(outcome.failed.length, 1)
    assert.match(host.lastNotification.message, typeof said === 'string' ? /^1 failed \(Hermes keeps this chat .* scheduled chats\.\)$/ : /^1 failed \(/)
  }
})

// ── Review: the ids of a chat may only make Navigator refuse. They never choose the chat that it changes. ──

/** A chat drawn as one, which Hermes then lists as two (`/reset`, then a hand-off). `other` is open. */
function splitChat() {
  const c = chat()
  show(c.row)
  const part = { ...chat(1), ids: [c.first], first: c.first, tip: c.first, row: { ...c.row, id: c.first, title: 'Old part', _lineage_ids: undefined } }
  const head = { ids: [c.tip], first: c.tip, tip: c.tip, row: { ...c.row, _lineage_ids: undefined } }
  const state = sharedGateway([part, head], { status: { [head.first]: 'idle' }, notAttached: [part.first] })
  show(part.row)
  show(head.row)
  return { part, head, state }
}

test('S1 after a split, row Archive of one part archives that part, not the other that is open', async () => {
  const { part, state } = splitChat()
  await click('Archive', part.row)
  assert.deepEqual(state.archived, [part.first])
})

test('S2 after a split, bulk Archive of both parts archives both', async () => {
  const { part, head, state } = splitChat()
  const outcome = await nav.bulkMutate('archive', [part.first, head.first], legacy)
  assert.deepEqual([outcome.done, state.archived], [[part.first, head.first], [part.first, head.first]])
})

test('S3 after a split, Delete of one part keeps the marks of the other part', async () => {
  const { part, head, state } = splitChat()
  for (const id of [part.first, head.first]) nav.setSessionTags(id, [`tag-${id}`], legacy)
  await click('Delete', part.row)
  assert.deepEqual(state.deleted, [part.first])
  assert.deepEqual([nav.getSessionTags(part.first, legacy), nav.getSessionTags(head.first, legacy)], [[], [`tag-${head.first}`]])
})

test('S4 a chat that was already open under its first id is not closed by Navigator', async () => {
  const c = chat()
  const state = sharedGateway([c], { status: { [c.first]: 'idle' } })
  await click('Branch', c.row)
  assert.deepEqual([state.branched, state.sent('session.close')], [[c.first], []])
})

test('S5 a standalone gateway: Delete closes no runtime under another id of the chat, which can be another profile', async () => {
  const c = chat()
  const calls = []
  setRouteMockHandler(async (method, params) => {
    calls.push([method, params])
    if (method === 'session.active_list') return { sessions: [{ id: 'run-of-work', session_key: c.first, status: 'idle', started_at: 1, last_active: 1 }] }
    return {}
  })
  show(c.row)
  await click('Delete', c.row)
  assert.deepEqual(calls.filter(([m]) => m === 'session.close'), [])
  assert.deepEqual(calls.filter(([m]) => m === 'session.delete').map(([, p]) => p.session_id), [c.tip])
})

