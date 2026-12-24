// Stage 3: the Decisions tab reads Pad today and Navigator's own engine after the switch.
// The source comes from /health once per load (and on Refresh); any failure keeps the Pad path.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, {
  NavigatorShell, DecisionsPanel, DecisionCard, NotesPanel, NavMenu, NavDialogs,
  decisionAnswerMessage, decisionOtherDraft, decisionApprovalMessage, decisionContinueMessage,
  decisionSource, engineHealthQuery, fetchDecisions, refreshEngineSource, navTabAtom, DECISIONS_EMPTY_TEXT
} from '../desktop-plugin/desktop/plugin.js'
import { setQueryMock } from '@hermes/plugin-sdk'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join(' ')
const tick = () => new Promise(resolve => setImmediate(resolve))
// The engine's parser (desktop-plugin/nav_engine.py CLICK_RE) and Pad's hook, side by side.
const ENGINE_MARKER = /^(Answer|Approved|Continue) from Navigator \[[0-9a-f]{4,12}\]/
const PAD_MARKER = /^(Answer|Approved|Continue) from Scratchpad \[[0-9a-f]{4,12}\]: /
// Words new user-facing text must not contain: tool and brand names.
const FORBIDDEN = /Pad\b|Scratchpad|Hermes|padctl|navctl|hook|API/

const q = { id: 'ab12', kind: 'question', text: '❓ proj: Ship it?', choices: ['No', 'Yes'], pick: 'Yes', session: null, created: 1, clicks: [] }
const appr = { id: 'cd34', kind: 'approval', text: '⏳ run the backup', choices: [], pick: null, session: null, created: 2, clicks: [] }

/** Load the plugin with a fake ctx.rest; returns the list of paths it was asked for. */
function load(health, { decisions = { api_version: 1, open: [] }, engine = { api_version: 1, source: 'engine', open: [] }, os = {} } = {}) {
  const paths = []
  plugin.register({
    os,
    register: () => {},
    onEvent: () => {},
    rest: async (path) => {
      paths.push(path)
      if (path === '/health') {
        if (health instanceof Error) throw health
        return health
      }
      if (path.startsWith('/engine/decisions')) return engine
      if (path.startsWith('/decisions')) return decisions
      return {}
    }
  })
  return paths
}

test('engine_active: true -> /engine/decisions', async () => {
  const paths = load({ ok: true, api_version: 1, engine_active: true, pad_present: true })
  assert.equal(await decisionSource(), 'engine')
  const data = await fetchDecisions()
  assert.equal(data.source, 'engine')
  assert.deepEqual(paths, ['/health', '/engine/decisions?limit=200'])
})

test('engine_active: false -> /decisions (Pad), exactly as preview.4 asks', async () => {
  const paths = load({ ok: true, api_version: 1, engine_active: false, pad_present: true })
  assert.equal(await decisionSource(), 'pad')
  await fetchDecisions()
  assert.deepEqual(paths, ['/health', '/decisions?limit=200'])
})

test('fail safe: a failed, old or odd /health keeps the Pad path', async () => {
  // A failed read is no answer (M2), so the next call asks again. An old or odd answer is one.
  for (const [health, reads] of [[new Error('500'), 2], [{ ok: true, api_version: 1 }, 1], [null, 2], [{ engine_active: 'true' }, 1], [{ engine_active: 1 }, 1]]) {
    const paths = load(health)
    assert.equal(await decisionSource(), 'pad', JSON.stringify(health && String(health)))
    await fetchDecisions()
    assert.deepEqual(paths, [...Array(reads).fill('/health'), '/decisions?limit=200'])
  }
})

test('M2 one failed /health at the start: the next poll finds the engine, for the questions and for the notes', async () => {
  let up = false
  const paths = []
  plugin.register({
    register() {}, onEvent() {},
    rest: async path => {
      paths.push(path)
      if (!up) throw new Error('connection refused')
      return path === '/health' ? { engine_active: true } : { api_version: 1, source: path.startsWith('/engine') ? 'engine' : undefined, open: [] }
    }
  })
  const health = engineHealthQuery()
  assert.equal(await health.queryFn({ queryKey: health.queryKey }), 'pad')
  assert.equal(health.refetchInterval(), 30 * 1000, 'it asks again')
  await assert.rejects(fetchDecisions())
  up = true
  assert.equal((await fetchDecisions()).source, 'engine')
  assert.equal(await health.queryFn({ queryKey: health.queryKey }), 'engine')
  assert.equal(health.refetchInterval(), false, 'and stops after an answer')
  paths.length = 0
  await fetchDecisions()
  assert.deepEqual(paths, ['/engine/decisions?limit=200'], 'the answer is kept')
})

test('M2 without a server half the source is the Pad path, and nothing throws', async () => {
  plugin.register({ register() {}, onEvent() {} })
  assert.equal(await decisionSource(), 'pad')
})

test('M2 the reads of one poll share one /health', async () => {
  const paths = load(new Error('500'))
  await Promise.all([decisionSource(), decisionSource(), fetchDecisions()])
  assert.deepEqual(paths, ['/health', '/decisions?limit=200'])
})

test('/health is read once per load, again on Refresh, and again on a new load', async () => {
  const paths = load({ engine_active: true })
  await fetchDecisions()
  await fetchDecisions()
  await decisionSource()
  assert.equal(paths.filter(p => p === '/health').length, 1)
  refreshEngineSource()
  await fetchDecisions()
  assert.equal(paths.filter(p => p === '/health').length, 2)
  const next = load({ engine_active: false })
  await fetchDecisions()
  assert.deepEqual(next, ['/health', '/decisions?limit=200'])
})

test('markers per source: Navigator for the engine, Scratchpad (Pad’s only form) otherwise', () => {
  assert.equal(decisionAnswerMessage(q, 'Yes', 'engine'), 'Answer from Navigator [ab12]: Yes (re: proj: Ship it?)')
  assert.equal(decisionOtherDraft(q, 'engine'), 'Answer from Navigator [ab12]: ')
  assert.equal(decisionApprovalMessage(appr, 'engine'), 'Approved from Navigator [cd34]: go ahead with the step that timed out: run the backup')
  for (const m of [decisionAnswerMessage(q, 'Yes', 'engine'), decisionOtherDraft(q, 'engine'), decisionApprovalMessage(appr, 'engine'), decisionContinueMessage(q, 'engine')]) {
    assert.match(m, ENGINE_MARKER)
  }
  for (const source of [undefined, 'pad', 'other']) {
    for (const m of [decisionAnswerMessage(q, 'Yes', source), decisionOtherDraft(q, source), decisionApprovalMessage(appr, source), decisionContinueMessage(q, source)]) {
      assert.match(m, PAD_MARKER, `source ${source}`)
    }
  }
})

test('a card drafts the marker of its source', async () => {
  for (const [source, re] of [['engine', ENGINE_MARKER], ['pad', PAD_MARKER]]) {
    const copied = []
    load({ engine_active: false }, { os: { writeClipboard: async text => { copied.push(text); return true } } })
    const buttons = walk(DecisionCard({ item: q, source })).filter(n => n.type === 'button')
    buttons.find(b => textOf(b).trim() === '★ Yes').props.onClick()
    walk(DecisionCard({ item: appr, source })).find(n => n.type === 'button' && textOf(n).trim() === 'Approve').props.onClick()
    await tick()
    await tick()
    assert.equal(copied.length, 2, source)
    for (const text of copied) assert.match(text, re, source)
  }
})

test('the panel passes the payload’s source to its cards; the pick title is neutral', () => {
  for (const [data, want] of [[{ api_version: 1, source: 'engine', open: [q], trail: [] }, 'engine'], [{ api_version: 1, open: [q], trail: [] }, undefined]]) {
    setQueryMock(o => (o.queryKey.join('/').includes('decisions') ? { status: 'success', data } : { status: 'pending', data: null }))
    try {
      const cards = walk(DecisionsPanel()).filter(n => n.type === DecisionCard)
      assert.equal(cards.length, 1)
      assert.equal(cards[0].props.source === 'engine' ? 'engine' : undefined, want)
    } finally {
      setQueryMock(null)
    }
  }
  const pick = walk(DecisionCard({ item: q })).find(n => n.props?.title === 'Agent’s pick')
  assert.ok(pick, 'the starred choice is titled "Agent’s pick"')
  assert.doesNotMatch(JSON.stringify(walk(DecisionCard({ item: q })).map(n => n.props?.title || '')), FORBIDDEN)
})

test('empty Decisions teach what the tab catches, in plain words', () => {
  setQueryMock(o => (o.queryKey.join('/').includes('decisions') ? { status: 'success', data: { api_version: 1, open: [], trail: [], quiet: 0 } } : { status: 'pending', data: null }))
  try {
    const nodes = walk(DecisionsPanel())
    const para = nodes.find(n => n.props?.['data-empty-state'] === 'decisions')
    assert.ok(para)
    assert.equal(para.props.children, DECISIONS_EMPTY_TEXT)
    for (const part of [/two hours/, /permission request that timed out/, /left blank in a form/, /message box for you to read and send/]) {
      assert.match(DECISIONS_EMPTY_TEXT, part)
    }
    assert.doesNotMatch(DECISIONS_EMPTY_TEXT, FORBIDDEN)
    assert.equal(nodes.filter(n => n.type === DecisionCard).length, 0)
  } finally {
    setQueryMock(null)
  }
})

function shellMocks(health) {
  setQueryMock(o => {
    const key = o.queryKey.join('/')
    if (key.includes('engine-health')) return health
    if (key.includes('decisions')) return { status: 'success', data: { api_version: 1, open: [], trail: [] } }
    return { status: 'pending', data: null }
  })
}

test('shell: tabs Chats, Decisions, Notes; the Notes tab shows the panel', () => {
  shellMocks({ status: 'success', data: 'pad' })
  try {
    let nodes = walk(NavigatorShell({}))
    const tabs = nodes.filter(n => n.props?.role === 'tab').map(textOf).map(s => s.trim())
    assert.deepEqual(tabs, ['Chats', 'Decisions', 'Notes'])
    navTabAtom.set('notes')
    nodes = walk(NavigatorShell({}))
    const panel = nodes.find(n => n.type === NotesPanel)
    assert.ok(panel)
    assert.equal(panel.props.engineActive, false)
    assert.equal(nodes.filter(n => n.type === NavMenu || n.type === NavDialogs).length, 0, 'no menu or dialogs on the Pad path')
    assert.equal(nodes.filter(n => n.type === 'input').length, 0, 'no chat filter on the Notes tab')
  } finally {
    navTabAtom.set('chats')
    setQueryMock(null)
  }
})

test('shell: with the engine, Notes is active and the small menu shows on Decisions and Notes only', () => {
  shellMocks({ status: 'success', data: 'engine' })
  try {
    assert.equal(walk(NavigatorShell({})).filter(n => n.type === NavMenu).length, 0, 'no menu on Chats')
    for (const tab of ['decisions', 'notes']) {
      navTabAtom.set(tab)
      const nodes = walk(NavigatorShell({}))
      assert.equal(nodes.filter(n => n.type === NavMenu).length, 1, tab)
      assert.equal(nodes.filter(n => n.type === NavDialogs).length, 1, tab)
    }
    assert.equal(walk(NavigatorShell({})).find(n => n.type === NotesPanel).props.engineActive, true)
  } finally {
    navTabAtom.set('chats')
    setQueryMock(null)
  }
})

test('shell: /health still pending reads as the Pad path', () => {
  shellMocks({ status: 'pending', data: null })
  try {
    navTabAtom.set('notes')
    const nodes = walk(NavigatorShell({}))
    assert.equal(nodes.find(n => n.type === NotesPanel).props.engineActive, false)
    assert.equal(nodes.filter(n => n.type === NavMenu).length, 0)
  } finally {
    navTabAtom.set('chats')
    setQueryMock(null)
  }
})

test('L4 while the preview is enabled, both tabs say so and name it; Pad alone is no reason to say it', async () => {
  const shown = async blocked_by => {
    load({ engine_active: false, blocked_by })
    await decisionSource()
    setQueryMock(o => (o.queryKey.includes('decisions') ? { status: 'success', data: { api_version: 1, open: [], trail: [] } } : { status: 'pending', data: null }))
    try {
      return [textOf(DecisionsPanel()), textOf(NotesPanel({ engineActive: false }))]
    } finally {
      setQueryMock(null)
    }
  }
  for (const text of await shown('sidebar-navigator-v2forked')) {
    assert.match(text, /preview of Navigator is still on.*not lost.*Disable the preview.*“sidebar-navigator-v2forked”/)
    assert.doesNotMatch(text, /Nothing waits on you/)
  }
  for (const name of ['ha-pad', null, undefined]) for (const text of await shown(name)) assert.doesNotMatch(text, /preview/)
})

test('register also listens for the engine’s change event', () => {
  const events = []
  plugin.register({ rest: async () => ({}), register: () => {}, onEvent: type => events.push(type) })
  assert.ok(events.includes('plugin.ha-pad.changed'))
  assert.ok(events.includes('plugin.ha-sidebar-navigator.decisions-changed'))
})
