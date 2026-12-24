// Export, Rename and Archive borrow a chat
// that is not open. If a person opens that chat in the meantime, Navigator must not close it.
// The first part runs against the REAL gateway handlers.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { SessionRow, archiveSession, bulkMutate, fetchSessionMessages, renameSession } from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { liveBackendAvailable, startGateway } from './live/gateway.mjs'

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const remote = { connectionId: 'machine-b', mode: 'remote', profile: 'work', targetProfile: 'work' }
const skip = liveBackendAvailable() ? false : 'no Hermes checkout with a working Python found'

let gw
before(async () => { if (!skip) gw = await startGateway() })
after(async () => { await gw?.stop() })

let counter = 0
async function seed() {
  const id = `borrow-${++counter}`
  await gw.seed({ sessions: [{ id, title: `Title ${id}`, cwd: '/tmp', messages: 4 }] })
  return id
}
const liveRow = async id => (await gw.call('session.active_list', {})).sessions.find(row => row.session_key === id)

// The person opens the chat (Desktop's own call) just before or just after Navigator's `method`.
function personOpens(id, when, method) {
  const person = {}
  const sent = []
  const open = async () => { person.runtime ??= (await gw.call('session.resume', { session_id: id })).session_id }
  resetRouteMocks()
  setRouteMockHandler(async (name, params) => {
    sent.push(name)
    if (name === method && when === 'before') await open()
    const answer = await gw.call(name, params)
    if (name === method && when === 'after') await open()
    return answer
  })
  return { person, sent }
}
async function personStillWorks(person) {
  assert.ok(person.runtime, 'control: the person did open the chat')
  const history = await gw.call('session.history', { session_id: person.runtime })
  assert.equal(history.messages.length, 4)
  await gw.call('session.close', { session_id: person.runtime })
}

test('Export: a chat that a person opens during the export stays open (real gateway)', { skip }, async () => {
  const id = await seed()
  const { person } = personOpens(id, 'before', 'session.history')
  assert.equal((await fetchSessionMessages({ id }, route)).length, 4)
  await personStillWorks(person)
})

test('Rename: a chat that a person opens during the rename stays open (real gateway)', { skip }, async () => {
  const id = await seed()
  const { person } = personOpens(id, 'after', 'session.title')
  await renameSession({ id }, route, 'New name')
  assert.equal((await liveRow(id))?.title, 'New name')
  await personStillWorks(person)
})

test('Archive: a chat that a person opens during the archive stays open (real gateway)', { skip }, async () => {
  const id = await seed()
  const { person } = personOpens(id, 'after', 'session.archive')
  await archiveSession(id, route)
  await personStillWorks(person)
})

test('a chat that a person opens between the roster read and the resume stays open (real gateway)', { skip }, async () => {
  const id = await seed()
  const { person } = personOpens(id, 'before', 'session.resume')
  await fetchSessionMessages({ id }, route)
  await personStillWorks(person)
})

test('control: nobody opens the chat, so it is closed and a Delete works after the export (real gateway)', { skip }, async () => {
  const id = await seed()
  resetRouteMocks()
  setRouteMockHandler((method, params) => gw.call(method, params))
  await fetchSessionMessages({ id }, route)
  assert.equal(await liveRow(id), undefined)
  const outcome = await bulkMutate('delete', [id], route)
  assert.deepEqual(outcome.done, [id], 'the gateway refuses to delete a chat that is still live')
})

// A small roster model for the states that the real gateway cannot be put in.
function rosterBackend(change = {}) {
  const sent = []
  let row = null
  let reads = 0
  resetRouteMocks()
  setRouteMockHandler(async (method, params, extra) => {
    sent.push([method, extra?.route?.connectionId])
    if (method === 'session.active_list') {
      reads += 1
      if (reads > 1 && change.rosterFails) throw new Error('timed out')
      return { sessions: row ? [{ ...row, ...change.row }] : [] }
    }
    if (method === 'session.resume') {
      row = { id: 'rt-1', session_key: params.session_id, status: 'idle', started_at: 100.5, last_active: 100.5 }
      return { session_id: 'rt-1' }
    }
    if (method === 'session.close') row = null
    if (method === 'session.history') { change.during?.(); return { messages: [] } }
    return {}
  })
  return sent
}
const closed = sent => sent.some(([method]) => method === 'session.close')

test('the last roster read decides: free, used, at work, unknown', async () => {
  const cases = [
    ['nobody touched it', {}, true],
    ['another client attached', { row: { last_active: 101 } }, false],
    ['the clock went back during the attach', { row: { last_active: 99 } }, false],
    ['a turn starts', { row: { status: 'working' } }, false],
    ['a backend without times', { row: { last_active: undefined, started_at: undefined } }, false],
    ['the read fails', { rosterFails: true }, false]
  ]
  for (const [label, change, expected] of cases) {
    const sent = rosterBackend(change)
    await fetchSessionMessages({ id: 'c1' }, route)
    assert.equal(closed(sent), expected, label)
  }
})

test('a chat that the user selects in this window stays open, also before its own resume arrives', async () => {
  const prior = host.state.focusedStoredSessionId.get()
  const sent = rosterBackend({ during: () => host.state.focusedStoredSessionId.set('c1') })
  try {
    await fetchSessionMessages({ id: 'c1' }, route)
    assert.equal(closed(sent), false)
  } finally {
    host.state.focusedStoredSessionId.set(prior)
  }
})

test('on another machine each call, also the last roster read and the close, goes to that machine', async () => {
  const sent = rosterBackend()
  await fetchSessionMessages({ id: 'c1' }, remote)
  assert.deepEqual(sent.map(([method]) => method), ['session.active_list', 'session.resume', 'session.history', 'session.active_list', 'session.close'])
  assert.deepEqual([...new Set(sent.map(([, machine]) => machine))], ['machine-b'])
})

test('Export from the row menu gives the file when the chat stays open', async () => {
  rosterBackend({ row: { last_active: 101 } })
  const files = []
  const prior = globalThis.document
  globalThis.document = { createElement: () => ({ click() { files.push(this.download) } }) }
  const nodes = []
  const walk = node => {
    if (Array.isArray(node)) node.forEach(walk)
    else if (node && typeof node === 'object') { nodes.push(node); walk(node.props?.children) }
  }
  try {
    walk(SessionRow({ session: { id: 'c1', title: 'One' }, route }))
    const item = nodes.find(n => n.type === 'ContextMenuItem' && n.props.children?.[1]?.props?.children === 'Export')
    item.props.onSelect()
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.deepEqual(files, ['one-c1.json'])
    assert.equal(host.lastNotificationError, undefined)
  } finally {
    globalThis.document = prior
    resetRouteMocks()
  }
})
