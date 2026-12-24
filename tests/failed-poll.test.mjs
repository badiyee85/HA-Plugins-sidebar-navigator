// L8: a poll that fails after a good one. React Query then gives status 'error' and keeps the data.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, setQueryMock } from '@hermes/plugin-sdk'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const error = new Error('gateway restarts')
const data = {
  decisions: { api_version: 1, source: 'engine', open: [{ id: 'ab12', kind: 'question', text: '❓ Ship it?', created: 1 }], trail: [], sessions: {} },
  'engine-health': 'engine',
  'engine-notes': { items: [{ id: 'aa01', kind: 'note', text: 'my note', created: 1, expires: null }], skew: 0 },
  'engine-settings': { inject_notes: true, catch_questions: true, agent_scope: 'session' }
}
/** Render with every read of the server half in `status`; `withData: false` = it never answered. */
function render(component, status, withData = true) {
  setQueryMock(o => {
    const name = Object.keys(data).find(key => o.queryKey.includes(key))
    return name ? { status, error: status === 'error' ? error : null, data: withData ? data[name] : undefined } : { status: 'pending' }
  })
  try { return component() } finally { setQueryMock(null) }
}

test('L8 one failed poll keeps the open tab', () => {
  const prior = host.listPersistedSessions
  host.listPersistedSessions = async () => ({ sessions: [] })
  try {
    for (const [tab, panel] of [['notes', nav.NotesPanel], ['decisions', nav.DecisionsPanel]]) {
      nav.navTabAtom.set(tab)
      for (const status of ['success', 'error']) {
        const nodes = walk(render(() => nav.NavigatorShell({}), status))
        const shown = nodes.find(n => n.type === panel)
        assert.ok(shown, `${tab}, ${status}`)
        if (tab === 'notes') assert.equal(shown.props.engineActive, true, status)
        assert.ok(nodes.some(n => n.type === nav.NavDialogs), `${tab}, ${status}: an open dialog stays`)
      }
      assert.equal(walk(render(() => nav.NavigatorShell({}), 'error', false)).some(n => n.type === panel), false, 'no server half: no tab')
    }
  } finally {
    nav.navTabAtom.set('chats')
    host.listPersistedSessions = prior
  }
})

test('L8 the panels keep the last answer and say that the read failed', () => {
  const notes = () => nav.NotesPanel({ engineActive: true })
  for (const [component, kept] of [[nav.DecisionsPanel, nav.DecisionCard], [notes, nav.NoteBody]]) {
    const failed = render(component, 'error')
    assert.equal(walk(failed).filter(n => n.type === kept).length, 1)
    assert.match(textOf(failed), /Could not read again: gateway restarts/)
    assert.doesNotMatch(textOf(render(component, 'success')), /Could not read again/)
  }
  const sharing = walk(render(notes, 'error')).find(n => n.props?.role === 'switch')
  assert.deepEqual([sharing.props['aria-checked'], sharing.props.disabled], [true, false], 'sharing is on, so it reads On and can be switched off')
  const catching = nav.CatchSwitch(walk(render(nav.DecisionsPanel, 'error')).find(n => n.type === nav.CatchSwitch).props)
  assert.equal(walk(catching).find(n => n.props?.role === 'switch').props['aria-checked'], true)
})
