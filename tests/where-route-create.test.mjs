// "New session (choose location)" on a chat of
// machine B lists the projects of machine B, and starts the chat there.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'

const machineA = { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' }
const machineB = { connectionId: 'machine-b', mode: 'remote', profile: 'work', targetProfile: 'work' }

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}

test('the project read, its key, the dialog and session.create all use the machine of the chat', async () => {
  const prior = { profileRoutes: host.profileRoutes, ensureAgent: host.ensureAgent, list: host.listPersistedSessions }
  const sent = []
  resetRouteMocks()
  host.profileRoutes = async () => [machineA, machineB]
  host.ensureAgent = async () => {}
  host.listPersistedSessions = async () => ({ sessions: [] })
  setRouteMockHandler(async (method, params, extra) => {
    const machine = extra?.route?.connectionId
    sent.push([machine, method, params])
    if (method === 'projects.tree') return { projects: [{ id: 'p', label: 'P', path: `/${machine}/project` }] }
    if (method === 'session.create') return { stored_session_id: 'new-1' }
    return {}
  })
  nav.viewAtom.set('all')
  nav.browseStateAtom.set({ manual: true, selected: machineA, unavailable: null })
  const cache = new Map()
  const asked = []
  setQueryMock(options => {
    if (options.queryKey[1] === 'projects-list' && options.enabled) asked.push(options)
    return { status: 'success', data: cache.get(JSON.stringify(options.queryKey)) }
  })
  try {
    // The row's own menu item opens the chooser.
    const row = walk(nav.SessionRow({ session: { id: 'b-1', title: 'On B' }, route: machineB }))
    row.find(n => n.type === 'ContextMenuItem' && walk(n).some(s => s.props?.children === 'New session (choose location)…')).props.onSelect()

    walk(nav.NavigatorShell())
    assert.equal(asked.length, 1, 'one project read')
    assert.ok(asked[0].queryKey.includes('machine-b') && asked[0].queryKey.includes('work'), 'the key names machine B')
    cache.set(JSON.stringify(asked[0].queryKey), await asked[0].queryFn())

    const dialog = walk(nav.NavigatorShell()).find(n => n.type === nav.WhereDialog)
    assert.deepEqual(dialog.props.projects.map(p => p.path), ['/machine-b/project'])
    const choice = walk(nav.WhereDialog(dialog.props)).find(n => n.type === 'button' && walk(n).some(s => s.props?.children === 'P'))
    choice.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))

    assert.deepEqual(sent.map(([machine, method]) => [machine, method]), [['machine-b', 'projects.tree'], ['machine-b', 'session.create']])
    assert.equal(sent[1][2].cwd, '/machine-b/project')
  } finally {
    nav.closeWhereDialog()
    nav.browseStateAtom.set({ manual: false, selected: null, unavailable: null })
    setQueryMock(null)
    resetRouteMocks()
    host.profileRoutes = prior.profileRoutes
    host.ensureAgent = prior.ensureAgent
    host.listPersistedSessions = prior.list
  }
})
