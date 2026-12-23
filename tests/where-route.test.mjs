// The location dialog offers the folders of the machine that it starts the session on.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  NavigatorShell,
  WhereDialog,
  browseStateAtom,
  closeWhereDialog,
  openWhereDialog
} from '../desktop-plugin/desktop/plugin.js'
import { local, machineB, find, menuItem, reset } from './action-fixtures.mjs'
import { setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'

// Renders the shell as React would: once to see what it asks for, then with the answers.
// `answers` is the query cache; pass the same one to open the dialog twice in one window.
async function whereDialogFor(open, answers = new Map()) {
  const asked = []
  setRouteMockHandler(async (method, _params, extra) => {
    if (method !== 'projects.tree') return {}
    asked.push(extra.route.connectionId)
    return { projects: [{ id: 'p', label: 'Project', path: `/dummy/${extra.route.connectionId}` }] }
  })
  const pending = []
  setQueryMock(options => {
    const key = JSON.stringify(options.queryKey)
    if (!answers.has(key) && options.enabled && String(options.queryFn).includes('projects.tree')) pending.push([key, options.queryFn])
    return answers.has(key) ? { status: 'success', data: answers.get(key) } : { status: 'pending', data: undefined }
  })
  try {
    open()
    NavigatorShell()
    for (const [key, queryFn] of pending.splice(0)) answers.set(key, await queryFn())
    const [dialog] = find(NavigatorShell(), n => n.type === WhereDialog)
    return { asked, folders: dialog.props.projects.map(p => p.path), route: dialog.props.route }
  } finally {
    closeWhereDialog()
    setQueryMock(null)
  }
}

test('C1 the location dialog lists the folders of the machine that it starts the session on', async () => {
  reset()
  for (const selected of [local, null]) {
    browseStateAtom.set({ manual: true, selected, unavailable: null })
    const dialog = await whereDialogFor(() =>
      menuItem({ id: 's1', title: 'One' }, machineB, 'New session (choose location)…').props.onSelect())
    assert.equal(dialog.route.connectionId, 'machine-b')
    assert.deepEqual(dialog.folders, ['/dummy/machine-b'])
    assert.deepEqual(dialog.asked, ['machine-b'], 'no other machine is asked')
  }
  browseStateAtom.set({ manual: false, selected: null, unavailable: null })
})

test('C1 the folder list of one machine is not shown for another one', async () => {
  reset()
  browseStateAtom.set({ manual: true, selected: local, unavailable: null })
  const cache = new Map()
  const folders = []
  for (const route of [local, machineB, local]) folders.push(...(await whereDialogFor(() => openWhereDialog(route), cache)).folders)
  assert.deepEqual(folders, ['/dummy/local', '/dummy/machine-b', '/dummy/local'])
  browseStateAtom.set({ manual: false, selected: null, unavailable: null })
})

test('C2 the location dialog of the selected machine is unchanged', async () => {
  reset()
  browseStateAtom.set({ manual: true, selected: local, unavailable: null })
  for (const route of [local, null]) {
    const dialog = await whereDialogFor(() => openWhereDialog(route))
    assert.deepEqual([dialog.route.connectionId, dialog.folders], ['local', ['/dummy/local']])
  }
  browseStateAtom.set({ manual: false, selected: null, unavailable: null })
})
