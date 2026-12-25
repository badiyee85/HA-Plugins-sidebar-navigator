// The hot prompt cache as a flame with three sizes (cases L1, L2, L18).
import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { resetRouteMocks, setRouteMockHandler } from './sdk-stub.mjs'
import { find as search, legacy, local } from './action-fixtures.mjs'

// Draws the components inside the tree too.
const drawn = node => (Array.isArray(node) ? node.map(drawn) : !node || typeof node !== 'object' ? node
  : typeof node.type === 'function' ? drawn(node.type(node.props)) : { ...node, props: { ...node.props, children: drawn(node.props?.children) } })
const find = (tree, match) => search(drawn(tree), match)
const MIN = 60_000
const NOW = 1_797_340_000_000
const session = { id: 'c1', title: 'Chat', message_count: 2 }
const row = liveStatus => nav.SessionRow({ session, focused: false, allProjects: [], route: local, liveStatus })
const icons = liveStatus => nav.SessionStatusIcons({ liveStatus })
const flameIn = tree => find(tree, n => n.props?.['data-flame'])[0]
const entry = (msLeft, now = NOW) => nav.summarizeLiveActivity([{ id: 'rt-1', session_key: 'c1', status: 'idle', last_active: 1 }], [], now, local,
  { usageByStoredId: { c1: { cache_warm_until: (NOW + msLeft) / 1000 } } }).byStoredId.c1

afterEach(() => { resetRouteMocks(); nav.resetCacheWarmth() })

test('L1 three sizes by the time that is left: the limits at 50 and 10 minutes, and no flame when cold', () => {
  const table = [
    [60 * MIN, 'tall'], [50 * MIN + 1000, 'tall'], [50 * MIN, 'medium'], [50 * MIN - 1000, 'medium'],
    [10 * MIN + 1000, 'medium'], [10 * MIN, 'medium'], [10 * MIN - 1000, 'ember'], [5 * MIN, 'ember'], [1000, 'ember'],
    [0, null], [-MIN, null]
  ]
  for (const [left, size] of table) {
    const status = entry(left)
    assert.equal(status.flame ?? null, size, `${left / MIN} min`)
    assert.equal(flameIn(icons(status))?.props['data-flame'] ?? null, size, `${left / MIN} min on the row`)
    assert.equal(status.hotCache, size !== null)
  }
})

test('L2 the flame gets smaller with the poll, with no new event and no timer', async () => {
  setRouteMockHandler(async method => (method === 'session.active_list'
    ? { sessions: [{ id: 'rt-1', session_key: 'c1', status: 'idle', last_active: 1 }] } : { sessions: [] }))
  nav.recordCacheWarmth({ type: 'message.complete', session_id: 'rt-1', payload: { usage: { cache_warm_until: (NOW + 60 * MIN) / 1000 } } })
  const at = async minutes => (await nav.fetchLiveActivity(legacy, undefined, NOW + minutes * MIN)).byStoredId.c1
  const seen = []
  for (const minutes of [0, 9, 10, 50, 51, 59, 60]) seen.push((await at(minutes)).flame ?? null)
  assert.deepEqual(seen, ['tall', 'tall', 'medium', 'medium', 'ember', 'ember', null])
  const timers = [globalThis.setInterval, globalThis.setTimeout]
  globalThis.setInterval = globalThis.setTimeout = () => assert.fail('a flame starts a timer')
  try {
    icons(entry(60 * MIN))
  } finally {
    [globalThis.setInterval, globalThis.setTimeout] = timers
  }
})

test('the words: the label and the title keep the minutes and say what the size means', () => {
  const said = left => { const { role, title, 'aria-label': label } = flameIn(icons(entry(left))).props; assert.deepEqual([role, label], ['img', title]); return title }
  assert.equal(said(55 * MIN), 'Hot prompt cache: ~55m left. Much time: answer at any time.')
  assert.equal(said(30 * MIN), 'Hot prompt cache: ~30m left. Less time: answer soon.')
  assert.equal(said(3 * MIN), 'Hot prompt cache: ~3m left. Almost cold: last chance.')
})

test('the flame is on the right of the row, directly before the zap, and the old green badge is gone', () => {
  const button = search(row(entry(55 * MIN)), n => n.type === 'button')[0]
  const parts = button.props.children.filter(Boolean).map(n => n.type?.name || n.props?.className)
  assert.equal(parts.indexOf('YoloButton'), parts.indexOf('SessionStatusIcons') + 1)
  const tree = icons({ ...entry(55 * MIN), background: 2 })
  assert.deepEqual(find(tree, n => n.props?.['data-status-icon']).map(n => n.props['data-status-icon']), ['background', 'hot-cache'])
  assert.equal(find(tree, n => n.type === 'Codicon' && n.props.name === 'flame').length, 0)
  assert.doesNotMatch(JSON.stringify(drawn(tree)), /--ui-green/)
})

// The larger drawings: 16 lines, two pictures of 14 columns.
const COLOURS = { r: '#ff5a2b', o: '#ff9a1f', y: '#ffe14d' }
const DRAWN = {
  tall: [220, ['      r       |     rr       |     rr    r  |  r  rrr  rr  |  r rrorr r   |  rrrroorrr   | rrroooooorr  | rroooooooorr |rrooooyyooorr |rrooyyyyyoorr |rooyyyyyyyoor |rooyyyyyyyoor |rooyyyyyyyoor | rooyyyyyoor  |  rrooooorr   |   rrrrrrr    ',
    '      r       |      rr      | r    rr      | rr  rrr  r   |  r rrorr r   |  rrroorrrr   | rrroooooorr  | rroooooooorr |rrooooyyooorr |rrooyyyyyoorr |rooyyyyyyyoor |rooyyyyyyyoor |rooyyyyyyyoor | rooyyyyyoor  |  rrooooorr   |   rrrrrrr    ']],
  medium: [320, ['              |              |              |              |      r       |     rr  r    |    rrr rr    |   rrorrrr    |  rrooorrrr   |  rooooooorr  | rrooyyyoorr  | rooyyyyyoor  | rooyyyyyoor  | rrooyyyoorr  |  rroooooorr  |   rrrrrrr    ',
    '              |              |              |              |      r       |   r  rr      |   rr rrr     |   rrrrorr    |  rrrrooorr   |  rooooooorr  | rrooyyyoorr  | rooyyyyyoor  | rooyyyyyoor  | rrooyyyoorr  |  rroooooorr  |   rrrrrrr    ']],
  ember: [520, ['              |              |              |              |              |              |              |      r       |     rr       |    rrrr      |   rrorrr     |  rrooooorr   |  rooyyyoor   |  rooyyyoor   |  rroooorr    |   rrrrrr     ',
    '              |              |              |              |              |              |              |      r       |      rr      |     rrrr     |   rrorrr     |  rrooooorr   |  rooyyyoor   |  rooyyyoor   |  rroooorr    |   rrrrrr     ']]
}

test('L18 the three drawings are the approved ones, the smaller the slower, and still with reduced motion', () => {
  for (const [size, [ms, pictures]] of Object.entries(DRAWN)) {
    const node = nav.CacheFlame({ size, minutes: 1 })
    const [svg] = find(node, n => n.type === 'svg')
    assert.deepEqual([svg.props.viewBox, svg.props['aria-hidden'], svg.props.className], ['0 0 28 16', 'true', 'ha-nav-flame'])
    assert.equal(svg.props.style.animationDuration, `${2 * ms}ms`, size)
    const pixels = pictures.map(() => Array.from({ length: 16 }, () => Array(14).fill(null)))
    for (const { props } of find(node, n => n.type === 'rect')) {
      for (let i = 0; i < props.width; i += 1) pixels[Math.floor((props.x + i) / 14)][props.y][(props.x + i) % 14] = props.fill
    }
    const wanted = pictures.map(text => { const lines = text.split('|'); return lines.map(line => Array.from({ length: 14 }, (_, x) => COLOURS[line[x]] ?? null)) })
    assert.deepEqual(pixels, wanted, size)
  }
  assert.match(nav.SPRITE_CSS, /\.ha-nav-flame \{ animation: ha-nav-sprite 1s steps\(2\) infinite \}/)
  assert.match(nav.SPRITE_CSS, /@media \(prefers-reduced-motion: reduce\) \{[^}]*\.ha-nav-flame[^}]*animation: none/)
})
