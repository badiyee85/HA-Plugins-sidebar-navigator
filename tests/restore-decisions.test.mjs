// preview.9: three choices about ticked, unread and running chats. Each test acts at the
// user boundary and fails on the commit before.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { setEffectRunner } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const texts = tree => walk(tree).map(n => n.props?.children).filter(c => typeof c === 'string')
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

const route = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const EMPTY = { active: false, routeKey: '', ids: [] }

function memoryStorage() {
  const backing = new Map()
  return { get: (k, d) => (backing.has(k) ? backing.get(k) : d), set: (k, v) => backing.set(k, v), remove: k => backing.delete(k) }
}
nav.setPluginStorage(memoryStorage())

// Mounts one row as React would: runs its effects and returns the unmount.
function mountRow(id) {
  const cleanups = []
  setEffectRunner(effect => cleanups.push(effect()))
  try {
    const tree = nav.SessionRow({ session: { id, title: id }, route })
    return { tree, unmount: () => cleanups.forEach(c => typeof c === 'function' && c()) }
  } finally {
    setEffectRunner(null)
  }
}
const bar = () => nav.BulkBar({ route })
const barLabel = () => texts(bar()).find(t => /selected|Select sessions/.test(t))
const deleteText = () => walk(bar()).find(n => n.props?.destructive === true).props.description

test('ticked chats that are not in the list are counted in the bar and in the Delete question', () => {
  nav.selectionAtom.set({ active: true, routeKey: '', ids: [] })
  nav.selectSessions(route, ['a', 'b', 'c'])
  const a = mountRow('a')
  const b = mountRow('b')
  const c = mountRow('c')
  try {
    assert.equal(barLabel(), '3 selected', 'all three show: no note')
    assert.ok(!/not shown/.test(deleteText()))
    b.unmount()
    c.unmount()
    assert.equal(barLabel(), '3 selected · 2 not shown')
    assert.match(deleteText(), /2 of them are not shown in the list now\./)
  } finally {
    a.unmount()
    nav.selectionAtom.set(EMPTY)
  }
})

test('a chat that shows in two cards stays shown until both rows go', () => {
  nav.selectionAtom.set({ active: true, routeKey: '', ids: [] })
  nav.selectSessions(route, ['d'])
  const first = mountRow('d')
  const second = mountRow('d')
  try {
    first.unmount()
    assert.equal(barLabel(), '1 selected')
    second.unmount()
    assert.equal(barLabel(), '1 selected · 1 not shown')
  } finally {
    nav.selectionAtom.set(EMPTY)
  }
})

test('opening a chat from its row removes the unread mark', async () => {
  await nav.toggleSessionUnread('u1', false, route)
  const row = mountRow('u1')
  const button = walk(row.tree).find(n => n.type === 'button' && /^Unread/.test(n.props?.title || ''))
  assert.ok(button, 'control: the row shows as unread first')
  button.props.onClick()
  await tick()
  assert.equal(host.lastOpenedSession.sessionId, 'u1')
  assert.ok(!walk(mountRow('u1').tree).some(n => /^Unread/.test(n.props?.title || '')))
})

test('a chat that does not open keeps its unread mark', async () => {
  await nav.toggleSessionUnread('u2', false, route)
  const prior = host.openSession
  host.openSession = async () => { throw new Error('no') }
  try {
    walk(mountRow('u2').tree).find(n => n.type === 'button' && /^Unread/.test(n.props?.title || '')).props.onClick()
    await tick()
    assert.ok(walk(mountRow('u2').tree).some(n => /^Unread/.test(n.props?.title || '')))
  } finally {
    host.openSession = prior
  }
})

for (const status of ['working', 'waiting', 'starting']) {
  test(`row Archive refuses a chat that is ${status}, and says why`, async () => {
    resetRouteMocks()
    const sent = []
    const notes = []
    const prior = host.notify
    host.notify = note => notes.push(note)
    setRouteMockHandler(async method => {
      sent.push(method)
      return method === 'session.active_list' ? { sessions: [{ id: 'rt', session_key: 'w1', status }] } : {}
    })
    try {
      await nav.archiveSession('w1', route)
      assert.deepEqual(sent, ['session.active_list'], 'nothing else is sent')
      assert.deepEqual(notes, [{ kind: 'warning', message: 'This chat is still at work. Archive it when it finishes.' }])
    } finally {
      host.notify = prior
      resetRouteMocks()
    }
  })
}
