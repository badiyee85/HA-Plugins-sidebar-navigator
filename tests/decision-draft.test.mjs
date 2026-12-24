// What a button of the Decisions tab does to a chat: the message box, long texts, and a chat that is gone.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks } from '@hermes/plugin-sdk'
import { renderWith } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const buttons = card => walk(card).filter(n => n.type === 'button')
const press = (card, label) => buttons(card).find(b => textOf(b).trim() === label).props.onClick()
const settle = () => new Promise(resolve => setTimeout(resolve, 10))

const q = { id: 'ab12', kind: 'question', text: '❓ Ship it?', choices: ['No', 'Yes'], pick: 'Yes', session: 'chat-1', created: 1, clicks: [] }

/** A Desktop with one message box per chat. */
function desktop({ drafts = {}, clipboard = true, readFails = false, gone = [] } = {}) {
  resetRouteMocks()
  const copied = []
  plugin.register({ os: { writeClipboard: async t => { copied.push(t); return clipboard } }, register() {}, onEvent() {} })
  const prior = { composer: host.composer, openSession: host.openSession }
  host.openSession = async id => { if (gone.includes(id)) throw new Error('session not found') }
  host.composer = {
    getDraft: async id => { if (readFails) throw new Error('no answer'); return drafts[id] ?? null },
    setDraft: async (id, t) => { drafts[id] = t; return true }
  }
  return { drafts, copied, restore: () => Object.assign(host, prior) }
}

test('H3 an unsent message in the chat stays; the answer is copied and the user is told', async () => {
  const d = desktop({ drafts: { 'chat-1': 'my half-written message' } })
  try {
    press(nav.DecisionCard({ item: q, source: 'engine' }), '★ Yes')
    await settle()
    assert.equal(d.drafts['chat-1'], 'my half-written message')
    assert.deepEqual(d.copied, ['Answer from Navigator [ab12]: Yes (re: Ship it?)'])
    assert.match(host.lastNotification.message, /not sent.*stays as it is.*copied/)
  } finally {
    d.restore()
  }
})

test('H3 without a clipboard the unsent message stays too, and the user is told', async () => {
  const d = desktop({ drafts: { 'chat-1': 'mine' }, clipboard: false })
  try {
    press(nav.DecisionCard({ item: q, source: 'engine' }), 'No')
    await settle()
    assert.equal(d.drafts['chat-1'], 'mine')
    assert.equal(host.lastNotification.kind, 'error')
    assert.match(host.lastNotification.message, /not sent/)
  } finally {
    d.restore()
  }
})

test('H3 a message box that cannot be read is not overwritten', async () => {
  const d = desktop({ drafts: { 'chat-1': 'mine' }, readFails: true })
  try {
    assert.equal(await nav.draftDecision(q, 'answer'), 'kept')
    assert.equal(d.drafts['chat-1'], 'mine')
  } finally {
    d.restore()
  }
})

test('H3 an empty box is filled; another answer to the same question replaces the first', async () => {
  const d = desktop({ drafts: { 'chat-1': '  ' } })
  try {
    const card = nav.DecisionCard({ item: q, source: 'engine' })
    press(card, '★ Yes')
    await settle()
    assert.match(d.drafts['chat-1'], /: Yes/)
    press(card, 'No')
    await settle()
    assert.match(d.drafts['chat-1'], /: No/, 'the user changed the answer')

    // The answer to another question of that chat, or an answer that the user edited, is a draft to keep.
    assert.equal(await nav.draftDecision({ ...q, id: 'cd34' }, 'other answer'), 'kept')
    d.drafts['chat-1'] += ' but wait until Monday'
    assert.equal(await nav.draftDecision(q, 'Answer: Yes'), 'kept')
    assert.match(d.drafts['chat-1'], /until Monday/)
  } finally {
    d.restore()
  }
})

test('L9 Recap, Open chat and a trail line of a deleted chat show an error', async () => {
  for (const clipboard of [true, false]) {
    const card = nav.DecisionCard({ item: { ...q, session: 'gone' }, source: 'engine' })
    const row = nav.TrailRow({ entry: { ...q, session: 'gone', outcome: 'replied' } })
    for (const [name, run] of [['Recap', () => press(card, 'Recap')], ['Open chat', () => press(card, 'Open chat')], ['trail', () => buttons(row)[0].props.onClick()]]) {
      const d = desktop({ gone: ['gone'], clipboard })
      try {
        run()
        await settle()
        const said = `${host.lastNotification?.message ?? ''} ${host.lastNotificationError?.title ?? ''} ${host.lastNotificationError?.err.message ?? ''}`
        assert.match(said, /Could not open that chat.*session not found/, `${name}, clipboard ${clipboard}`)
      } finally {
        d.restore()
      }
    }
  }
})

test('L9 Recap in a chat that opens says where its text is', async () => {
  const d = desktop()
  try {
    press(nav.DecisionCard({ item: q, source: 'engine' }), 'Recap')
    await settle()
    assert.match(d.drafts['chat-1'], /^Continue from Navigator \[ab12\]/)
    assert.match(host.lastNotification.message, /message box/)
  } finally {
    d.restore()
  }
})

test('H4 a long question is shortened on the screen only; every message holds the full texts', async () => {
  // The limits of the store: 2,000 characters for a question, 200 for a choice.
  const question = 'Which booking? '.padEnd(1990, 'x') + ' THE END.'
  const start = 'Move the family booking to the later date and tell the hotel about it '.padEnd(150, '.')
  const choices = [`${start} but do NOT delete the old booking`, `${start} and delete the old booking`]
  const item = { ...q, text: `❓ ${question}`, choices, pick: choices[0] }
  const slots = []
  const render = () => renderWith(slots, () => nav.DecisionCard({ item, source: 'engine' }))
  const shown = () => walk(render()).find(n => n.props?.['data-question']).props.children

  assert.ok(shown().length <= 401, `the card shows ${shown().length} characters`)
  press(render(), 'Show all')
  assert.equal(shown(), question)
  press(render(), 'Show less')
  assert.ok(shown().endsWith('…'))

  for (const [label, choice] of [[`★ ${choices[0]}`, choices[0]], [choices[1], choices[1]]]) {
    const d = desktop()
    try {
      press(render(), label) // the label is the full choice
      await settle()
      assert.equal(d.drafts['chat-1'], `Answer from Navigator [ab12]: ${choice} (re: ${question})`)
      press(render(), 'Recap')
      await settle()
      assert.ok(d.copied[0] === undefined && d.drafts['chat-1'].includes(question), 'Recap too')
    } finally {
      d.restore()
    }
  }
  const approval = nav.DecisionCard({ item: { ...item, kind: 'approval', text: `⏳ ${question}`, choices: [], pick: null, session: 'chat-2' }, source: 'engine' })
  const d = desktop()
  try {
    press(approval, 'Approve')
    await settle()
    assert.ok(d.drafts['chat-2'].endsWith(question))
  } finally {
    d.restore()
  }
})

test('H4 a short question has no Show all, and an emoji is not cut in half', () => {
  assert.equal(buttons(nav.DecisionCard({ item: q })).some(b => /Show/.test(textOf(b))), false)
  const card = nav.DecisionCard({ item: { ...q, text: `❓ ${'🧭'.repeat(500)}` } })
  assert.equal(walk(card).find(n => n.props?.['data-question']).props.children, `${'🧭'.repeat(400)}…`)
})
