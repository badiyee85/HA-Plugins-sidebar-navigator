// One animated sprite for the state of a chat (case ids S1 and so on).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { afterEach } from 'node:test'
import * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { hookSequence } from './hook-counter.mjs'
import { setEffectRunner } from './react-stub.mjs'
import { find, legacy, local, machineB } from './action-fixtures.mjs'
import { desktopOn } from './live/desktop-client.mjs'
import { loadDesktopModule } from './live/desktop-module.mjs'
import { liveBackendAvailable, startCanonicalGateway } from './live/gateway.mjs'

const { SessionRow } = nav
const session = { id: 'c1', title: 'Chat', message_count: 2 }
const live = (over = {}) => ({ status: 'idle', waiting: false, working: false, quiet: false, quietMinutes: 0, subagents: 0, background: 0, tasks: [], hotCache: false, mainRead: true, ...over })
const row = (props = {}) => SessionRow({ session, focused: false, allProjects: [], route: local, ...props })
// Draws the components inside the row too.
function draw(node, out = []) {
  if (Array.isArray(node)) node.forEach(n => draw(n, out))
  else if (node && typeof node === 'object') {
    out.push(node)
    draw(typeof node.type === 'function' ? node.type(node.props) : node.props?.children, out)
  }
  return out
}
const sprites = tree => draw(tree).filter(n => n.props?.['data-sprite'])
const spriteOf = props => sprites(row(props)).map(n => n.props['data-sprite'])[0] ?? null
const badges = tree => draw(tree).map(n => n.props?.['data-status-icon']).filter(Boolean)
const words = node => (node == null || typeof node === 'boolean' ? '' : Array.isArray(node) ? node.map(words).join('') : typeof node === 'object' ? words(node.props?.children) : String(node))
const dots = tree => draw(tree).filter(n => n.type?.name === 'SessionStatusIndicator').length
const arcs = tree => draw(tree).filter(n => String(n.props?.className).includes('arc-row')).length

afterEach(() => {
  resetRouteMocks()
  setQueryMock(null)
  nav.focusAtom.set('')
  host.state.busy.set(false)
  nav.setSessionColorOverride(session.id, null, machineB)
})

const TABLE = [
  // [what is known, open questions, the sprite]
  [live(), 0, null],
  [live({ background: 2 }), 0, null],
  [live({ hotCache: true, flame: 'tall' }), 0, null],
  [live({ working: true }), 0, 'working'],
  [live({ working: true, background: 1 }), 0, 'working'],
  [live({ working: true, quiet: true, quietMinutes: 7 }), 0, 'quiet'],
  [live({ subagents: 1 }), 0, 'helpers'],
  [live({ subagents: 3, background: 1 }), 0, 'helpers'],
  [live({ working: true, subagents: 1 }), 0, 'crew'],
  [live({ working: true, quiet: true, quietMinutes: 7, subagents: 2 }), 0, 'crew'],
  [live({ waiting: true }), 0, 'asking'],
  [live({ waiting: true, working: true, quiet: true, subagents: 2 }), 0, 'asking'],
  [live(), 1, 'asking'],
  [live({ working: true, subagents: 2 }), 1, 'asking'],
  [null, 0, null],
  [null, 2, 'asking'],
  // How the last turn ended comes after everything that happens now (last-turn.test.mjs has the events).
  [live({ lastTurn: 'stopped' }), 0, 'stopped'],
  [live({ lastTurn: 'failed' }), 0, 'failed'],
  [live({ lastTurn: 'stopped', flame: 'tall', background: 1 }), 0, 'stopped'],
  [live({ lastTurn: 'done', flame: 'tall' }), 0, 'done'],
  [live({ lastTurn: 'done', flame: 'medium' }), 0, null],
  [live({ lastTurn: 'done', flame: 'ember' }), 0, null],
  [live({ lastTurn: 'done' }), 0, null],
  ...['stopped', 'failed', 'done'].flatMap(lastTurn => [
    [live({ lastTurn, flame: 'tall', working: true }), 0, 'working'],
    [live({ lastTurn, flame: 'tall', working: true, quiet: true, quietMinutes: 7 }), 0, 'quiet'],
    [live({ lastTurn, flame: 'tall', subagents: 1 }), 0, 'helpers'],
    [live({ lastTurn, flame: 'tall', working: true, subagents: 1 }), 0, 'crew'],
    [live({ lastTurn, flame: 'tall', waiting: true }), 0, 'asking'],
    [live({ lastTurn, flame: 'tall' }), 1, 'asking']
  ])
]

test('S1 the priority table: one sprite at most, for the most urgent state', () => {
  for (const [liveStatus, asked, expected] of TABLE) {
    const found = sprites(row({ liveStatus, asked })).map(n => n.props['data-sprite'])
    assert.deepEqual(found, expected ? [expected] : [], JSON.stringify([liveStatus, asked]))
  }
})

test('S7 a state shows once: with a sprite there is no dot, no old badge, no moving border and no question mark', () => {
  for (const [liveStatus, asked, expected] of TABLE) {
    const tree = row({ liveStatus, asked })
    const label = JSON.stringify([liveStatus, asked])
    assert.equal(dots(tree), expected ? 0 : 1, label)
    assert.deepEqual(badges(tree).filter(name => !['background', 'hot-cache'].includes(name)), [], label)
    assert.equal(arcs(tree), !expected && liveStatus?.background ? 1 : 0, label)
    assert.doesNotMatch(words(tree), /❓/, label)
  }
})

test('S4 the background and hot-cache badges stay beside a sprite', () => {
  assert.deepEqual(badges(row({ liveStatus: live({ working: true, background: 2, hotCache: true, flame: 'medium' }) })), ['background', 'hot-cache'])
})

test('S5 an unknown state is never drawn: another agent or machine keeps the row as it was', () => {
  const activity = { route: local, byStoredId: { c1: live({ working: true }) } }
  assert.equal(spriteOf({ liveStatus: nav.liveStatusForRow(activity, local, 'c1') }), 'working', 'control')
  const tree = row({ route: machineB, liveStatus: nav.liveStatusForRow(activity, machineB, 'c1') })
  assert.deepEqual([sprites(tree).length, dots(tree)], [0, 1])
  nav.focusAtom.set('c1')
  host.state.busy.set(true)
  assert.equal(spriteOf({ route: machineB, focused: true }), null, 'the busy flag is for the chat in focus on its own agent')
})

test('S6 the chat in focus runs at once, before the first poll', () => {
  nav.focusAtom.set('c1')
  host.state.busy.set(true)
  assert.equal(spriteOf({ focused: true }), 'working')
  assert.equal(spriteOf({ focused: true, liveStatus: live({ waiting: true }) }), 'asking')
  assert.equal(spriteOf({ focused: true, liveStatus: live({ subagents: 1 }) }), 'crew')
  assert.equal(spriteOf({ focused: true, liveStatus: live({ lastTurn: 'stopped' }) }), 'working', 'a new turn in the chat in focus')
  assert.equal(spriteOf({ focused: false }), null)
})

test('S8 the number shows beside the sprite only when it is more than one, and the words say the rest', () => {
  const read = props => { const node = sprites(row(props))[0]; return [words(node), node.props['aria-label']] }
  assert.deepEqual(read({ liveStatus: live({ subagents: 1, tasks: [{ goal: 'Check logs' }] }) }), ['', 'Only subagents work: 1 subagent running (Check logs). The main chat waits.'])
  assert.deepEqual(read({ liveStatus: live({ subagents: 3 }) }), ['3', 'Only subagents work: 3 subagents running. The main chat waits.'])
  assert.deepEqual(read({ liveStatus: live({ working: true, quiet: true, quietMinutes: 7, subagents: 2 }) }), ['2', 'Working, with 2 subagents running. The main chat is silent for 7 min.'])
  assert.deepEqual(read({ asked: 1 }), ['', 'Needs you: 1 question in this chat waits on you (Decisions tab).'])
  assert.deepEqual(read({ asked: 2, liveStatus: live({ subagents: 4 }) }), ['2', 'Needs you: 2 questions in this chat wait on you (Decisions tab). 4 subagents running.'])
  assert.deepEqual(read({ liveStatus: live({ waiting: true }) }), ['', 'Needs you: the chat waits for your decision or answer.'])
  assert.deepEqual(read({ liveStatus: live({ working: true, quiet: true, quietMinutes: 7 }) }), ['', 'Quiet: a turn is in progress, but silent for 7 min.'])
  assert.deepEqual(read({ liveStatus: live({ working: true }) }), ['', 'Working.'])
})

// The approved drawings (set 2), copied from the source file as they are: { colours, states: { id: { ms, frames } } }.
const approved = JSON.parse(readFileSync(new URL('./fixtures/approved-sprites.json', import.meta.url), 'utf8'))
const STATES = Object.keys(approved.states)

test('L19 each sprite is the approved drawing, pixel by pixel, with a role and the words as label and title', () => {
  assert.deepEqual(Object.keys(nav.STATE_SPRITES).sort(), [...STATES].sort())
  for (const state of STATES) {
    const { ms, frames } = approved.states[state]
    const node = nav.StateSprite({ state, title: 'In words' })
    assert.deepEqual([node.props.role, node.props['aria-label'], node.props.title], ['img', 'In words', 'In words'])
    const all = draw(node)
    const [svg, ...more] = all.filter(n => n.type === 'svg')
    assert.equal(more.length, 0)
    const pictures = ms ? 4 : 1 // a still sprite is one picture
    assert.deepEqual([svg.props.viewBox, svg.props['aria-hidden']], [`0 0 ${22 * pictures} 16`, 'true'])
    assert.equal(svg.props.className === 'ha-nav-sprite', ms > 0, `${state}: only a sprite with a time for each picture moves`)
    if (ms) assert.equal(svg.props.style.animationDuration, `${4 * ms}ms`)
    const drawn = frames.slice(0, pictures).map(() => Array.from({ length: 16 }, () => Array(22).fill(null)))
    for (const { props } of all.filter(n => n.type === 'rect')) {
      assert.equal(props.height, 1)
      for (let i = 0; i < props.width; i += 1) drawn[Math.floor((props.x + i) / 22)][props.y][(props.x + i) % 22] = props.fill
    }
    const wanted = frames.slice(0, pictures).map(rows => rows.map(line => [...line].map(letter => approved.colours[letter] ?? null)))
    assert.deepEqual(drawn, wanted, state)
    assert.equal(all.some(n => n.props?.dangerouslySetInnerHTML || n.type === 'img' || n.type === 'image'), false)
  }
})

test('L18 the dim grey is visible on a dark and on a light theme (3:1, the limit for a picture)', () => {
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
  for (const page of ['#16181d', '#ffffff', '#f3f3f3']) assert.ok(contrast(nav.SPRITE_COLOURS.x, page) >= 3, `${page}: ${contrast(nav.SPRITE_COLOURS.x, page)}`)
})

test('S10 S11 the motion is one shared CSS rule: four steps, still for reduced motion, no timer', () => {
  assert.match(nav.SPRITE_CSS, /steps\(4\) infinite/)
  assert.match(nav.SPRITE_CSS, /@media \(prefers-reduced-motion: reduce\) \{[^}]*animation: none/)
  setQueryMock(() => ({ status: 'pending', data: null }))
  const styles = find(nav.NavigatorShell({}), n => n.type === 'style')
  assert.deepEqual(styles.map(n => n.props.children), [nav.SPRITE_CSS], 'once for the whole Navigator')
  assert.equal(draw(row({ liveStatus: live({ working: true }) })).some(n => n.type === 'style'), false, 'not in a row')
  const timers = [globalThis.setInterval, globalThis.setTimeout]
  globalThis.setInterval = globalThis.setTimeout = () => assert.fail('a row starts a timer')
  try {
    const hooks = TABLE.map(([liveStatus, asked]) => hookSequence(() => sprites(row({ liveStatus, asked }))))
    for (const [index, sequence] of hooks.entries()) assert.deepEqual(sequence, hookSequence(() => sprites(row({ liveStatus: TABLE[index][0], asked: TABLE[index][1] }))))
    assert.deepEqual(hookSequence(() => row({ liveStatus: null })), hookSequence(() => row({ liveStatus: live({ waiting: true }) })))
    assert.deepEqual(hookSequence(() => nav.StateSprite({ state: 'working', title: 'x' })), [], 'a sprite has no hook')
  } finally {
    [globalThis.setInterval, globalThis.setTimeout] = timers
  }
})

// ── Only what was read (cases R5 and R6) ──
const NOW = Date.now()
const warmAndStopped = () => {
  nav.recordCacheWarmth({ type: 'message.complete', session_id: 'rt', payload: { usage: { cache_warm_until: NOW / 1000 + 3500 } } })
  nav.recordLastTurn({ type: 'message.complete', session_id: 'rt', connectionId: 'local', profile: 'default', payload: { status: 'interrupted' } })
}
const poll = ({ list = 'idle', subagents = 0 } = {}) => {
  setRouteMockHandler(async method => {
    if (method === 'subagent.roster') return { sessions: subagents ? [{ session_id: 'c1', subagents, background: 0, tasks: [] }] : [] }
    if (list === 'fails') throw new Error('timed out')
    return { sessions: [{ id: 'rt', session_key: 'c1', status: list, message_count: 2 }] }
  })
  return nav.fetchLiveActivity(local, undefined, NOW)
}

test('R5 when the list of chats was not read, nothing is said about the main chat: no helpers, no flame, no last turn', async () => {
  try {
    warmAndStopped()
    const read = nav.liveStatusForRow(await poll({ subagents: 1 }), local, 'c1')
    assert.deepEqual([spriteOf({ liveStatus: read }), read.flame], ['helpers', 'tall'], 'control')
    const half = nav.liveStatusForRow(await poll({ list: 'fails', subagents: 1 }), local, 'c1')
    assert.deepEqual([spriteOf({ liveStatus: half }), half.flame, half.lastTurn], [null, null, null])
    assert.equal(half.subagents, 1, 'the number itself was read')
    nav.focusAtom.set('c1')
    host.state.busy.set(true)
    assert.equal(spriteOf({ liveStatus: half, focused: true }), 'crew', 'Desktop itself says that the main chat works')
    assert.equal(spriteOf({ liveStatus: half, focused: true, asked: 1 }), 'asking')
  } finally {
    nav.resetCacheWarmth()
    nav.resetLastTurns()
  }
})

test('R6 an answer older than 30 seconds is not shown: no sprite, no flame, no last turn, no summary', async () => {
  const handed = async (age, status) => {
    const data = { ...(await poll({ list: 'working' })), fetchedAt: Date.now() - age }
    // React Query keeps the last good answer beside the error, and while a read hangs.
    setQueryMock(options => (options.queryKey.includes('live-activity') ? { status, data, error: status === 'error' ? new Error('offline') : null } : { status: 'pending', data: null }))
    const tree = nav.NavigatorShell({})
    const list = find(tree, n => n.props && 'liveActivity' in n.props && n.type !== nav.LiveActivityBar)
    assert.ok(list.length, 'control: the lists get the live state')
    return [...new Set(list.map(n => n.props.liveActivity))].map(live => nav.liveStatusForRow(live, local, 'c1')?.status ?? null)
  }
  const view = nav.viewAtom.get()
  host.listPersistedSessions = async () => ({ sessions: [] })
  nav.viewAtom.set('all')
  try {
    warmAndStopped()
    for (const status of ['success', 'error']) {
      assert.deepEqual(await handed(29_000, status), ['working'], `29 s, ${status}`)
      assert.deepEqual(await handed(31_000, status), [null], `31 s, ${status}`)
    }
  } finally {
    delete host.listPersistedSessions
    nav.viewAtom.set(view)
    nav.resetCacheWarmth()
    nav.resetLastTurns()
  }
})

test('R6 a poll that hangs: the Navigator draws itself again when the answer is too old, with one timer', async () => {
  const data = { ...(await poll()), fetchedAt: Date.now() }
  setQueryMock(options => (options.queryKey.includes('live-activity') ? { status: 'success', data } : { status: 'pending', data: null }))
  const effects = []
  setEffectRunner((effect, deps) => { if (deps?.length === 1 && deps[0] === data.fetchedAt) effects.push(effect) })
  const real = [globalThis.setTimeout, globalThis.clearTimeout]
  const timers = []
  try {
    nav.NavigatorShell({})
    assert.equal(effects.length, 1)
    globalThis.setTimeout = (fn, ms) => { timers.push(ms); return 7 }
    globalThis.clearTimeout = id => timers.push(`clear ${id}`)
    effects[0]()()
  } finally {
    [globalThis.setTimeout, globalThis.clearTimeout] = real
    setEffectRunner(null)
  }
  assert.ok(timers[0] > 29_000 && timers[0] <= 30_100, String(timers[0]))
  assert.equal(timers[1], 'clear 7')
})

test('S9 a chat of another machine keeps its Navigator colour when a sprite takes the place of the dot', () => {
  nav.setSessionColorOverride(session.id, 'rgb(1, 2, 3)', machineB)
  const bars = props => draw(row({ route: machineB, ...props })).filter(n => n.props?.['data-session-color']).length
  assert.deepEqual([bars({}), bars({ asked: 1 })], [0, 1])
})

const sharedSkip = !liveBackendAvailable() ? 'no Hermes checkout with a working Python found'
  : await loadDesktopModule('api/canonical-protocol.ts') ? false : 'no Hermes Desktop source checkout found, or this Node cannot load it'

test('S3 a real turn that starts a subagent and ends: Hermes says idle and counts the subagent, and the row shows the helpers', { skip: sharedSkip }, async () => {
  const shared = await startCanonicalGateway({ serverHalf: false })
  try {
    setRouteMockHandler(await desktopOn(shared))
    const { id } = await shared.call('__chat__', { text: 'hello' })
    const look = async () => {
      const activity = await nav.fetchLiveActivity(legacy)
      const status = nav.liveStatusForRow(activity, legacy, id)
      return { hermes: status?.status, subagents: status?.subagents, sprite: spriteOf({ route: legacy, session: { id, title: 'x' }, liveStatus: status }) }
    }
    assert.deepEqual(await look(), { hermes: 'idle', subagents: 0, sprite: null })
    await shared.call('__start__', { session_id: id, text: 'start a helper' })
    const seen = []
    for (let i = 0; i < 400; i += 1) {
      const now = JSON.stringify(await look())
      if (seen.at(-1) !== now) seen.push(now)
      if (seen.some(s => s.includes('helpers')) && now.includes('null')) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    const all = seen.map(s => JSON.parse(s))
    console.log(`states of the real run: ${seen.join(' ')}`)
    assert.ok(all.some(s => s.hermes === 'idle' && s.subagents === 1 && s.sprite === 'helpers'), 'idle, one subagent, helpers')
    assert.deepEqual(all.at(-1), { hermes: 'idle', subagents: 0, sprite: null }, 'and nothing stays when it is over')
  } finally {
    await shared.stop()
  }
})
