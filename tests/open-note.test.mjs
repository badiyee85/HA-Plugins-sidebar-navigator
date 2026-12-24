// H5: the Pages view of Notes follows the note that the user reads, and Delete asks first.
import assert from 'node:assert/strict'
import test from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { setQueryMock } from '@hermes/plugin-sdk'
import { setEffectRunner } from './react-stub.mjs'

function walk(node, out = []) {
  if (node == null || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const n of node) walk(n, out); return out }
  out.push(node)
  walk(node.props?.children, out)
  return out
}
const textOf = node => walk(node).flatMap(n => [n.props?.children].flat()).filter(c => typeof c === 'string').join(' ')
const button = (tree, label) => walk(tree).find(n => n.type === 'button' && textOf(n).trim() === label)
const settle = () => new Promise(resolve => setTimeout(resolve, 10))
const note = (id, created) => ({ id, kind: 'note', text: `text of ${id}`, created, expires: null })
const three = () => [note('aa03', 30), note('aa02', 20), note('aa01', 10)]

/** The mounted tab: `items` is what the last poll gave. Each look renders and runs the effects, as React does. */
async function notesTab(items, run) {
  const tab = { items, calls: [], added: 'new1' }
  plugin.register({
    register() {}, onEvent() {},
    rest: async (path, opts) => {
      tab.calls.push([opts?.method, path])
      return opts?.method === 'POST' ? { item: { id: tab.added } } : { ok: true }
    }
  })
  tab.look = () => {
    const effects = []
    setQueryMock(o => (o.queryKey.includes('engine-notes') ? { status: 'success', data: { items: tab.items, skew: 0 } } : { status: 'pending' }))
    setEffectRunner(effect => effects.push(effect))
    try {
      const tree = nav.NotesPanel({ engineActive: true })
      effects.forEach(effect => effect())
      return tree
    } finally {
      setEffectRunner(null)
      setQueryMock(null)
    }
  }
  const body = tree => walk(tree).find(n => n.type === nav.NoteBody)?.props
  tab.reads = () => body(tab.look())?.item.id ?? 'New'
  tab.label = () => walk(tab.look()).find(n => n.props?.['data-page-label']).props.children
  tab.press = label => button(tab.look(), label).props.onClick()
  tab.pressInNote = label => button(nav.NoteBody(body(tab.look())), label).props.onClick()
  const reset = () => {
    nav.notesViewAtom.set('pages')
    nav.notesPageAtom.set(0)
    nav.notesDraftAtom.set('')
    nav.navDialogAtom.set(null)
    tab.items = []
    tab.look() // an empty list: no note is open
  }
  reset()
  tab.items = items
  try { await run(tab) } finally { reset() }
}

test('H5 a new or an expired note does not move another note under the user', () => notesTab(three(), async tab => {
  tab.look()
  tab.press('›')
  assert.equal(tab.reads(), 'aa02')
  tab.items = [note('aa04', 40), ...three()] // another window adds a note
  assert.equal(tab.reads(), 'aa02')
  assert.equal(tab.label(), '3 / 4')
  tab.items = three().slice(1) // two notes above it are gone
  assert.equal(tab.reads(), 'aa02')
  assert.equal(tab.label(), '1 / 2')
  tab.press('›')
  assert.equal(tab.reads(), 'aa01', 'the buttons go on from the shown note')
  tab.press('‹')
  assert.equal(tab.reads(), 'aa02')
}))

test('H5 the first note stays too, although the user never turned a page', () => notesTab(three(), async tab => {
  assert.equal(tab.reads(), 'aa03')
  tab.items = [note('aa04', 40), ...three()]
  assert.equal(tab.reads(), 'aa03')
  tab.press('‹')
  assert.equal(tab.reads(), 'aa04', 'the new note is one page to the left')
}))

test('H5 when the open note is gone, the note at its place shows, not the newest one', () => notesTab([note('aa04', 40), ...three()], async tab => {
  tab.look()
  tab.press('›')
  tab.look()
  tab.press('›')
  assert.equal(tab.reads(), 'aa02')
  tab.items = tab.items.filter(n => n.id !== 'aa02')
  assert.equal(tab.reads(), 'aa01')
  tab.items = tab.items.filter(n => n.id !== 'aa01')
  assert.equal(tab.reads(), 'aa03', 'the last page')
  tab.items = []
  assert.equal(tab.reads(), 'New')
}))

test('H5 Delete asks, quotes the note, and removes exactly that note', () => notesTab(three(), async tab => {
  tab.look()
  tab.press('›')
  assert.equal(tab.reads(), 'aa02')
  tab.pressInNote('Delete')
  await settle()
  assert.deepEqual(tab.calls, [], 'nothing is deleted before the answer')
  let dialog = nav.NavDialogs()
  assert.equal(dialog.type, 'ConfirmDialog')
  assert.equal(dialog.props.destructive, true)
  assert.match(dialog.props.description, /text of aa02.*cannot be undone/)
  dialog.props.onClose()
  assert.equal(nav.NavDialogs(), null)
  assert.deepEqual(tab.calls, [], 'cancel deletes nothing')

  tab.pressInNote('Delete')
  dialog = nav.NavDialogs()
  tab.items = [note('aa04', 40), ...three()] // the list moves while the question is open
  tab.look()
  await dialog.props.onConfirm()
  assert.deepEqual(tab.calls, [['DELETE', '/engine/items/aa02']])
  assert.equal(nav.NavDialogs(), null)
}))

test('H5 after Add note the new note shows, also when it is not in the next read yet', () => notesTab(three(), async tab => {
  tab.look()
  tab.press('‹')
  assert.equal(tab.reads(), 'New')
  nav.notesDraftAtom.set('text of new1')
  const form = walk(tab.look()).find(n => n.type === nav.NewNote)
  button(nav.NewNote(form.props), 'Add note').props.onClick()
  await settle()
  tab.look()
  tab.items = [note('aa04', 40), ...three()] // a note of someone else came first
  tab.look()
  tab.items = [note('aa05', 60), note('new1', 50), ...tab.items]
  assert.equal(tab.reads(), 'new1')
}))

test('H5 the form stays while the user writes the first note and another one arrives', () => notesTab([], async tab => {
  assert.equal(tab.reads(), 'New')
  nav.notesDraftAtom.set('half a note')
  tab.look()
  tab.items = [note('aa01', 10)]
  assert.equal(tab.reads(), 'New')
  tab.press('›')
  assert.equal(tab.reads(), 'aa01', 'the other note is one page away')
}))
