// Decisions (join preview): Pad's questions inside Navigator.
// The engine stays in Pad; Navigator reads its own read-only API and drafts Pad's markers.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, {
  NavigatorShell, AllRecentBrowser, SessionRow, DecisionsPanel, DecisionCard, TrailRow,
  decisionText, decisionAnswerMessage, decisionOtherDraft, decisionApprovalMessage, decisionContinueMessage,
  decisionChoices, decisionOutcomeLabel, draftDecision, fetchDecisions, navTabAtom, askedOnlyAtom, viewAtom
} from '../desktop-plugin/desktop/plugin.js'
import { host, setQueryMock } from '@hermes/plugin-sdk'

// preview.7: the Chats tab has v1's three views again; these tests read the All agents view.
viewAtom.set('all')

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ')
// Pad's hook (plugin/__init__.py) records a click only for this shape.
const PAD_MARKER = /^(Answer|Approved|Continue) from Scratchpad \[[0-9a-f]{4,12}\]: /

const S1 = 'local-' + 'a'.repeat(64)
const q = { id: 'ab12', kind: 'question', text: '❓ proj: Ship it?', choices: ['No', 'Yes'], pick: 'Yes', session: S1, created: 1, clicks: [] }
const appr = { id: 'cd34', kind: 'approval', text: '⏳ run the backup', choices: [], pick: null, session: S1, created: 2, clicks: [] }
const route = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }

test('the drafted messages carry Pad’s exact markers, so Pad records the click', () => {
  assert.equal(decisionText(q.text), 'proj: Ship it?')
  assert.equal(decisionAnswerMessage(q, 'Yes'), 'Answer from Scratchpad [ab12]: Yes (re: proj: Ship it?)')
  assert.equal(decisionOtherDraft(q), 'Answer from Scratchpad [ab12]: ')
  assert.equal(decisionApprovalMessage(appr), 'Approved from Scratchpad [cd34]: go ahead with the step that timed out: run the backup')
  for (const m of [decisionAnswerMessage(q, 'Yes'), decisionOtherDraft(q), decisionApprovalMessage(appr), decisionContinueMessage(q)]) {
    assert.match(m, PAD_MARKER)
  }
})

test('the agent’s pick comes first; an unknown pick changes nothing', () => {
  assert.deepEqual(decisionChoices(q), ['Yes', 'No'])
  assert.deepEqual(decisionChoices({ ...q, pick: 'Maybe' }), ['No', 'Yes'])
  assert.deepEqual(decisionChoices({ choices: null }), [])
})

test('without a mark of the agent, only a click is called an answer', () => {
  assert.equal(decisionOutcomeLabel({ outcome: 'answered', clicks: [{ kind: 'Answer', choice: 'Yes' }] }), 'You answered: Yes')
  assert.equal(decisionOutcomeLabel({ outcome: 'replied', clicks: [] }), 'You replied in the chat')
  assert.equal(decisionOutcomeLabel({ outcome: 'settled', clicks: [] }), 'Closed by the agent')
  assert.equal(decisionOutcomeLabel({ outcome: 'nonsense' }), 'Closed')
  assert.equal(decisionOutcomeLabel({ outcome: 'replied', clicks: [{ kind: 'Answer', choice: 'x' }] }), 'You replied in the chat',
    'the label follows the server’s outcome, never a click alone')
  for (const o of ['replied', 'settled', 'dismissed', 'timed_out', 'pushed_out', 'replaced']) {
    assert.doesNotMatch(decisionOutcomeLabel({ outcome: o, clicks: [] }), /answer/i, `${o} never reads as an answer`)
  }
})

test('a question card: ★ pick first, the other choices, then Something else…', () => {
  const buttons = walk(DecisionCard({ item: q, title: 'Hermes app' })).filter(n => n.type === 'button').map(textOf).map(s => s.trim())
  assert.deepEqual(buttons.slice(0, 3), ['★ Yes', 'No', 'Something else…'])
  assert.ok(buttons.includes('Open chat') && buttons.includes('Recap'))
  const approval = walk(DecisionCard({ item: appr })).filter(n => n.type === 'button').map(textOf).map(s => s.trim())
  assert.equal(approval[0], 'Approve')
})

test('a card shows a click that the agent has not closed yet', () => {
  const t = textOf(DecisionCard({ item: { ...q, clicks: [{ kind: 'Answer', choice: 'Yes', t: 3 }] } }))
  assert.match(t, /You clicked: Yes \(waiting for the agent\)/)
})

test('a button opens the chat and puts the text in its message box (nothing is sent)', async () => {
  const calls = []
  const fake = {
    openSession: async (id, opts) => calls.push(['open', id, opts]),
    composer: { setDraft: async (id, text) => { calls.push(['draft', id, text]); return true } }
  }
  assert.equal(await draftDecision(q, 'hello', fake), 'drafted')
  assert.deepEqual(calls, [['open', S1, { awaitHydration: true }], ['draft', S1, 'hello']])
  assert.equal(await draftDecision({ ...q, session: null }, 'x', fake), 'none', 'no chat and no clipboard: nothing')
  const broken = { openSession: async () => { throw new Error('gone') } }
  assert.equal(await draftDecision(q, 'x', broken), 'none')
})

test('fetchDecisions refuses an unknown API version', async () => {
  plugin.register({ rest: async () => ({ api_version: 99 }), register: () => {}, onEvent: () => {} })
  await assert.rejects(fetchDecisions(), /decisions_unavailable/)
  plugin.register({ rest: async () => ({ api_version: 1, open: [] }), register: () => {}, onEvent: () => {} })
  assert.deepEqual(await fetchDecisions(), { api_version: 1, open: [] })
})

test('register listens for Pad’s change event', () => {
  const events = []
  plugin.register({ rest: async () => ({}), register: () => {}, onEvent: (type) => events.push(type) })
  assert.ok(events.includes('plugin.ha-pad.changed'))
})

const decisionsData = {
  api_version: 1, open: [q, appr], quiet: 1, sessions: { [S1]: 2 },
  trail: [
    { id: 'ee01', kind: 'question', text: '❓ old', session: S1, closed: 5, outcome: 'answered', clicks: [{ kind: 'Answer', choice: 'Go' }] },
    { id: 'ee02', kind: 'question', text: '❓ older', session: S1, closed: 4, outcome: 'replied', clicks: [] }
  ]
}
function mockQueries(decisions, rows = []) {
  setQueryMock(options => {
    const key = options.queryKey.join('/')
    if (key.includes('decisions')) return decisions
    if (key.includes('all-recent')) return { status: 'success', data: { rows } }
    return { status: 'pending', data: null }
  })
}

test('shell: no API (another agent, or no server half) = no tabs, chats as before', () => {
  host.listPersistedSessions = host.listPersistedSessions || (async () => ({ sessions: [] }))
  mockQueries({ status: 'error', error: new Error('404') })
  try {
    navTabAtom.set('decisions')
    const nodes = walk(NavigatorShell({}))
    assert.equal(nodes.filter(n => n.type === AllRecentBrowser).length, 1)
    assert.equal(nodes.filter(n => n.type === DecisionsPanel).length, 0)
    assert.doesNotMatch(textOf({ props: { children: nodes } }), /Decisions/)
  } finally {
    navTabAtom.set('chats')
    setQueryMock(null)
  }
})

test('shell: with the API, a Decisions tab with the open count; the tab shows the panel', () => {
  mockQueries({ status: 'success', data: decisionsData })
  try {
    let nodes = walk(NavigatorShell({}))
    const labels = nodes.filter(n => n.type === 'button').map(textOf).map(s => s.trim())
    assert.ok(labels.includes('Decisions ❓2'))
    assert.ok(labels.includes('Asked me'))
    navTabAtom.set('decisions')
    nodes = walk(NavigatorShell({}))
    assert.equal(nodes.filter(n => n.type === DecisionsPanel).length, 1)
    assert.equal(nodes.filter(n => n.type === AllRecentBrowser).length, 0)
  } finally {
    navTabAtom.set('chats')
    setQueryMock(null)
  }
})

test('panel: open cards first, then the trail with honest labels', () => {
  mockQueries({ status: 'success', data: decisionsData })
  try {
    const nodes = walk(DecisionsPanel())
    assert.equal(nodes.filter(n => n.type === DecisionCard).length, 2)
    const trail = nodes.filter(n => n.type === TrailRow)
    assert.deepEqual(trail.map(n => n.props.entry.id), ['ee01', 'ee02'])
    const t = textOf({ props: { children: nodes } })
    assert.match(t, /Waiting on you: 2 \(\+1 still in the 2-hour quiet time\)/)
    assert.match(t, /Trail: 2 closed · 1 answered/)
    assert.match(textOf(TrailRow({ entry: decisionsData.trail[0] })), /You answered: Go/)
    assert.match(textOf(TrailRow({ entry: decisionsData.trail[1] })), /You replied in the chat/)
  } finally {
    setQueryMock(null)
  }
})

test('panel: an API error names the agent, and shows nothing else', () => {
  mockQueries({ status: 'error', error: new Error('404') })
  try {
    assert.equal(textOf(DecisionsPanel()).trim(), 'Could not read the decisions of the agent “default”. Refresh to try again.')
  } finally {
    setQueryMock(null)
  }
})

test('Asked me keeps only chats with a waiting question; a row shows the asking sprite with the count', () => {
  const rows = [
    { session: { id: S1, title: 'Asked chat' }, route },
    { session: { id: 'other', title: 'Quiet chat' }, route }
  ]
  mockQueries({ status: 'success', data: decisionsData }, rows)
  try {
    const all = walk(AllRecentBrowser({ routes: [route], askedSessions: { [S1]: 2 } })).filter(n => n.type === SessionRow)
    assert.equal(all.length, 2)
    assert.equal(all.find(n => n.props.session.id === S1).props.asked, 2)
    const asked = walk(AllRecentBrowser({ routes: [route], askedSessions: { [S1]: 2 }, askedOnly: true })).filter(n => n.type === SessionRow)
    assert.deepEqual(asked.map(n => n.props.session.id), [S1])
  } finally {
    setQueryMock(null)
    askedOnlyAtom.set(false)
  }
  const row = SessionRow({ session: { id: S1, title: 'Asked chat' }, route, asked: 2 })
  const sprite = walk(row).find(n => n.type?.name === 'StateSprite')
  assert.deepEqual([sprite.props.state, sprite.props.count], ['asking', 2])
})
