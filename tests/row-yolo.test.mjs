// The zap on a chat row: YOLO (no approval prompts) for that one chat, with one click.
// Case ids are Y1 and so on. The gateway here is a stand-in; the
// real ones are in row-yolo-live.test.mjs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test, { beforeEach } from 'node:test'
import plugin, * as nav from '../desktop-plugin/desktop/plugin.js'
import { host, resetRouteMocks, setQueryMock, setRouteMockHandler } from './sdk-stub.mjs'
import { hookSequence, storeReadsWithoutStore } from './hook-counter.mjs'
import { find, legacy, local, machineB, menuItem, settle } from './action-fixtures.mjs'

const { SessionRow } = nav
const chat = (id = 'c1', extra = {}) => ({ id, title: `Chat ${id}`, message_count: 2, ...extra })
const component = (session, route = local) => find(SessionRow({ session, focused: false, allProjects: [], route }), n => n.type === nav.YoloButton && Boolean(n.type))[0]
const zap = (session, route = local) => { const node = component(session, route); return node.type(node.props) }
const look = (session, route) => zap(session, route).props['data-yolo']
const event = (over = {}) => ({ stopPropagation() { this.stopped = true }, preventDefault() { this.prevented = true }, ...over })
const click = async (session, route) => { const e = event(); zap(session, route).props.onClick(e); await settle(); return e }

// `live`: open chats as { stored id: runtime id }. `yolo`: the flags by runtime id. As the real ones: a `shared`
// gateway can be asked for the flag and sends no event; a standalone one cannot, and sends an event for an open chat.
// `old`: a Hermes that does not refuse a dead id (0.21.1 to 0.21.4).
// `mode`: approvals.mode. `process`: Hermes itself was started with --yolo.
// `silent`: a Hermes that does not say whose chat is open (`old` does not either).
// `elsewhere`: chats with the same stored id that are open in another profile of this gateway: the list names them,
// and a resume does not return them.
function gateway({ live = {}, elsewhere = {}, answer, resume, shared = false, mode = 'manual', process = false, old = false, silent = old } = {}) {
  const runtimes = new Map(Object.entries(live).map(([key, id]) => [id, key]))
  const state = { sent: [], asked: [], routes: [], yolo: new Map(), errors: [], notes: [], mode }
  const opened = new Set(runtimes.keys())
  for (const [key, id] of Object.entries(elsewhere)) runtimes.set(id, key)
  host.notifyError = (error, title) => state.errors.push(`${title}: ${error.message}`)
  host.notify = note => state.notes.push(note)
  setRouteMockHandler(async (method, params, extra) => {
    // The question if Hermes refuses a dead id: it only reads.
    if (method === 'config.set' && params.key === 'fast') {
      state.sent.push(['guard?', params])
      assert.equal(params.value, 'status')
      assert.ok(params.session_id && !runtimes.has(params.session_id))
      if (old) return { key: 'fast', value: 'normal' }
      throw new Error('session not found')
    }
    // Whose chat is open? Not in `sent`, but in `asked`.
    const whose = { 'session.archive': !params.session_id, 'config.get': params.key === 'profile', 'session.status': true }[method]
    if (whose) {
      state.asked.push(method)
      if (method === 'session.archive') throw new Error(silent ? 'unknown method: session.archive' : 'session_id required')
      if (method === 'config.get') return { display: '~/.hermes' }
      return { output: `Hermes TUI Status\n\nSession ID: x\nPath: ~/.hermes${opened.has(params.session_id) || silent ? '' : '/profiles/other'}` }
    }
    state.sent.push([method, params])
    state.routes.push(extra?.route ? `${extra.route.connectionId}/${extra.route.profile}` : 'window')
    if (method === 'session.active_list') {
      return { sessions: [...runtimes].map(([id, key]) => ({ id, session_key: key, status: 'idle', started_at: 5, last_active: 5 })) }
    }
    if (method === 'session.resume') {
      if (resume) return resume(params)
      const known = [...opened].find(id => runtimes.get(id) === params.session_id)
      if (known) return { session_id: known }
      runtimes.set(`rt-${params.session_id}`, params.session_id)
      return { session_id: `rt-${params.session_id}` }
    }
    if (method === 'session.close') return { closed: runtimes.delete(params.session_id) }
    if (method === 'config.set') {
      if (answer) return answer(params, state)
      if (!runtimes.has(params.session_id)) throw new Error('session not found')
      state.yolo.set(params.session_id, params.value === '1')
      if (!shared && opened.has(params.session_id)) {
        nav.recordSessionYolo(info(runtimes.get(params.session_id), { yolo: params.value === '1' || process || state.mode === 'off', approval_mode: state.mode }))
      }
      return { key: 'yolo', value: params.value, scope: 'session' }
    }
    if (method === 'config.get') {
      if (params.key === 'approvals.mode') return { value: state.mode }
      if (!shared) throw new Error(`unknown config key: ${params.key}`)
      return { key: 'yolo', value: state.yolo.get(params.session_id) ? '1' : '0', scope: 'session' }
    }
    return {}
  })
  state.methods = () => state.sent.map(([method]) => method)
  state.writes = () => state.sent.filter(([method]) => method === 'config.set').map(([, params]) => params)
  return state
}
const info = (id, payload, over = {}) => ({ type: 'session.info', session_id: `rt-${id}`, payload: { stored_session_id: id, profile_name: 'default', approval_mode: 'manual', ...payload }, ...over })

beforeEach(() => {
  resetRouteMocks()
  setQueryMock(null)
  nav.resetYolo?.()
  nav.selectionAtom.set({ active: false, routeKey: '', ids: [] })
  delete host.retainProfile
  delete host.lastOpenedSession
  host.state.connectionId.set('local')
  host.state.profile.set('default')
})

test('Y1 a chat row has one zap on the title line, after the status icons', () => {
  const row = find(SessionRow({ session: chat(), focused: false, allProjects: [], route: local }), n => n.type === 'button')[0]
  const line = row.props.children.filter(Boolean)
  const at = line.findIndex(n => n.type?.name === 'YoloButton')
  assert.ok(at > 0, 'the row shows a zap')
  assert.equal(line[at - 1].type, nav.SessionStatusIcons)
  assert.equal(line.filter(n => n.type?.name === 'YoloButton').length, 1)
  const drawn = zap(chat())
  assert.equal(drawn.props.role, 'button')
  assert.deepEqual(find(drawn, n => n.type === 'Codicon').map(n => n.props.name), ['zap'])
})

test('Y1 All agents, Projects and Timeline all draw their chats with that row', () => {
  const session = chat()
  const inTree = (node, out = []) => {
    if (Array.isArray(node)) node.forEach(n => inTree(n, out))
    else if (node && typeof node === 'object') { out.push(node); inTree(node.props?.children, out) }
    return out
  }
  setQueryMock(options => ({ status: 'success', data: options.queryKey.includes('all-recent') ? { rows: [{ session, route: local }] } : { sessions: [session], projects: [] } }))
  const project = { id: 'p', label: 'P', path: '/p', sessionCount: 1, previewSessions: [session] }
  const views = {
    'All agents': nav.AllRecentBrowser({ routes: [local] }),
    Timeline: nav.SessionBrowser({ route: local }),
    Projects: nav.ProjectCard({ project, allProjects: [project], currentId: '', filterQuery: '', route: local })
  }
  for (const [name, tree] of Object.entries(views)) {
    const rows = inTree(tree).filter(n => n.type === SessionRow)
    assert.equal(rows.length, 1, name)
    assert.ok(inTree(SessionRow(rows[0].props)).some(n => n.type?.name === 'YoloButton'), name)
  }
})

test('Y2 Y7 one click turns it on, one click turns it off: explicit values, the runtime id, no scope', async () => {
  const gw = gateway({ live: { c1: 'rt-open' } })
  await click(chat())
  assert.equal(look(chat()), 'on')
  await click(chat())
  assert.equal(look(chat()), 'off')
  assert.deepEqual(gw.writes(), [
    { key: 'yolo', session_id: 'rt-open', value: '1' },
    { key: 'yolo', session_id: 'rt-open', value: '0' }
  ])
  assert.deepEqual(gw.methods(), ['session.active_list', 'guard?', 'config.set', 'session.active_list', 'guard?', 'config.set', 'config.get', 'config.get'], 'an open chat is not opened again and not closed; OFF is read')
  assert.deepEqual(gw.errors, [])
})

test('Y3 a closed chat is opened for the change and closed again', async () => {
  const gw = gateway()
  await click(chat())
  assert.deepEqual(gw.methods(), ['session.active_list', 'session.resume', 'guard?', 'config.set', 'session.active_list', 'session.close'])
  assert.deepEqual(gw.writes(), [{ key: 'yolo', session_id: 'rt-c1', value: '1' }])
  assert.equal(look(chat()), 'on')
  assert.equal(look(chat('c2')), 'unknown', 'no other chat changes its look')
})

test('Y5 safety: no request ever has a scope', async () => {
  const gw = gateway({ live: { c1: 'rt-open' } })
  for (let i = 0; i < 4; i += 1) await click(chat())
  await click(chat('closed'))
  assert.equal(gw.writes().length, 5)
  for (const [method, params] of gw.sent) assert.equal('scope' in params, false, method)
  assert.throws(() => nav.yoloParams('rt-1', 'global'))
})

test('Y6 safety: without a runtime id nothing is written', async () => {
  for (const session_id of ['', '   ', undefined, null, 0, {}]) {
    const gw = gateway({ resume: () => ({ session_id }) })
    await click(chat())
    assert.deepEqual(gw.writes(), [], JSON.stringify(session_id))
    assert.equal(gw.errors.length, 1, 'and the user sees it')
    assert.equal(look(chat()), 'unknown')
    assert.throws(() => nav.yoloParams(session_id, true), /nothing was changed/i)
  }
})

test('Y6 safety: a row without a chat id sends nothing', async () => {
  const gw = gateway()
  for (const id of ['', '  ', undefined]) {
    await click(chat(id, { id }))
    await assert.rejects(nav.setSessionYolo({ id }, local, true))
  }
  assert.deepEqual(gw.sent, [])
})

test('Y7 safety: the value is a plain on or off, never a toggle', () => {
  assert.equal(nav.yoloParams('rt-1', true).value, '1')
  assert.equal(nav.yoloParams('rt-1', false).value, '0')
  for (const value of [undefined, null, '', 'toggle', '1', 1]) assert.throws(() => nav.yoloParams('rt-1', value), String(value))
})

test('Y8 safety: a stale id shows the error of Hermes and is not tried again', async () => {
  const gw = gateway({ live: { c1: 'rt-gone' }, answer: () => { throw new Error('session not found') } })
  await click(chat())
  assert.equal(gw.writes().length, 1)
  assert.deepEqual(gw.errors, ['YOLO was not changed for this chat: session not found'])
  assert.equal(look(chat()), 'unknown')
})

test('Y8 an answer that does not confirm the change is an error', async () => {
  for (const reply of [undefined, {}, { value: 'on' }, { key: 'yolo', value: '1', scope: 'global' }]) {
    const gw = gateway({ live: { c1: 'rt' }, answer: () => reply })
    await click(chat())
    assert.equal(gw.errors.length, 1, JSON.stringify(reply))
    assert.equal(look(chat()), 'unknown')
  }
})

test('Y9 every call for a chat of another agent goes to that agent, and its flag stays there', async () => {
  const gw = gateway()
  host.profileRoutes = async () => [local, machineB]
  try {
    await click(chat(), machineB)
  } finally {
    delete host.profileRoutes
  }
  assert.deepEqual([...new Set(gw.routes)], ['machine-b/work'])
  assert.equal(gw.writes().length, 1)
  assert.equal(look(chat(), machineB), 'on')
  assert.equal(look(chat(), local), 'unknown', 'the same id on another machine')
})

test('Y11 a state that nobody read looks different from ON and from OFF', async () => {
  gateway({ live: { c1: 'rt', c2: 'rt2' } })
  nav.recordSessionYolo(info('c1', { yolo: true }))
  await click(chat('c2'))
  await click(chat('c2'))
  const [on, off, unknown] = ['c1', 'c2', 'c3'].map(id => zap(chat(id)).props)
  assert.deepEqual([on, off, unknown].map(p => p['aria-pressed']), [true, false, 'mixed'])
  assert.deepEqual([on, off, unknown].map(p => p['data-yolo']), ['on', 'off', 'unknown'])
  assert.equal(new Set([on, off, unknown].map(p => JSON.stringify(p.style))).size, 3)
  assert.equal(new Set([on, off, unknown].map(p => p.title)).size, 3)
  assert.ok(on.style.backgroundColor && !off.style.backgroundColor, 'only ON is filled')
  assert.match(unknown.title, /not read/)
})

test('Y11 the colours are theme variables only', () => {
  const styles = JSON.stringify(nav.YOLO_LOOKS)
  assert.match(styles, /var\(--ui-/)
  assert.doesNotMatch(styles, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/i)
  assert.doesNotMatch(styles, /"(color|backgroundColor)":"(?!var\(|color-mix\()/)
})

test('Y12 the session events of Hermes set the state, for that agent and chat only', () => {
  nav.recordSessionYolo(info('c1', { yolo: true }))
  assert.equal(look(chat()), 'on')
  assert.equal(look(chat(), legacy), 'on', 'the legacy route is the same window machine')
  assert.equal(look(chat(), machineB), 'unknown')
  nav.recordSessionYolo(info('c1', { yolo: false }))
  assert.equal(look(chat()), 'unknown', 'an event is no proof that Hermes asks (R2b, R2f)')
  nav.recordSessionYolo(info('c1', { yolo: true, profile_name: 'work' }, { connectionId: 'machine-b' }))
  assert.equal(look(chat()), 'unknown')
  assert.equal(look(chat(), machineB), 'on')
})

test('Y12 an event that does not say it, or does not say whose it is, changes nothing', () => {
  nav.recordSessionYolo(info('c1', { yolo: true }))
  for (const bad of [null, {}, { payload: null }, info('c1', { yolo: undefined }), info('c1', { yolo: 'false' }), info('c1', { yolo: 0 }), info('c1', { yolo: false, profile_name: '' })]) {
    nav.recordSessionYolo(bad)
    assert.equal(look(chat()), 'on')
  }
  // No machine tag means Desktop's first connection. When the window shows another one, it is not known whose it is.
  host.state.connectionId.set('machine-b')
  nav.recordSessionYolo(info('c1', { yolo: true, profile_name: 'work' }))
  assert.equal(look(chat(), machineB), 'unknown')
})

test('Y12 the plugin listens to session.info', () => {
  const heard = {}
  plugin.register({ register() {}, onEvent: (type, fn) => { heard[type] = fn } })
  heard['session.info'](info('c1', { yolo: true }))
  assert.equal(look(chat()), 'on')
})

test('Y13 approvals off for the whole agent: every row of that agent is lit and disabled, and says why', async () => {
  const gw = gateway({ live: { c1: 'rt' } })
  nav.recordSessionYolo(info('other', { yolo: true, approval_mode: 'off' }))
  assert.equal(look(chat()), 'agent')
  assert.equal(zap(chat()).props['aria-disabled'], true)
  assert.match(zap(chat()).props.title, /whole agent/)
  const e = await click(chat())
  assert.equal(e.stopped, true)
  assert.deepEqual(gw.sent, [])
  assert.equal(look(chat(), machineB), 'unknown', 'another agent is not touched')
  nav.recordSessionYolo(info('other', { yolo: false, approval_mode: 'manual' }))
  assert.equal(look(chat()), 'unknown', 'the event told nothing about this chat')
})

test('Y14 OFF without effect (Hermes runs with --yolo): the zap stays lit and says so', async () => {
  const gw = gateway({
    live: { c1: 'rt' },
    // The standalone gateway sends the event before its answer.
    answer: ({ value }) => { nav.recordSessionYolo(info('c1', { yolo: true })); return { key: 'yolo', value, scope: 'session' } }
  })
  nav.recordSessionYolo(info('c1', { yolo: true }))
  await click(chat())
  assert.equal(gw.writes()[0].value, '0')
  assert.equal(look(chat()), 'on')
  assert.match(gw.notes[0].message, /still/)
})

// ── OFF only after a fresh read (cases R2a to R2f) ──
const later = async (ms, run) => { const real = Date.now; Date.now = () => real() + ms; try { return await run() } finally { Date.now = real } }

test('R2a OFF is what Hermes said at that moment: after 10 seconds it is not read, whatever happened there', async () => {
  for (const shared of [true, false]) {
    nav.resetYolo()
    const gw = gateway({ live: { c1: 'rt' }, shared })
    await click(chat())
    await click(chat())
    assert.equal(look(chat()), 'off', 'control: read now')
    gw.yolo.set('rt', true) // another client, and no event
    assert.equal(await later(9_000, () => look(chat())), 'off')
    assert.equal(await later(10_100, () => look(chat())), 'unknown')
  }
})

test('R2a the row is drawn again when the 10 seconds are over, with one timer for the click', async () => {
  gateway({ live: { c1: 'rt' }, shared: true })
  const real = globalThis.setTimeout
  const timers = []
  globalThis.setTimeout = (fn, ms, ...rest) => { if (ms >= 5000) { timers.push(ms); return {} } return real(fn, ms, ...rest) }
  try {
    await click(chat())
    assert.deepEqual(timers, [])
    await click(chat())
    assert.equal(timers.length, 1)
    assert.ok(timers[0] > 9_000 && timers[0] <= 10_050, String(timers[0]))
  } finally {
    globalThis.setTimeout = real
  }
})

test('R2a another client turned it on before the read: the zap says ON', async () => {
  gateway({ live: { c1: 'rt' }, shared: true, answer: ({ value }, state) => { state.yolo.set('rt', true); return { value } } })
  nav.recordSessionYolo(info('c1', { yolo: true }))
  await click(chat())
  assert.equal(look(chat()), 'on')
})

// Runs `act` when the first request of that kind was answered, before the click goes on.
const after = async (match, act, run) => {
  const inner = host.requestProfile
  let done = false
  host.requestProfile = async (route, method, params) => {
    const answer = await inner(route, method, params).catch(error => ({ error }))
    if (!done && match(method, params)) { done = true; act() }
    if (answer?.error) throw answer.error
    return answer
  }
  try { return await run() } finally { host.requestProfile = inner }
}

test('P4 Hermes says ON after the read and before the click ends: the zap says ON, not OFF', async () => {
  const moments = {
    'during the read of the mode': [{ live: { c1: 'rt' }, shared: true }, (method, params) => params.key === 'approvals.mode'],
    'during the close of the chat': [{ shared: true }, method => method === 'session.close'],
    'on a standalone gateway': [{ live: { c1: 'rt' } }, (method, params) => params.key === 'approvals.mode']
  }
  for (const [name, [options, match]] of Object.entries(moments)) {
    nav.resetYolo()
    const gw = gateway(options)
    nav.recordSessionYolo(info('c1', { yolo: true }))
    await after(match, () => nav.recordSessionYolo(info('c1', { yolo: true })), () => click(chat()))
    assert.equal(look(chat()), 'on', name)
    assert.match(gw.notes.at(-1).message, /another window turned YOLO on/, name)
  }
})

test('P5 the 10 seconds start at the read, not at the end of the click', async () => {
  const real = [Date.now, globalThis.setTimeout]
  // The read of the mode, or the close of the chat, takes that long.
  for (const [slow, seconds, expected] of [['session.close', 60, 'unknown'], ['config.get', 60, 'unknown'], ['session.close', 4, 'off']]) {
    let late = 0
    const timers = []
    Date.now = () => real[0]() + late
    globalThis.setTimeout = (fn, ms, ...rest) => { if (ms >= 1000) { timers.push(ms); return {} } return real[1](fn, ms, ...rest) }
    try {
      nav.resetYolo()
      gateway({ shared: true })
      nav.recordSessionYolo(info('c1', { yolo: true }))
      await after(method => method === slow, () => { late = seconds * 1000 }, () => click(chat()))
      assert.equal(look(chat()), expected, `${slow} takes ${seconds} s`)
      if (expected === 'off') {
        assert.ok(timers.length === 1 && timers[0] > 5_000 && timers[0] <= 6_050, `only the rest of the time: ${timers}`)
        late += 6_100
        assert.equal(look(chat()), 'unknown')
      }
    } finally {
      [Date.now, globalThis.setTimeout] = real
    }
  }
})

test('P4 an ON from before the read is old: the read wins', async () => {
  gateway({ live: { c1: 'rt' }, shared: true })
  nav.recordSessionYolo(info('c1', { yolo: true }))
  // The resume of a chat that is ON gives such an event.
  await after(method => method === 'session.resume', () => nav.recordSessionYolo(info('c1', { yolo: true })), () => click(chat()))
  assert.equal(look(chat()), 'off')
})

test('R2b an event with yolo false never says OFF, and it ends a known ON', async () => {
  gateway({ live: { c1: 'rt' }, shared: true })
  await click(chat())
  assert.equal(look(chat()), 'on')
  nav.recordSessionYolo(info('c1', { yolo: false }))
  assert.equal(look(chat()), 'unknown')
})

test('R2c approvals are off for the whole agent, and nobody knew: OFF for the chat shows that', async () => {
  for (const [live, shared] of [[{}, false], [{ c1: 'rt' }, false], [{ c1: 'rt' }, true]]) {
    nav.resetYolo()
    const gw = gateway({ live, shared, mode: 'off' })
    await nav.setSessionYolo(chat(), local, false)
    assert.equal(look(chat()), 'agent')
    nav.resetYolo()
    nav.recordSessionYolo(info('c1', { yolo: true, approval_mode: undefined }))
    await click(chat())
    assert.equal(look(chat()), 'agent')
    assert.match(gw.notes.at(-1).message, /whole agent/)
  }
})

test('R2d what cannot be read is not read: a closed chat on a standalone gateway, and a read that fails', async () => {
  const gw = gateway({ process: true })
  await click(chat())
  await click(chat())
  assert.equal(look(chat()), 'unknown')
  assert.match(gw.notes.at(-1).message, /cannot read/)
  assert.deepEqual(gw.errors, [])

  for (const fails of ['approvals.mode', 'yolo']) {
    nav.resetYolo()
    const state = gateway({ live: { c1: 'rt' }, shared: true })
    const inner = host.requestProfile
    host.requestProfile = async (route, method, params) => { if (method === 'config.get' && params.key === fails) throw new Error('timed out'); return inner(route, method, params) }
    try {
      nav.recordSessionYolo(info('c1', { yolo: true }))
      await click(chat())
    } finally {
      host.requestProfile = inner
    }
    assert.equal(look(chat()), 'unknown', `${fails} failed`)
    assert.deepEqual(state.errors, [], 'the change itself was made')
  }
})

test('R2e Refresh and a new connection forget every state', async () => {
  const states = () => ['c1', 'c2'].map(id => look(chat(id)))
  const know = () => { nav.resetYolo(); nav.recordSessionYolo(info('c1', { yolo: true })); assert.deepEqual(states(), ['on', 'unknown']) }
  const agentOff = () => { nav.resetYolo(); nav.recordSessionYolo(info('c2', { yolo: true, approval_mode: 'off' })); assert.deepEqual(states(), ['agent', 'agent']) }
  host.listPersistedSessions = async () => ({ sessions: [] })
  const heard = {}
  plugin.register({ register() {}, onEvent: (type, fn) => { (heard[type] ??= []).push(fn) } })
  nav.viewAtom.set('all')
  try {
    const walk = (node, out = []) => { if (Array.isArray(node)) node.forEach(n => walk(n, out)); else if (node && typeof node === 'object') { out.push(node); walk(node.props?.children, out) } return out }
    const refresh = () => walk(nav.NavigatorShell({})).find(n => typeof n.props?.onClick === 'function' && n.props?.children?.props?.icon === 'RefreshCw').props.onClick({ stopPropagation() {} })
    const reconnect = tag => (heard['gateway.ready'] || []).forEach(fn => fn({ type: 'gateway.ready', ...tag }))
    for (const [name, act] of Object.entries({ refresh, 'the first connection': () => reconnect({}), 'this machine': () => reconnect({ connectionId: 'local' }) })) {
      for (const before of [know, agentOff]) { before(); act(); assert.deepEqual(states(), ['unknown', 'unknown'], name) }
    }
    know()
    reconnect({ connectionId: 'machine-b' })
    assert.deepEqual(states(), ['on', 'unknown'], 'another machine')
  } finally {
    delete host.listPersistedSessions
  }
})

test('R2f one gateway, two profiles: the event of one profile does not make the other one OFF', () => {
  nav.recordSessionYolo(info('w2', { yolo: true, approval_mode: 'off', profile_name: 'work' }, { connectionId: 'machine-b' }))
  assert.equal(look(chat('w2'), machineB), 'agent')
  // Hermes sends this for the chat of `work` with the mode of `default`.
  nav.recordSessionYolo(info('w2', { yolo: false, approval_mode: 'manual', profile_name: 'work' }, { connectionId: 'machine-b' }))
  assert.equal(look(chat('w2'), machineB), 'unknown')
})

test('R1 the same chat id is open in another profile of one gateway: nothing is written, and the user sees why', async () => {
  const gw = gateway({ elsewhere: { c1: 'rt-of-default' } })
  await click(chat())
  assert.deepEqual(gw.writes(), [])
  assert.match(gw.errors.join(), /open in another profile/)
  assert.equal(look(chat()), 'unknown')
  assert.deepEqual([gw.methods(), gw.asked], [['session.active_list'], ['session.archive', 'config.get', 'session.status']], 'nothing is opened and nothing is closed')

  const both = gateway({ live: { c1: 'rt-mine' }, elsewhere: { c1: 'rt-of-default' } })
  await click(chat())
  assert.deepEqual([both.writes(), both.methods()], [[], ['session.active_list']], 'both are open: Hermes keeps one live flag for the two')
  assert.match(both.errors.join(), /open in another profile/)
})

test('P1 a Hermes that does not say whose chat is open: a refused click always closes the chat that it opened, also when that id is in focus or was used', async () => {
  for (const [name, prepare] of Object.entries({ focus: () => host.state.focusedStoredSessionId.set('c1'), used: () => {} })) {
    const gw = gateway({ elsewhere: { c1: 'rt-of-default' }, silent: true })
    prepare()
    if (name === 'used') {
      const inner = host.requestProfile
      host.requestProfile = async (route, method, params) => {
        const answer = await inner(route, method, params)
        return method === 'session.active_list' ? { sessions: answer.sessions.map(row => ({ ...row, last_active: 9 })) } : answer
      }
      try { await click(chat()) } finally { host.requestProfile = inner }
    } else {
      try { await click(chat()) } finally { host.state.focusedStoredSessionId.set('') }
    }
    assert.deepEqual(gw.methods(), ['session.active_list', 'session.resume', 'session.close'], `${name}: closed at once, with no other request before it`)
    assert.equal(gw.sent.at(-1)[1].session_id, 'rt-c1', 'and never the chat of the other profile')
    assert.match(gw.errors.join(), /open in another profile.*Nothing was changed/)
  }
})

test('P1 when that close fails, the message does not say that nothing was changed', async () => {
  const gw = gateway({ elsewhere: { c1: 'rt-of-default' }, silent: true })
  const inner = host.requestProfile
  host.requestProfile = async (route, method, params) => { if (method === 'session.close') throw new Error('timed out'); return inner(route, method, params) }
  try { await click(chat()) } finally { host.requestProfile = inner }
  assert.deepEqual(gw.writes(), [])
  assert.match(gw.errors.join(), /open in another profile.*could not close.*without asking.*Close both chats/)
  assert.doesNotMatch(gw.errors.join(), /Nothing was changed/)
})

test('R1 a shared gateway lists the chats of one profile only, under their own id: no resume', async () => {
  const gw = gateway({ live: { c1: 'c1' }, shared: true })
  await click(chat())
  assert.deepEqual(gw.methods(), ['session.active_list', 'config.set'])
  assert.equal(look(chat()), 'on')
})

test('R3 a Hermes that does not refuse a dead id: nothing is written, and the zap of that agent is disabled with the reason', async () => {
  for (const live of [{ c1: 'rt' }, {}]) {
    nav.resetYolo()
    const gw = gateway({ live, old: true })
    await click(chat())
    assert.deepEqual(gw.writes(), [])
    assert.match(gw.errors.join(), /0\.21\.5/)
    for (const id of ['c1', 'c2']) {
      const { props } = zap(chat(id))
      assert.deepEqual([props['aria-disabled'], props['data-yolo']], [true, 'unknown'])
      assert.match(props.title, /0\.21\.5/)
    }
    assert.equal(zap(chat(), machineB).props['aria-disabled'], undefined, 'another agent')
    const before = gw.sent.length
    await click(chat())
    assert.equal(gw.sent.length, before, 'a disabled zap sends nothing')
  }
  // After an update Hermes starts again, and the connection is new.
  const heard = {}
  plugin.register({ register() {}, onEvent: (type, fn) => { heard[type] = fn } })
  heard['gateway.ready']({ type: 'gateway.ready' })
  const updated = gateway()
  await click(chat())
  assert.deepEqual([updated.writes().length, look(chat())], [1, 'on'])
})

test('R3 when the question itself fails, nothing is written and nothing is said about the version', async () => {
  const gw = gateway({ live: { c1: 'rt' } })
  const inner = host.requestProfile
  host.requestProfile = async (route, method, params) => { if (params.key === 'fast') throw new Error('timed out'); return inner(route, method, params) }
  try {
    await click(chat())
  } finally {
    host.requestProfile = inner
  }
  assert.deepEqual([gw.writes(), gw.errors], [[], ['YOLO was not changed for this chat: timed out']])
  assert.equal(zap(chat()).props['aria-disabled'], undefined)
})

test('Y15 a second click before the answer sends nothing, in each row of that chat', async () => {
  let release
  const gw = gateway({ live: { c1: 'rt' }, answer: ({ value }) => new Promise(resolve => { release = () => resolve({ value }) }) })
  const drawn = zap(chat())
  drawn.props.onClick(event())
  drawn.props.onClick(event()) // a double click comes before the row is drawn again
  await settle()
  assert.equal(zap(chat()).props['aria-busy'], true)
  await click(chat())
  assert.equal(gw.writes().length, 1)
  release()
  await settle()
  assert.equal(zap(chat()).props['aria-busy'], undefined)
  assert.equal(look(chat()), 'on')
})

test('Y16 a failure after the request forgets the state; a failure before it keeps the state', async () => {
  gateway({ live: { c1: 'rt' }, answer: () => { throw new Error('timed out') } })
  nav.recordSessionYolo(info('c1', { yolo: true }))
  await click(chat())
  assert.equal(look(chat()), 'unknown', 'Hermes may have done it')
  const gw = gateway({ resume: () => { throw new Error('offline') } })
  nav.recordSessionYolo(info('c1', { yolo: true }))
  await click(chat())
  assert.deepEqual([gw.writes().length, gw.errors.length, look(chat())], [0, 1, 'on'])
})

test('Y17 a click on the zap does not open or tick the chat; Enter and Space work; other keys do not', async () => {
  const gw = gateway({ live: { c1: 'rt' } })
  assert.equal((await click(chat())).stopped, true)
  assert.equal(host.lastOpenedSession, undefined)
  for (const key of ['Enter', ' ']) {
    const e = event({ key })
    zap(chat()).props.onKeyDown(e)
    await settle()
    assert.deepEqual([e.stopped, e.prevented], [true, true])
  }
  const tab = event({ key: 'Tab' })
  zap(chat()).props.onKeyDown(tab)
  assert.equal(tab.prevented, undefined)
  assert.equal(gw.writes().length, 3)
})

test('Y18 a Desktop that cannot reach the agent: disabled, with the reason', async () => {
  const gw = gateway()
  const other = { ...legacy, profile: 'work', targetProfile: 'work' }
  for (const route of [null, other]) {
    const { props } = zap(chat(), route)
    assert.equal(props['aria-disabled'], true)
    assert.ok(props.title.length > 20)
    assert.equal((await click(chat(), route)).stopped, true)
  }
  const { requestProfile } = host
  delete host.requestProfile
  try {
    assert.equal(zap(chat(), machineB).props['aria-disabled'], true)
    assert.equal(zap(chat(), local).props['aria-disabled'], undefined, 'the active agent still works')
  } finally {
    host.requestProfile = requestProfile
  }
  assert.deepEqual(gw.sent, [])
})

test('Y19 a compacted chat on a shared gateway is changed under the id that the gateway uses', async () => {
  const row = chat('tip-2', { chat_id: 'local-1', _lineage_ids: ['local-1', 'tip-2'] })
  // As the real one (row-yolo-live.test.mjs, K4): a resume by any id of the chat answers with the first one.
  const gw = gateway({ live: { 'local-1': 'local-1' }, resume: () => ({ session_id: 'local-1' }) })
  await click(row)
  assert.deepEqual(gw.writes(), [{ key: 'yolo', session_id: 'local-1', value: '1' }])
  assert.ok(!gw.methods().includes('session.close'))
  // K4: a row of Projects has no chat_id, so the lineage gives the id. The zap has one state in all views.
  const projects = chat('tip-2', { _lineage_ids: ['local-1', 'tip-2'] })
  assert.deepEqual([look(row), look(projects), look(chat('local-1'))], ['on', 'on', 'on'])
  nav.recordSessionYolo({ session_id: 'local-1', payload: { yolo: false, profile_name: 'default', approval_mode: 'manual' } })
  assert.equal(look(row), 'unknown')
  assert.equal(nav.yoloChatId(chat('tip-3', { _lineage_root_id: 'root', _lineage_ids: ['root', 'tip-3'] })), 'tip-3', 'a chat of a standalone gateway')
  // The chat_id of a messaging chat is the platform's own id.
  assert.equal(nav.yoloChatId(chat('t1', { chat_id: '4711', _lineage_ids: ['t1'] })), 't1')
})

test('Y20 the connection of the agent is held for the whole change, and let go also after a failure', async () => {
  const log = []
  host.retainProfile = async route => { log.push(`hold ${route.connectionId}`); return () => log.push('let go') }
  gateway({ live: { c1: 'rt' }, answer: ({ value }) => { log.push('write'); return { value } } })
  await click(chat())
  gateway({ live: { c1: 'rt' }, answer: () => { log.push('write'); throw new Error('no') } })
  await click(chat())
  assert.deepEqual(log, ['hold local', 'write', 'let go', 'hold local', 'write', 'let go'])
})

test('a row that shows sends no request, and its hooks do not change', () => {
  const gw = gateway()
  const node = component(chat())
  const first = hookSequence(() => node.type(node.props))
  nav.recordSessionYolo(info('c1', { yolo: true }))
  assert.deepEqual(hookSequence(() => node.type(node.props)), first)
  assert.equal(storeReadsWithoutStore(), 0)
  assert.deepEqual(gw.sent, [])
})

test('the memory of states has a limit, and the oldest state goes first', () => {
  for (let i = 0; i <= nav.YOLO_MAX_ENTRIES; i += 1) nav.recordSessionYolo(info(`n${i}`, { yolo: true }))
  assert.equal(look(chat('n0')), 'unknown')
  assert.equal(look(chat(`n${nav.YOLO_MAX_ENTRIES}`)), 'on')
})

test('P6 the README names the one case in which OFF can be wrong: a shared gateway that a person started with --yolo', () => {
  const limits = readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('\n').find(line => line.startsWith('- **Limits:** the zap'))
  for (const words of [/HERMES_YOLO_MODE=1/, /--yolo/, /shared gateway/, /plain \(off\)/, /without asking/]) assert.match(limits, words)
})

test('the docs and the catalogue text say that Navigator can turn approval prompts off for a chat', () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  for (const file of ['README.md', 'PROJECT.md', 'CHANGELOG.md', 'plugin-catalog/ha-sidebar-navigator.yaml']) {
    for (const words of [/approval prompts/i, /YOLO/]) assert.ok(words.test(read(file)), `${file}: ${words}`)
  }
  assert.ok(menuItem(chat(), local, 'Archive'), 'control: the row menu is as before')
})
