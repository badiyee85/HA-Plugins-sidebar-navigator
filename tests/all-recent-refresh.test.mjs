// The All agents list follows every action that changes a chat.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SessionRow,
  bulkMutate,
  renameSession
} from '../desktop-plugin/desktop/plugin.js'
import { legacy, settle, find, menuItem, fakeGateway, reset } from './action-fixtures.mjs'
import { setStateRunner } from './react-stub.mjs'
import { queryClient } from './sdk-stub.mjs'

test('G1 every action that changes a chat also refreshes the All agents list', async () => {
  const prior = queryClient.invalidateQueries
  let keys = []
  queryClient.invalidateQueries = async ({ queryKey }) => { keys.push(queryKey[1]) }
  const row = () => SessionRow({ session: { id: 's1', title: 'One' }, focused: false, allProjects: [], route: legacy })
  const actions = {
    'bulk delete': () => bulkMutate('delete', ['s1'], legacy),
    'bulk archive': () => bulkMutate('archive', ['s1'], legacy),
    'bulk move': () => bulkMutate('move', ['s1'], legacy, { cwd: '/dummy' }),
    rename: () => renameSession({ id: 's1' }, legacy, 'x'),
    archive: () => menuItem({ id: 's1', title: 'One' }, legacy, 'Archive').props.onSelect(),
    delete: () => {
      setStateRunner(initial => (initial === false ? true : initial)) // the confirm dialog is open
      const [confirm] = find(row(), n => n.props?.title === 'Delete session')
      setStateRunner(null)
      return confirm.props.onConfirm()
    }
  }
  try {
    for (const [name, run] of Object.entries(actions)) {
      reset()
      fakeGateway()
      keys = []
      await run()
      await settle()
      assert.ok(keys.includes('all-recent'), `${name} refreshes All agents (got ${[...new Set(keys)]})`)
    }
  } finally {
    queryClient.invalidateQueries = prior
    setStateRunner(null)
  }
})
