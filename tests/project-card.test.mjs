// Projects view: the filter finds a project by name, and a failed read never looks like an empty project.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { queryClient, setQueryMock } from '@hermes/plugin-sdk'
import { renderWith } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const rowIds = tree => walk(tree).filter(n => n.type === nav.SessionRow).map(n => n.props.session.id)
const button = (tree, label) => walk(tree).find(n => n.type === 'button' && textOf(n).trim() === label)
const local = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const garden = {
  id: 'p1', label: 'Garden', path: '/tmp/g', sessionCount: 3,
  previewSessions: [{ id: 'a', title: 'Water the roses', last_active: 9 }, { id: 'b', title: 'A bug on the leaves', last_active: 8 }]
}

/** One mounted card. `full` answers the read behind "Show all". */
function card({ full = { status: 'pending' }, filterQuery = '', project = garden } = {}) {
  const slots = []
  const seen = []
  return {
    seen,
    render(answer = full) {
      setQueryMock(o => { seen.push(o); return o.queryKey.includes('project-sessions') ? answer : { status: 'pending' } })
      try {
        return renderWith(slots, () => nav.ProjectCard({ project, allProjects: [], currentId: '', filterQuery, route: local }))
      } finally {
        setQueryMock(null)
      }
    }
  }
}

test('L7 the filter finds a project by its name, alone or with a word of the chat', () => {
  for (const [filterQuery, want] of [
    ['garden', ['a', 'b']], ['GARDEN', ['a', 'b']], ['garden bug', ['b']], ['roses', ['a']], ['kitchen', []], ['garden #none', []]
  ]) {
    assert.deepEqual(rowIds(card({ filterQuery }).render()), want, filterQuery)
  }
  const home = { id: 'home', isNoProject: true, previewSessions: [{ id: 'h', title: 'x' }] }
  assert.deepEqual(rowIds(card({ filterQuery: 'home', project: home }).render()), ['h'])
})

test('M14 a failed "Show all" shows its error and Try again; the first chats stay', () => {
  const c = card()
  button(c.render(), 'Show all 3 sessions').props.onClick()
  const failed = c.render({ status: 'error', data: undefined, error: new Error('timed out') })
  assert.match(textOf(failed), /Couldn’t load all sessions of Garden.*timed out/)
  assert.doesNotMatch(textOf(failed), /No matching sessions/)
  assert.deepEqual(rowIds(failed), ['a', 'b'])

  const again = []
  const prior = queryClient.invalidateQueries
  queryClient.invalidateQueries = async q => { again.push(q.queryKey) }
  try {
    button(failed, 'Try again').props.onClick()
  } finally {
    queryClient.invalidateQueries = prior
  }
  assert.deepEqual(again, [nav.queryKey('project-sessions', local, ['p1'])])
})

test('M14 the full list is newest first, reads again while the card is open, and survives a failed read', () => {
  const lanes = { project: { repos: [{ groups: [
    { sessions: [{ id: 'old', last_active: 1 }, { id: 'older', last_active: 0.5 }] },
    { sessions: [{ id: 'newest', last_active: 99 }] }
  ] }] } }
  const c = card({ full: { status: 'success', data: lanes } })
  const fullRead = () => c.seen.filter(o => o.queryKey.includes('project-sessions')).at(-1)
  const first = c.render()
  assert.equal(fullRead().enabled, false, 'no read before "Show all"')
  button(first, 'Show all 3 sessions').props.onClick()
  const open = c.render()
  assert.deepEqual(rowIds(open), ['newest', 'old', 'older'])
  assert.equal(fullRead().enabled, true)
  assert.equal(fullRead().refetchInterval, 60 * 1000)

  const failed = c.render({ status: 'error', data: lanes, error: new Error('socket closed') })
  assert.deepEqual(rowIds(failed), ['newest', 'old', 'older'])
  assert.match(textOf(failed), /socket closed/)

  walk(c.render()).find(n => n.type === 'div' && n.props.onClick).props.onClick() // fold the card
  c.render()
  assert.equal(fullRead().enabled, false, 'a folded card does not read')
})

test('M14 a failed read of the project list keeps the projects and says so', () => {
  const render = answer => {
    setQueryMock(() => answer)
    try { return nav.ProjectBrowser({ route: local }) } finally { setQueryMock(null) }
  }
  const error = new Error('socket closed')
  const kept = render({ status: 'error', error, data: { projects: [garden] } })
  assert.equal(walk(kept).filter(n => n.type === nav.ProjectCard).length, 1)
  assert.match(textOf(kept), /Couldn’t load projects.*socket closed/)
  assert.match(textOf(render({ status: 'error', error })), /socket closed/)
  assert.doesNotMatch(textOf(render({ status: 'error', error, data: { projects: [] } })), /No projects registered/)
  assert.doesNotMatch(textOf(render({ status: 'success', data: { projects: [garden] } })), /Couldn’t/)
})
