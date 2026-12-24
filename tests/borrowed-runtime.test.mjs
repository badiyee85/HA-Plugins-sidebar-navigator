// Export, rename and archive borrow a runtime, and never end one that somebody else opened.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  fetchSessionMessages,
  renameSession
} from '../desktop-plugin/desktop/plugin.js'
import { legacy, fakeGateway, reset } from './action-fixtures.mjs'
import { setRouteMockHandler } from './sdk-stub.mjs'

test('E1 a chat that a person opens during an export or a rename is not closed', async () => {
  const work = {
    'session.history': () => fetchSessionMessages({ id: 's1' }, legacy),
    'session.title': () => renameSession({ id: 's1' }, legacy, 'New name')
  }
  for (const [method, run] of Object.entries(work)) {
    reset()
    const gw = fakeGateway({ during: { [method]: state => state.resume('s1') } })
    await run()
    assert.ok(gw.runtimes.has('rt-s1'), `${method}: the person's chat is still live`)
    assert.deepEqual(gw.sent('session.close'), [])
  }
})

test('E2 a chat that nobody else opened is closed again, also after a failure', async () => {
  reset()
  let gw = fakeGateway()
  await fetchSessionMessages({ id: 's1' }, legacy)
  assert.deepEqual([...gw.runtimes.keys()], [])
  gw = fakeGateway({ refuse: { 'session.title': 'title refused' } })
  await assert.rejects(() => renameSession({ id: 's1' }, legacy, 'x'), /title refused/)
  assert.deepEqual([...gw.runtimes.keys()], [])
})

test('E4 a chat that is live elsewhere and needs a resume here is not closed', async () => {
  // A canonical backend: every live row has equal times, so only "it was already open" protects it.
  // Two refusals ask for a resume: this window never opened the chat, or another window changed it since.
  for (const refusal of ['Session revision unavailable; reopen the session before editing metadata', 'revision_conflict']) {
    reset()
    const calls = []
    setRouteMockHandler(async (method, params) => {
      calls.push(method)
      if (method === 'session.active_list') return { sessions: [{ id: 's1', session_key: 's1', status: 'idle', started_at: 1, last_active: 1 }] }
      if (method === 'session.resume') return { session_id: 's1' }
      if (method === 'session.title' && !calls.includes('session.resume')) {
        throw new Error(refusal)
      }
      return { title: params.title }
    })
    assert.deepEqual(await renameSession({ id: 's1' }, legacy, 'New name'), { title: 'New name' })
    assert.deepEqual(calls, ['session.active_list', 'session.title', 'session.resume', 'session.title'], 'no session.close')
  }
})

test('E1 an answer without times is not proof that nobody opened the chat', async () => {
  reset()
  const calls = []
  setRouteMockHandler(async method => {
    calls.push(method)
    if (method === 'session.resume') return { session_id: 'rt' }
    if (method === 'session.active_list') return { sessions: calls.includes('session.resume') ? [{ id: 'rt', session_key: 's1', started_at: null, last_active: null }] : [] }
    return { messages: [] }
  })
  await fetchSessionMessages({ id: 's1' }, legacy)
  assert.equal(calls.includes('session.close'), false)
})
