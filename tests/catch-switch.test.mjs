// Question catching reads chat text. It is off by default, and the Decisions tab has the one switch.
import test from 'node:test'
import assert from 'node:assert/strict'
import plugin, {
  CATCH_LABEL, CATCH_OFF_TEXT, CATCH_ON_TEXT, CatchSwitch, DecisionCard, DecisionsPanel, fetchEngineSettings
} from '../desktop-plugin/desktop/plugin.js'
import { host, setQueryMock } from '@hermes/plugin-sdk'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  if (typeof node.type === 'function' && node.type === CatchSwitch) walk(CatchSwitch(node.props), out)
  return out
}
const q = { id: 'ab12', kind: 'question', text: '❓ Ship it?', choices: [], pick: null, session: null, created: 1, clicks: [] }

function load(rest = async () => ({})) {
  const calls = []
  plugin.register({
    os: {}, register() {}, onEvent() {},
    rest: async (path, opts) => { calls.push([path, opts?.method || 'GET', opts?.body]); return rest(path, opts) }
  })
  return calls
}
function panel({ source = 'engine', open = [], settings = { status: 'success', data: { catch_questions: false } } } = {}) {
  setQueryMock(o => {
    const key = o.queryKey.join('/')
    if (key.includes('engine-settings')) return o.enabled ? settings : { status: 'pending', data: null }
    return { status: 'success', data: { api_version: 1, ...(source ? { source } : {}), open, trail: [] } }
  })
  try {
    return walk(DecisionsPanel())
  } finally {
    setQueryMock(null)
  }
}
const switches = nodes => nodes.filter(n => n.props?.role === 'switch')
const shown = nodes => nodes.map(n => n.props?.children).filter(c => typeof c === 'string')

test('the switch shows on an empty and on a filled Decisions tab, with what it reads', () => {
  load()
  for (const open of [[], [q]]) {
    const off = panel({ open })
    assert.equal(switches(off).length, 1, 'one switch')
    assert.equal(switches(off)[0].props['aria-checked'], false)
    assert.equal(switches(off)[0].props.children, `${CATCH_LABEL}: Off`)
    assert.ok(shown(off).includes(CATCH_OFF_TEXT))
    assert.equal(off.filter(n => n.type === DecisionCard).length, open.length, 'open questions stay visible')

    const on = panel({ open, settings: { status: 'success', data: { catch_questions: true } } })
    assert.equal(switches(on)[0].props.children, `${CATCH_LABEL}: On`)
    assert.ok(shown(on).includes(CATCH_ON_TEXT))
  }
})

test('while catching is off, the empty tab does not promise to collect questions', () => {
  load()
  assert.equal(panel().some(n => n.props?.['data-empty-state'] === 'decisions'), false)
  assert.equal(panel({ settings: { status: 'success', data: { catch_questions: true } } }).some(n => n.props?.['data-empty-state'] === 'decisions'), true)
})

test('a click sends the new value and nothing else, in both directions', async () => {
  const calls = load()
  for (const [now, next] of [[false, true], [true, false]]) {
    calls.length = 0
    switches(panel({ settings: { status: 'success', data: { catch_questions: now } } }))[0].props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls, [['/engine/settings', 'POST', { catch_questions: next }]])
  }
})

test('before the setting is known, the switch reads Off and cannot be used', () => {
  load()
  for (const status of ['pending', 'error']) {
    const [button] = switches(panel({ settings: { status, data: null } }))
    assert.deepEqual([button.props['aria-checked'], button.props.disabled], [false, true])
  }
})

test('without the own engine there is no switch (the older plugin catches by itself)', () => {
  load()
  assert.equal(switches(panel({ source: null })).length, 0)
})

test('only a stored true reads as on', async () => {
  for (const [sent, want] of [[true, true], [false, false], ['on', false], [undefined, false]]) {
    load(async () => ({ settings: { catch_questions: sent } }))
    assert.equal((await fetchEngineSettings()).catch_questions, want, String(sent))
  }
})

test('a refused change shows an error', async () => {
  load(async () => { throw new Error('refused') })
  const prior = host.notifyError
  const errors = []
  host.notifyError = (err, title) => errors.push([title, err.message])
  try {
    switches(panel())[0].props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(errors, [['Could not change question catching', 'refused']])
  } finally {
    host.notifyError = prior
  }
})

test('the texts are in plain words', () => {
  for (const text of [CATCH_LABEL, CATCH_ON_TEXT, CATCH_OFF_TEXT]) assert.doesNotMatch(text, /Pad\b|Scratchpad|Hermes|navctl|hook|API/)
})
