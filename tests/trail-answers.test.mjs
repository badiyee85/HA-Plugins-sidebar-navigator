// The trail shows what the user wrote after a question, and an open question that got a reply has a Done button.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, setQueryMock } from '@hermes/plugin-sdk'
import { renderWith } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const buttons = node => walk(node).filter(n => n.type === 'button')
const labels = node => buttons(node).map(b => textOf(b).trim())
const tick = () => new Promise(resolve => setTimeout(resolve, 10))

const entry = { id: 'ee01', kind: 'question', text: '❓ Which sheet?', session: 'chat-1', closed: 5, outcome: 'settled', answered: false, clicks: [], reply: null }
const reply = { text: 'the A4 one', t: 3 }
const row = extra => nav.TrailRow({ entry: { ...entry, ...extra } })
const card = (extra, props = {}) => nav.DecisionCard({ item: { ...entry, outcome: undefined, choices: [], pick: null, created: 1, ...extra }, source: 'engine', ...props })

test('a marked reply shows as the answer, any other one as the next message', () => {
  assert.match(textOf(row({ outcome: 'answered', answered: true, reply })), /You answered: the A4 one/)
  for (const outcome of ['settled', 'replied', 'dismissed', 'timed_out', 'pushed_out', 'replaced']) {
    const shown = textOf(row({ outcome, reply }))
    assert.match(shown, /Your next message: the A4 one/, outcome)
    assert.doesNotMatch(shown, /answered/i, outcome)
  }
  assert.match(textOf(row({ reply })), /Closed by the agent/, 'how it closed still shows')
  assert.doesNotMatch(textOf(row({})), /next message/)
})

test('a click keeps its own words; a mark wins over an earlier click', () => {
  const clicks = [{ kind: 'Answer', choice: 'Go', t: 2 }]
  const clicked = textOf(row({ outcome: 'answered', clicks, reply }))
  assert.match(clicked, /You answered: Go/)
  assert.doesNotMatch(clicked, /the A4 one/)
  assert.match(textOf(row({ outcome: 'answered', answered: true, clicks, reply })), /You answered: the A4 one/)
})

test('words that are not kept are said to be missing', () => {
  assert.match(textOf(row({ reply: { text: null, t: 3 } })), /Your next message: \(the words are not kept\)/)
  assert.match(textOf(row({ outcome: 'answered', answered: true, reply: { text: null, t: 3 } })), /You answered: \(the words are not kept\)/)
})

test('a long message is short on the screen, and the whole text is one click away', () => {
  const long = `${'word '.repeat(300)}THE END`
  const slots = []
  const render = () => renderWith(slots, () => row({ reply: { text: long, t: 3 } }))
  assert.doesNotMatch(textOf(render()), /THE END/)
  assert.match(textOf(render()), /…/)
  buttons(render()).find(b => textOf(b).trim() === 'Show all').props.onClick()
  assert.ok(textOf(render()).includes(long))
  assert.ok(labels(render()).includes('Show less'))
  assert.ok(!labels(row({ reply })).includes('Show all'), 'a short one has no button')
})

test('no button is inside another button', () => {
  for (const button of buttons(row({ reply: { text: 'w'.repeat(900), t: 3 } }))) {
    assert.equal(walk(button.props.children).filter(n => n.type === 'button').length, 0)
  }
})

test('an open question with a later reply says so and has Done; without one it has neither', () => {
  // The time is the start of the turn. A message that waited can be older than the question, so it is no reply to it.
  assert.match(textOf(card({ replied_at: 3 })), /Your next message came after this/)
  assert.doesNotMatch(textOf(card({ replied_at: 3 })), /replied/i)
  assert.ok(labels(card({ replied_at: 3 })).includes('Done'))
  assert.ok(labels(card({ replied_at: 3, kind: 'approval' })).includes('Done'))
  assert.doesNotMatch(textOf(card({ replied_at: null })), /next message/)
  assert.ok(!labels(card({ replied_at: null })).includes('Done'))
  assert.ok(!labels(card({ replied_at: 3 }, { source: 'pad' })).includes('Done'), 'the older plugin has no such route')
})

test('Done closes that one question on the agent of the screen, and a refusal shows', async () => {
  const calls = []
  let refuse = false
  plugin.register({
    os: {}, register() {}, onEvent() {},
    rest: async (path, opts) => { calls.push([path, opts?.method]); if (refuse) throw new Error('no item'); return {} }
  })
  const done = () => buttons(card({ replied_at: 3 })).find(b => textOf(b).trim() === 'Done').props.onClick()
  done()
  await tick()
  assert.deepEqual(calls, [['/engine/items/ee01', 'DELETE']])
  refuse = true
  delete host.lastNotificationError
  done()
  await tick()
  assert.equal(host.lastNotificationError?.title, 'Could not close the question')
})

test('the panel gives each card its agent, and the trail counts every answer', () => {
  plugin.register({ os: {}, register() {}, onEvent() {}, rest: async () => ({}) })
  const trail = [{ ...entry, outcome: 'answered', answered: true, reply }, { ...entry, id: 'ee02', reply }]
  setQueryMock(o => (o.queryKey.join('/').includes('engine-settings')
    ? { status: 'success', data: { catch_questions: true } }
    : { status: 'success', data: { api_version: 1, source: 'engine', open: [{ ...entry, replied_at: 3 }], trail } }))
  try {
    const nodes = walk(nav.DecisionsPanel())
    assert.equal(nodes.find(n => n.type === nav.DecisionCard).props.agent.profile, 'default')
    assert.match(textOf({ props: { children: nodes } }), /Trail: 2 closed · 1 answered(?! by)/)
  } finally {
    setQueryMock(null)
  }
})

test('the switch and Clear trail say what is kept', () => {
  assert.match(nav.CATCH_ON_TEXT, /your later messages in that chat/)
  assert.match(nav.CATCH_ON_TEXT, /keeps the words only of a message that this desktop app sent/)
  assert.match(nav.CATCH_ON_TEXT, /from a terminal it notes only that it came/)
  assert.match(nav.CATCH_ON_TEXT, /Messages of messaging apps are not stored/)
  assert.match(nav.CATCH_ON_TEXT, /names a password, PIN, one-time code, token or key, is not kept/)
  assert.match(nav.CATCH_ON_TEXT, /This check is not complete/)
  assert.match(nav.CATCH_ON_TEXT, /told which of its questions are still open/)
  nav.navDialogAtom.set('clear-trail')
  try {
    assert.match(nav.NavDialogs().props.description, /messages/)
  } finally {
    nav.navDialogAtom.set(null)
  }
})
