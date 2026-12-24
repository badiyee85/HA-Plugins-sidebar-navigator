// A deleted chat leaves All agents on every
// delete path.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, queryClient, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { renderWith } from './react-stub.mjs'

const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const other = { connectionId: 'machine-b', mode: 'remote', profile: 'default', targetProfile: 'default' }

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}

// Row menu, Delete, then the confirmation: the user's path.
async function deleteFromRow(id, route = local) {
  const slots = []
  const render = () => walk(renderWith(slots, () => nav.SessionRow({ session: { id, title: id, message_count: 2 }, route })))
  render().find(n => n.type === 'ContextMenuItem' && n.props.variant === 'destructive').props.onSelect()
  await render().find(n => n.type === 'ConfirmDialog').props.onConfirm()
}

async function listsReadAgain(run) {
  const prior = queryClient.invalidateQueries
  const keys = []
  queryClient.invalidateQueries = async ({ queryKey }) => { keys.push(queryKey[1]) }
  try {
    await run()
  } finally {
    queryClient.invalidateQueries = prior
    resetRouteMocks()
  }
  return keys
}

const backend = deleteAnswer => setRouteMockHandler(method => {
  if (method === 'session.active_list') return { sessions: [] }
  if (method === 'session.delete') return deleteAnswer()
  return {}
})

test('row Delete and bulk Delete read All agents again', async () => {
  backend(() => ({}))
  assert.ok((await listsReadAgain(() => deleteFromRow('gone-1'))).includes('all-recent'))
  backend(() => ({}))
  assert.ok((await listsReadAgain(() => nav.bulkMutate('delete', ['gone-2'], local))).includes('all-recent'))
})

test('Delete of a chat that is already gone shows the error and reads the lists again', async () => {
  backend(() => { throw new Error('session not found') })
  const keys = await listsReadAgain(async () => {
    await deleteFromRow('gone-3')
    assert.match(host.lastNotificationError.err.message, /session not found/)
  })
  assert.ok(keys.includes('all-recent'), 'the stale row goes with the next read')
  assert.ok(keys.includes('sessions'))
})

test('a list read that was in flight during a Delete does not bring the chat back', async () => {
  const row = id => ({ id, profile: 'default', message_count: 2, last_active: 10 })
  for (const [id, remove] of [
    ['race-row', () => deleteFromRow('race-row')],
    ['race-bulk', () => nav.bulkMutate('delete', ['race-bulk'], local)]
  ]) {
    // Desktop shares equal reads in flight (apps/desktop/src/api/client.ts, callApiCoalesced), so the
    // read after the Delete gets the answer that the database gave before it.
    const answer = { sessions: [row(id), row('stays')] }
    const transport = { listPersistedSessions: async route => (route.connectionId === 'local' ? answer : { sessions: [{ ...row(id), connection_id: 'machine-b' }] }) }
    const read = async () => (await nav.fetchAllRecent([local, other], transport, {})).rows.map(r => `${r.route.connectionId}/${r.session.id}`).sort()
    assert.deepEqual(await read(), [`local/${id}`, 'local/stays', `machine-b/${id}`], 'control: before the Delete')
    backend(() => ({}))
    await remove()
    assert.deepEqual(await read(), ['local/stays', `machine-b/${id}`], 'only the deleted chat of that machine is out')
  }
  resetRouteMocks()
})

test('a chat that comes back in the database shows again after the longest possible read', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  backend(() => ({}))
  await nav.bulkMutate('delete', ['revived'], local)
  resetRouteMocks()
  const transport = { listPersistedSessions: async () => ({ sessions: [{ id: 'revived', profile: 'default', message_count: 2 }] }) }
  t.mock.timers.tick(61 * 1000)
  assert.equal((await nav.fetchAllRecent([local], transport, {})).rows.length, 1)
})

test('a refused Delete keeps the chat in the list', async () => {
  backend(() => { throw new Error('cannot delete an active session') })
  await deleteFromRow('held')
  const transport = { listPersistedSessions: async () => ({ sessions: [{ id: 'held', profile: 'default', message_count: 2 }] }) }
  const { rows } = await nav.fetchAllRecent([local], transport, {})
  assert.deepEqual(rows.map(r => r.session.id), ['held'])
  resetRouteMocks()
})
