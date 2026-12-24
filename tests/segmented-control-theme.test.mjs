// The active segment of the Navigator's segmented controls (Projects / Timeline and
// the profile chips) must use Desktop's own active-control tint and text colour.
// It used to be an accent-filled pill with the inherited text colour on top: about
// 3:1 contrast on the default light theme and 2.5:1 on a dark one (WCAG asks for
// 4.5:1), and unlike every other active control in Desktop. The colours are set
// INLINE because the app's stylesheet only holds the utility classes its own source
// uses, so a utility class that only the plugin uses can produce no CSS at all.
import assert from 'node:assert/strict'
import test from 'node:test'
import { NavigatorShell, ProfileSelector, SelectBox, viewAtom } from '../desktop-plugin/desktop/plugin.js'

function collect(node, found = []) {
  if (!node || typeof node !== 'object') return found
  if (Array.isArray(node)) {
    node.forEach(child => collect(child, found))
    return found
  }
  found.push(node)
  collect(node.props?.children, found)
  return found
}

const buttonLabelled = (tree, label) =>
  collect(tree).find(node => node.type === 'button' && String(node.props?.children).startsWith(label))

function assertActiveSegment(button, what) {
  assert.ok(button, `${what}: found`)
  assert.equal(button.props.style?.backgroundColor?.startsWith('var(--ui-control-active-background'), true, `${what}: Desktop's active-control tint`)
  assert.equal(button.props.style?.color, 'var(--ui-text-primary)', `${what}: Desktop's text colour`)
  assert.doesNotMatch(button.props.className, /--ui-accent|--ui-bg-primary/, `${what}: no accent fill or surface-coloured text`)
}

function assertIdleSegment(button, what) {
  assert.ok(button, `${what}: found`)
  assert.equal(button.props.style, undefined, `${what}: no inline colours`)
  assert.doesNotMatch(button.props.className, /--ui-accent/, `${what}: no accent fill`)
}

test('the active Projects / Timeline tab uses the Desktop active-control colours', () => {
  try {
    viewAtom.set('projects')
    const projects = NavigatorShell()
    assertActiveSegment(buttonLabelled(projects, 'Projects'), 'Projects tab, Projects view')
    assertIdleSegment(buttonLabelled(projects, 'Timeline'), 'Timeline tab, Projects view')

    viewAtom.set('sessions')
    const timeline = NavigatorShell()
    assertActiveSegment(buttonLabelled(timeline, 'Timeline'), 'Timeline tab, Timeline view')
    assertIdleSegment(buttonLabelled(timeline, 'Projects'), 'Projects tab, Timeline view')
  } finally {
    viewAtom.set('projects')
  }
})

test('the chosen profile chip uses the Desktop active-control colours', () => {
  const routes = [
    { connectionId: 'local', mode: 'local', profile: 'default', targetProfile: 'default' },
    { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }
  ]
  const tree = ProfileSelector({ catalog: { status: 'ready', routes, refresh: async () => {} }, activeRoute: routes[0] })
  assertActiveSegment(buttonLabelled(tree, 'default'), 'chosen profile')
  assertIdleSegment(buttonLabelled(tree, 'writer'), 'other profile')
})

test('a ticked select box shows its tick in the accent colour on the active-control tint', () => {
  for (const [state, props] of [['checked', { checked: true }], ['mixed', { indeterminate: true }]]) {
    const box = SelectBox({ ...props, onToggle() {}, label: 'Select' })
    assert.equal(box.props.style?.backgroundColor?.startsWith('var(--ui-control-active-background'), true, `${state}: tint`)
    assert.equal(box.props.style?.color, 'var(--ui-accent)', `${state}: tick colour`)
    assert.doesNotMatch(box.props.className, /--ui-accent\)\s+bg-|--ui-bg-primary/, `${state}: no accent fill with a surface-coloured tick`)
  }
  const empty = SelectBox({ checked: false, onToggle() {}, label: 'Select' })
  assert.equal(empty.props.style, undefined, 'an empty box has no inline colours')
})
