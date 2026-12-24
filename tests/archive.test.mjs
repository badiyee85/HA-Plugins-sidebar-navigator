// Archive means Hermes' own archive flag: the chat moves to Archived chats and is never hidden.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addToSelection,
  bulkMutate,
  selectionAtom,
  selectionFor
} from '../desktop-plugin/desktop/plugin.js'
import { legacy, EMPTY, settle, menuItem, fakeGateway, reset } from './action-fixtures.mjs'
import { host } from './sdk-stub.mjs'

test('A1 row Archive archives the chat and does not hide it', async () => {
  reset()
  const gw = fakeGateway()
  menuItem({ id: 's1', title: 'One' }, legacy, 'Archive').props.onSelect()
  await settle()
  assert.deepEqual(gw.hidden, [], 'session.set_hidden removes the chat from both lists')
  assert.deepEqual(gw.archived, ['s1'])
  assert.deepEqual(gw.calls, [['session.active_list', {}], ['session.archive', { session_id: 's1', archived: true }]],
    'the running check, then the archive; no resume and no close: a close marks the chat ended')
  assert.equal(host.lastNotification?.message, 'Session archived')
})

test('A2 bulk Archive archives every chat and hides none', async () => {
  reset()
  const gw = fakeGateway()
  selectionAtom.set(addToSelection(EMPTY, legacy, ['s1', 's2']))
  const outcome = await bulkMutate('archive', ['s1', 's2'], legacy)
  assert.deepEqual(gw.hidden, [])
  assert.deepEqual(gw.archived, ['s1', 's2'])
  assert.deepEqual(outcome.done, ['s1', 's2'])
  assert.deepEqual(selectionFor(selectionAtom.get(), legacy), [])
})

test('A3 Archive of a chat that is open leaves it open', async () => {
  reset()
  const gw = fakeGateway({ live: { s1: 'idle' } })
  await bulkMutate('archive', ['s1'], legacy)
  assert.deepEqual(gw.archived, ['s1'])
  assert.deepEqual([gw.sent('session.resume'), gw.sent('session.close')], [[], []])
  assert.ok(gw.runtimes.has('rt-s1'))
})

test('A4 a Hermes without session.archive: an error shows and the chat is not hidden instead', async () => {
  reset()
  const gw = fakeGateway({ refuse: { 'session.archive': 'unknown method: session.archive' } })
  menuItem({ id: 's1', title: 'One' }, legacy, 'Archive').props.onSelect()
  await settle()
  assert.match(String(host.lastNotificationError?.err?.message), /unknown method: session\.archive/)
  assert.equal(host.lastNotification, undefined, 'no success message')

  selectionAtom.set(addToSelection(EMPTY, legacy, ['s1']))
  const outcome = await bulkMutate('archive', ['s1'], legacy)
  assert.deepEqual(outcome.failed.map(f => f.id), ['s1'])
  assert.deepEqual(selectionFor(selectionAtom.get(), legacy), ['s1'], 'it stays selected')
  assert.deepEqual(gw.hidden, [])
  assert.deepEqual(gw.sent('session.resume'), [], 'and no chat is opened for a call that cannot work')
})

test('A5 a refusal that asks for a new revision: the chat is resumed once, then archived', async () => {
  // Desktop refuses before it sends (never resumed here); the backend refuses an old revision.
  for (const refusal of ['Session revision unavailable; reopen the session before editing metadata', 'revision_conflict']) {
    reset()
    const refuse = { 'session.archive': refusal }
    const gw = fakeGateway({ refuse, during: { 'session.resume': () => { delete refuse['session.archive'] } } })
    const outcome = await bulkMutate('archive', ['s1'], legacy)
    assert.deepEqual([outcome.done, outcome.failed], [['s1'], []], refusal)
    assert.deepEqual(gw.sent('session.archive').map(params => params.session_id), ['s1', 'rt-s1'])
    assert.equal(gw.sent('session.resume').length, 1)
    assert.deepEqual([gw.archived, gw.hidden], [['s1'], []])
  }
})

test('A6 every other refusal is shown, and the chat is not resumed for it', async () => {
  for (const refusal of ['session not found', 'session_busy', 'timed out']) {
    reset()
    const gw = fakeGateway({ refuse: { 'session.archive': refusal } })
    const outcome = await bulkMutate('archive', ['s1'], legacy)
    assert.equal(outcome.failed[0].error.message, refusal)
    assert.deepEqual(gw.calls.map(([method]) => method), ['session.active_list', 'session.archive'])
  }
})
