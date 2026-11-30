import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ProjectCard,
  SessionRow,
  createSessionInProject,
  resolveProjectCwd
} from '../desktop-plugin/desktop/plugin.js'
import {
  host,
  resetRouteMocks,
  setRouteMockHandler
} from './sdk-stub.mjs'

test('resolveProjectCwd returns null for home / null / isNoProject', () => {
  assert.equal(resolveProjectCwd(null), null)
  assert.equal(resolveProjectCwd({ isNoProject: true, label: 'Home' }), null)
  assert.equal(resolveProjectCwd({ isNoProject: true, path: '/home/user' }), null)
})

test('resolveProjectCwd returns project.path or repo path', () => {
  assert.equal(
    resolveProjectCwd({ id: 'sillybunny-dev', path: '/home/user/projects/sillybunny-dev' }),
    '/home/user/projects/sillybunny-dev'
  )
  assert.equal(
    resolveProjectCwd({ id: 'repo-only', repos: [{ path: '/home/user/projects/repo' }] }),
    '/home/user/projects/repo'
  )
})

test('createSessionInProject creates project session and navigates in-place', async () => {
  resetRouteMocks()
  let capturedMethod = null
  let capturedParams = null

  setRouteMockHandler((method, params) => {
    capturedMethod = method
    capturedParams = params
    if (method === 'session.create') {
      return { session_id: 's_sillybunny_123', stored_session_id: 'stored_sillybunny_123' }
    }
    return {}
  })

  const route = {
    connectionId: '__legacy_active__',
    mode: 'legacy',
    profile: 'default',
    targetProfile: 'default'
  }

  const project = {
    id: 'sillybunny-dev',
    label: 'SillyBunny Dev',
    path: '/home/user/projects/sillybunny-dev'
  }

  const createdId = await createSessionInProject(project, route)
  assert.equal(createdId, 'stored_sillybunny_123')
  assert.equal(capturedMethod, 'session.create')
  // The folder is a deliberate pick, so the backend must not let a profile's own
  // terminal.cwd win over it (cwd_explicit).
  assert.deepEqual(capturedParams, {
    cwd: '/home/user/projects/sillybunny-dev',
    cwd_explicit: true
  })
  assert.equal(host.lastOpenedSession?.sessionId, 'stored_sillybunny_123')
  assert.equal(host.lastOpenedSession?.options?.intent, 'in-place')
  assert.match(host.lastNotification?.message || '', /Started new session in SillyBunny Dev/)
})

test('createSessionInProject creates home session when isNoProject', async () => {
  resetRouteMocks()
  let capturedParams = null

  setRouteMockHandler((method, params) => {
    if (method === 'session.create') {
      capturedParams = params
      return { session_id: 's_home_999' }
    }
    return {}
  })

  const route = {
    connectionId: '__legacy_active__',
    mode: 'legacy',
    profile: 'default',
    targetProfile: 'default'
  }

  const createdId = await createSessionInProject({ isNoProject: true, label: 'Home' }, route)
  assert.equal(createdId, 's_home_999')
  assert.deepEqual(capturedParams, {})
  assert.equal(capturedParams.cwd, undefined)
  assert.equal(host.lastOpenedSession?.sessionId, 's_home_999')
  assert.match(host.lastNotification?.message || '', /Started new session in Home/)
})

const legacyRoute = { connectionId: '__legacy_active__', mode: 'legacy', profile: 'default', targetProfile: 'default' }
const CWD_EXPLICIT_REJECTION = 'invalid params for session.create: cwd_explicit: Extra inputs are not permitted'

function recordCreates(respond) {
  const creates = []
  setRouteMockHandler(async (method, params) => {
    if (method !== 'session.create') return {}
    creates.push(params)
    return respond(creates.length, params)
  })
  return creates
}

test('a project whose folder is only on a repo sends that folder as a deliberate pick', async () => {
  resetRouteMocks()
  const creates = recordCreates(() => ({ stored_session_id: 'stored-repo' }))
  await createSessionInProject({ id: 'repo-only', label: 'Repo Only', repos: [{ path: '/projects/repo' }] }, legacyRoute)
  assert.deepEqual(creates, [{ cwd: '/projects/repo', cwd_explicit: true }])
})

test('a project with no folder fails loudly and creates nothing', async () => {
  resetRouteMocks()
  const creates = recordCreates(() => ({ stored_session_id: 'must-not-exist' }))
  await assert.rejects(createSessionInProject({ id: 'no-folder', label: 'No Folder', repos: [] }, legacyRoute), /folder|path/i)
  assert.deepEqual(creates, [], 'no session was created')
  assert.equal(host.lastOpenedSession, undefined, 'nothing was opened')
  assert.equal(host.lastNotification, undefined, 'no success notice')
  assert.match(host.lastNotificationError?.title || '', /Failed to create session in No Folder/)
})

test('a session that was created but could not be opened is reported as created', async () => {
  resetRouteMocks()
  recordCreates(() => ({ stored_session_id: 'stored-unopened' }))
  const original = host.openSession
  host.openSession = async () => { throw new Error('open failed') }
  try {
    await assert.rejects(createSessionInProject({ id: 'p', label: 'Proj', path: '/projects/p' }, legacyRoute), /open failed/)
  } finally {
    host.openSession = original
  }
  assert.match(host.lastNotificationError?.title || '', /stored-unopened.*created in Proj.*could not be opened/)
})

test('a backend that predates cwd_explicit gets one resend without it', async () => {
  resetRouteMocks()
  const creates = recordCreates(count => {
    if (count === 1) throw new Error(CWD_EXPLICIT_REJECTION)
    return { stored_session_id: 'stored-older-backend' }
  })
  const id = await createSessionInProject({ id: 'p', label: 'Proj', path: '/projects/p' }, legacyRoute)
  assert.equal(id, 'stored-older-backend')
  assert.deepEqual(creates, [{ cwd: '/projects/p', cwd_explicit: true }, { cwd: '/projects/p' }])
  assert.equal(host.lastOpenedSession?.sessionId, 'stored-older-backend')
  assert.equal(host.lastNotificationError, undefined, 'the user sees no failure')
})

test('only a cwd_explicit rejection is resent, and only once', async () => {
  for (const message of [
    'invalid params for session.create: service_tier: Extra inputs are not permitted',
    'database is locked',
    CWD_EXPLICIT_REJECTION
  ]) {
    resetRouteMocks()
    const creates = recordCreates(() => { throw new Error(message) })
    await assert.rejects(createSessionInProject({ id: 'p', label: 'Proj', path: '/projects/p' }, legacyRoute), new RegExp(message.slice(0, 20)))
    assert.equal(creates.length, message === CWD_EXPLICIT_REJECTION ? 2 : 1, message)
  }
})

test('Home sends no folder and is never resent', async () => {
  resetRouteMocks()
  const creates = recordCreates(() => { throw new Error(CWD_EXPLICIT_REJECTION) })
  await assert.rejects(createSessionInProject({ isNoProject: true, label: 'Home' }, legacyRoute))
  assert.deepEqual(creates, [{}])
})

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

const textOf = node => collect(node).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join('')

// A click handler that starts a session for a project with no folder must not
// leave an unhandled promise rejection: the failure is already shown to the user.
test('starting a session from a project card or menu never leaves an unhandled rejection', async () => {
  resetRouteMocks()
  const creates = recordCreates(() => ({ stored_session_id: 'stored-click' }))
  const project = { id: 'no-folder', label: 'No Folder', repos: [], previewSessions: [], sessionCount: 0 }
  const session = { id: 'row-session', title: 'Row', message_count: 1 }

  const triggers = []
  const card = collect(ProjectCard({ project, allProjects: [project], currentId: null, filterQuery: '', route: legacyRoute }))
  for (const node of card) {
    if (typeof node.props?.onClick === 'function' && /^New session in /.test(node.props.title || '')) {
      triggers.push(() => node.props.onClick({ stopPropagation() {} }))
    }
    if (typeof node.props?.onSelect === 'function' && textOf(node).startsWith('New session in ')) {
      triggers.push(() => node.props.onSelect())
    }
  }
  const row = collect(SessionRow({ session, project, allProjects: [project], route: legacyRoute }))
  for (const node of row) {
    if (typeof node.props?.onSelect === 'function' && textOf(node).startsWith('New session in ')) {
      triggers.push(() => node.props.onSelect())
    }
  }
  assert.ok(triggers.length >= 3, `found the project-session entry points (${triggers.length})`)

  const unhandled = []
  const onUnhandled = reason => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    for (const trigger of triggers) trigger()
    await new Promise(resolve => setTimeout(resolve, 50))
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
  assert.deepEqual(unhandled.map(String), [])
  assert.deepEqual(creates, [], 'a project with no folder creates nothing from any entry point')
})
