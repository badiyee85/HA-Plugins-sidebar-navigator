// Mock `session.list` backends for the two wires the Navigator meets. Each mirrors
// the rules of the real handler it stands for; tests/live-backend.test.mjs replays
// the parameters the plugin sends through the REAL canonical validators, so these
// mocks cannot drift from the backend unnoticed.
//
//  - legacy: tui_gateway `session.list` (standalone serve). Unknown parameters are
//    refused at admission and the message names the first one.
//  - canonical: gateway/session_controls.py `list_sessions` (hosted and shared
//    gateways). No `scope` means LIVE sessions only, `limit` must be 1..200, the
//    stored scope pages with `cursor` / `next_cursor`, and `picker` adds the row
//    fields the Navigator shows (preview, cwd, pinned, last_active_at). An OPEN chat is
//    never in the stored scope: `open` holds such chats. `live` counts chats that close
//    between the two reads, so both answers hold them.

export const OUT_OF_SYNC_TAIL = ' — the client and the Hermes backend are out of sync (different versions); run `hermes update` and restart both'

export function storedRows(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `stored-${i}`,
    title: `Title ${i}`,
    started_at: 1_000_000 - i,
    message_count: 2
  }))
}

export function legacyBackend({ stored = 450 } = {}) {
  const rows = storedRows(stored).map(row => ({ ...row, preview: `Preview of ${row.id}`, cwd: '/projects/example' }))
  const calls = []
  const handler = (method, params) => {
    if (method !== 'session.list') return {}
    calls.push(params)
    const extra = Object.keys(params).find(key => !['limit', 'title', 'include_hidden'].includes(key))
    if (extra) throw new Error(`invalid params for session.list: ${extra}: Extra inputs are not permitted${OUT_OF_SYNC_TAIL}`)
    return { sessions: rows.slice(0, params.limit ?? 200) }
  }
  return { calls, handler }
}

const encodeCursor = offset => Buffer.from(JSON.stringify(['l1', offset])).toString('base64url')
const decodeCursor = cursor => JSON.parse(Buffer.from(cursor, 'base64url').toString())[1]

// A backend from before Hermes checked request fields: it ignores what it does not know.
export function permissiveLegacyBackend({ stored = 450 } = {}) {
  const rows = storedRows(stored)
  const calls = []
  const handler = (method, params) => {
    if (method !== 'session.list') return {}
    calls.push(params)
    return { sessions: rows.slice(0, params.limit ?? 200) }
  }
  return { calls, handler }
}

// `trailingEmptyPage`: like the real stored listing, a history of exactly N full pages
// answers its last full page with a cursor, and the next page is empty.
// `calls` holds the requests for the history, `liveCalls` those for the open chats.
export function canonicalBackend({ stored = 450, live = 2, picker = true, trailingEmptyPage = false, rows = storedRows(stored), open = [] } = {}) {
  const calls = []
  const liveCalls = []
  const answerRow = ({ last_active_at: at, ...row }, params) => ({
    ...row,
    session_id: row.id,
    running: false,
    ...(params.picker ? { preview: `Preview of ${row.id}`, cwd: '/projects/example', pinned: false, last_active_at: at ?? row.started_at } : {})
  })
  const allowed = ['scope', 'limit', 'title', 'include_hidden', 'workspace', 'query', 'cursor', ...(picker ? ['picker'] : [])]
  const handler = (method, params) => {
    if (method !== 'session.list') return {}
    ;(params.scope === 'live' ? liveCalls : calls).push(params)
    const limit = params.limit ?? 200
    if (Object.keys(params).some(key => !allowed.includes(key)) || !Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new Error('invalid_params')
    }
    const scope = params.scope ?? 'live'
    if (scope === 'live') {
      return { sessions: [...open, ...rows.slice(0, live)].slice(0, limit).map(row => answerRow(row, params)), scope: 'live' }
    }
    const offset = params.cursor ? decodeCursor(params.cursor) : 0
    const page = rows.slice(offset, offset + limit).map(row => answerRow(row, params))
    const end = offset + page.length
    const exhausted = end >= rows.length && !(trailingEmptyPage && page.length === limit)
    return { sessions: page, scope: 'stored', next_cursor: exhausted ? null : encodeCursor(end) }
  }
  return { calls, liveCalls, handler }
}
