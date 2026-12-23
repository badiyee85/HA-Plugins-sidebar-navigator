/**
 * HA-Plugins-sidebar-navigator — Full-Power Sidebar Navigator for Hermes Desktop.
 *
 * Provides an uncapped, inner-scrolling, searchable project & session browser.
 * Bypasses the default 3-session sidebar overview limit.
 *
 * Loaded uncompiled by Hermes Desktop via @hermes/plugin-sdk.
 */

import {
  Button,
  Codicon,
  ColorSwatches,
  ConfirmDialog,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  PALETTE_AREA,
  PROFILE_SWATCHES,
  profileColor as sdkProfileColor,
  profileColorSoft as sdkProfileColorSoft,
  ROUTES_AREA,
  SessionStatusDot,
  SIDEBAR_NAV_AREA,
  atom,
  haptic,
  host,
  icons,
  queryClient,
  useQuery,
  useValue
} from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

export {
  ProfileGlyph,
  SessionTagBadges,
  TagDialog,
  TagFilterBar,
  TagPill,
  WhereDialog,
  SessionRow,
  AllRecentBrowser,
  ProjectCard,
  NavigatorShell,
  ProfileSelector,
  BulkBar,
  BulkTagDialog,
  SelectBox,
  whereStateAtom,
  whereOpenAtom,
  openWhereDialog,
  closeWhereDialog,
  activeRouteFrom,
  addSessionTag,
  addToSelection,
  BULK_ACTIONS,
  branchSession,
  fetchSessionMessages,
  renameSession,
  withStoredSession,
  SavedViewsBar,
  SaveViewDialog,
  VIEWS_MAX,
  VIEW_NAME_MAX,
  applyView,
  browseStateAtom,
  deleteView,
  getSavedViews,
  normalizeViewName,
  normalizeViewQuery,
  queryAtom,
  sanitizeViews,
  saveView,
  summarizeSaveView,
  suggestViewName,
  viewAtom,
  viewIsActive,
  ShowMoreButton,
  SessionBrowser,
  ProjectBrowser,
  closeNavigatorPage,
  fetchProjectList,
  prefetchTimeline,
  activityOf,
  sessionRecency,
  orderByRecency,
  recentSources,
  fetchAllRecent,
  keepRecentRow,
  ALL_RECENT_LIMIT,
  LIVE_ACTIVITY_POLL_MS,
  CACHE_WARM_EVENT_TYPES,
  CACHE_WARM_MAX_ENTRIES,
  recordCacheWarmth,
  resetCacheWarmth,
  QUIET_TURN_MS,
  summarizeLiveActivity,
  fetchLiveActivity,
  liveActivityQuery,
  liveStatusForRow,
  formatLiveActivityParts,
  SessionStatusIcons,
  LiveActivityBar,
  sessionListQuery,
  resetSessionListWire,
  ROUTE_CATALOG_TTL_MS,
  ROW_PAGE_SIZE,
  invalidateTagsCache,
  tagsMapFor,
  copyText,
  isActiveRoute,
  isWindowMachineRoute,
  isSessionPinned,
  getSessionColorOverride,
  setSessionColorOverride,
  setPluginContext,
  setPluginStorage,
  toggleSessionPin,
  toggleSessionUnread,
  focusAtom,
  bulkMutate,
  bulkTag,
  removeFromSelection,
  runBulk,
  selectionAtom,
  selectionFor,
  summarizeBulk,
  summarizeTag,
  toggleSelection,
  createSessionInProject,
  describeBrowseError,
  duplicateProfileNames,
  focusedOnRoute,
  getAllRouteTags,
  getSessionTags,
  matchesSessionFilter,
  normalizeRoute,
  normalizeRoutes,
  normalizeTag,
  openSessionForRoute,
  parseSessionQuery,
  profileColor,
  profileColorSoft,
  queryKey,
  readSessionTagsMap,
  reconcileBrowseState,
  reconcileRoute,
  removeSessionTag,
  requestForRoute,
  resolveProjectCwd,
  resolveSessionProfile,
  routeKey,
  routeLabel,
  rowKey,
  setSessionTags,
  shouldShowProfileBadge,
  storageKey,
  tagColor,
  tagColorSoft,
  tagsRevisionAtom,
  toggleSessionTag,
  toggleTagInQuery,
  writeSessionTagsMap
}

const ID = 'ha-sidebar-navigator'
const LEGACY_ACTIVE_CONNECTION = '__legacy_active__'
const LEGACY_ROUTE_MODE = 'legacy'
const ROUTE_CACHE_TTL_MS = 5000
// Upper bound on how long reads may use the route catalog without blocking on a
// new lookup. `host.profileRoutes()` is not cheap on a remote Desktop: it refetches
// /api/profiles and has Electron enumerate every registry source (the slowest one
// sets the time). Reads re-check it in the background every ROUTE_CACHE_TTL_MS;
// Navigator open, Refresh and every action resolve it fresh before acting.
const ROUTE_CATALOG_TTL_MS = 5 * 60 * 1000
const ROUTE_UNAVAILABLE = 'route_unavailable'

function text(value) {
  return String(value ?? '').trim()
}

function normalizeRoute(route) {
  if (!route || typeof route !== 'object') return null

  const connectionId = text(route.connectionId)
  const mode = text(route.mode)
  const profile = text(route.profile)
  const targetProfile = text(route.targetProfile)

  if (!connectionId || !profile || !targetProfile) return null
  if (connectionId === LEGACY_ACTIVE_CONNECTION && mode === LEGACY_ROUTE_MODE) {
    return { connectionId, mode, profile, targetProfile }
  }
  if (!['local', 'remote'].includes(mode)) return null

  return { connectionId, mode, profile, targetProfile }
}

function legacyActiveRoute(profile) {
  const name = text(profile)
  return name
    ? { connectionId: LEGACY_ACTIVE_CONNECTION, mode: LEGACY_ROUTE_MODE, profile: name, targetProfile: name }
    : null
}

function isLegacyRoute(route) {
  const normalized = normalizeRoute(route)
  return Boolean(normalized && normalized.connectionId === LEGACY_ACTIVE_CONNECTION && normalized.mode === LEGACY_ROUTE_MODE)
}

function isLocalRoute(route) {
  const normalized = normalizeRoute(route)
  if (!normalized) return false
  return normalized.mode === 'local' || isLegacyRoute(normalized)
}

function routeKey(route) {
  const normalized = normalizeRoute(route)
  return normalized ? `${normalized.connectionId}\u0000${normalized.profile}` : ''
}

function sameRoute(left, right) {
  const a = normalizeRoute(left)
  const b = normalizeRoute(right)
  return Boolean(
    a && b && routeKey(a) === routeKey(b) && a.mode === b.mode && a.targetProfile === b.targetProfile
  )
}

function normalizeRoutes(routes) {
  const unique = new Map()
  for (const candidate of Array.isArray(routes) ? routes : []) {
    const route = normalizeRoute(candidate)
    if (!route) continue

    const key = routeKey(route)
    const previous = unique.get(key)
    if (!previous) {
      unique.set(key, route)
    } else if (!sameRoute(previous, route)) {
      // A remapped duplicate identity is unsafe to browse or mutate. Quarantine
      // it rather than silently choosing whichever descriptor arrived last.
      unique.delete(key)
    }
  }
  return [...unique.values()]
}

function reconcileRoute(selected, routes) {
  return normalizeRoutes(routes).find(candidate => sameRoute(candidate, selected)) || null
}

function activeRouteFrom(routes, connectionId, profile) {
  const normalizedConnectionId = text(connectionId)
  const normalizedProfile = text(profile)
  const available = normalizeRoutes(routes)
  const exact = available.find(route =>
    route.connectionId === normalizedConnectionId && route.profile === normalizedProfile
  )
  return exact || (!normalizedConnectionId ? legacyActiveRoute(normalizedProfile) : null)
}

function reconcileBrowseState(state, routes, connectionId, profile) {
  const available = normalizeRoutes(routes)
  const active = activeRouteFrom(available, connectionId, profile)
  const selected = state?.selected ? reconcileRoute(state.selected, available) : null
  if (state?.manual) {
    return selected
      ? { manual: true, selected, unavailable: null }
      : { manual: true, selected: null, unavailable: normalizeRoute(state.selected) }
  }
  return { manual: false, selected: active, unavailable: null }
}

function duplicateProfileNames(routes) {
  const counts = new Map()
  for (const route of normalizeRoutes(routes)) {
    if (isLegacyRoute(route)) continue
    counts.set(route.profile, (counts.get(route.profile) || 0) + 1)
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([profile]) => profile))
}

function routeLabel(route, duplicates = new Set()) {
  const normalized = normalizeRoute(route)
  if (!normalized) return 'Unavailable'
  return duplicates.has(normalized.profile)
    ? `${normalized.profile} · ${normalized.connectionId}`
    : normalized.profile
}

const BROWSE_ERROR_MAX_CHARS = 240

// Turn a failed profile read into one honest, actionable sidebar line. The
// backend already explains itself (e.g. a profile whose session store has not
// been reconciled yet); a generic "unavailable" hides the fix.
function describeBrowseError(error, route, what = 'sessions') {
  const reason = text(
    typeof error === 'string' ? error : error?.message || error?.detail
  ).slice(0, BROWSE_ERROR_MAX_CHARS)
  const profile = text(normalizeRoute(route)?.profile)
  const subject = profile ? `${what} for profile “${profile}”` : what
  return reason ? `Couldn’t load ${subject}: ${reason}` : `Couldn’t load ${subject}. Try refresh.`
}

function queryKey(resource, route, extra = []) {
  const normalized = normalizeRoute(route)
  return normalized
    ? [ID, resource, normalized.connectionId, normalized.profile, normalized.mode, normalized.targetProfile, ...extra]
    : [ID, resource, 'unavailable', ...extra]
}

function rowKey(route, sessionId) {
  return `${routeKey(route) || 'unavailable'}\u0000${text(sessionId)}`
}

function storageKey(base, route) {
  const normalized = normalizeRoute(route)
  return normalized
    ? `${base}.v2.${encodeURIComponent(normalized.connectionId)}.${encodeURIComponent(normalized.profile)}`
    : ''
}

function focusedOnRoute(owner, route, focusedStoredId, sessionId) {
  const normalized = normalizeRoute(route)
  if (!normalized || text(focusedStoredId) !== text(sessionId)) return false
  if (isLegacyRoute(normalized)) {
    return text(owner?.profile) === normalized.profile && !text(owner?.connectionId)
  }
  return Boolean(
    text(owner?.connectionId) === normalized.connectionId &&
      text(owner?.profile) === normalized.profile
  )
}

function ownerFrom(transportHost = host) {
  const state = transportHost?.state || {}
  const read = value => value && typeof value.get === 'function' ? value.get() : value
  const connectionId = text(read(state.connectionId))
  const profile = text(read(state.profile))
  return profile ? { connectionId: connectionId || null, profile } : null
}

function activeOwner() {
  return ownerFrom(host)
}

let routeCatalogHost = null
let routeCatalog = []
let routeCatalogExpiresAt = 0
let routeCatalogFetchedAt = 0
let routeCatalogPromise = null
let routeCatalogGeneration = 0

function clearRouteCatalogCache() {
  routeCatalogGeneration += 1
  routeCatalogHost = null
  routeCatalog = []
  routeCatalogExpiresAt = 0
  routeCatalogFetchedAt = 0
  routeCatalogPromise = null
}

async function currentRoutes(transportHost = host, fresh = false) {
  if (typeof transportHost?.profileRoutes !== 'function') return null

  const now = Date.now()
  if (!fresh && routeCatalogHost === transportHost && routeCatalogExpiresAt > now) {
    return routeCatalog
  }
  if (!fresh && routeCatalogPromise && routeCatalogHost === transportHost) {
    return routeCatalogPromise
  }

  const generation = ++routeCatalogGeneration
  const pending = Promise.resolve(transportHost.profileRoutes())
    .then(raw => {
      const routes = normalizeRoutes(raw)
      if (generation === routeCatalogGeneration && routeCatalogHost === transportHost) {
        routeCatalog = routes
        routeCatalogFetchedAt = Date.now()
        routeCatalogExpiresAt = routeCatalogFetchedAt + ROUTE_CATALOG_TTL_MS
      }
      return routes
    })
    .finally(() => {
      if (routeCatalogPromise === pending) routeCatalogPromise = null
    })

  routeCatalogHost = transportHost
  routeCatalogPromise = pending
  return pending
}

async function routeForRequest(route, transportHost = host, fresh = false) {
  const normalized = normalizeRoute(route)
  if (!normalized) throw new Error('Profile route unavailable')
  if (isLegacyRoute(normalized)) return normalized

  const routes = await currentRoutes(transportHost, fresh)
  if (routes) {
    const current = reconcileRoute(normalized, routes)
    if (!current) throw routeGone()
    return current
  }
  return normalized
}

function routeGone() {
  const gone = new Error('The selected profile route is no longer available. Refresh Navigator.')
  gone.code = ROUTE_UNAVAILABLE
  return gone
}

// Reads use the cached catalog at once and re-check it in the background, at
// most every ROUTE_CACHE_TTL_MS and one lookup at a time. That keeps the same
// freshness as resolving before every read without making the read wait for it.
// A route found gone or replaced has its Navigator queries invalidated, so the
// next read reports it instead of showing another backend's data.
function revalidateRoutes(route, transportHost) {
  if (routeCatalogHost !== transportHost || routeCatalogPromise) return
  if (Date.now() - routeCatalogFetchedAt < ROUTE_CACHE_TTL_MS) return
  void currentRoutes(transportHost, true)
    .then(routes => {
      if (routes && !reconcileRoute(normalizeRoute(route), routes)) invalidateRoute(route)
    })
    .catch(() => {})
}

// After a failed read: wait for the lookup already in flight (or use the catalog,
// which is at most ROUTE_CACHE_TTL_MS old) and say so if the route is gone. A
// failed lookup leaves the original error in place.
async function routeStillThere(route, transportHost) {
  if (routeCatalogHost !== transportHost) return true
  try {
    const routes = await (routeCatalogPromise || routeCatalog)
    return !routes || Boolean(reconcileRoute(normalizeRoute(route), routes))
  } catch {
    return true
  }
}

async function requestForRoute(route, method, params = {}, transportHost = host, owner = undefined, options = {}) {
  const fresh = Boolean(options.fresh)
  const normalized = await routeForRequest(route, transportHost, fresh)
  const cached = !fresh && !isLegacyRoute(normalized)
  if (cached) revalidateRoutes(route, transportHost)
  try {
    return await dispatchForRoute(normalized, method, params, transportHost, owner)
  } catch (error) {
    // The call is never re-sent, so a write cannot run twice.
    if (cached && !(await routeStillThere(route, transportHost))) throw routeGone()
    throw error
  }
}

function dispatchForRoute(normalized, method, params, transportHost, owner) {
  const currentOwner = owner || ownerFrom(transportHost)

  if (isLegacyRoute(normalized)) {
    if (text(currentOwner?.profile) !== normalized.profile || typeof transportHost.request !== 'function') {
      throw new Error('This Hermes Desktop can only browse the active profile. Update Desktop for profile browsing.')
    }
    return transportHost.request(method, params)
  }

  if (typeof transportHost.requestProfile === 'function') {
    return transportHost.requestProfile(normalized, method, params)
  }
  if (
    currentOwner?.connectionId === normalized.connectionId &&
    text(currentOwner?.profile) === normalized.profile &&
    typeof transportHost.request === 'function'
  ) {
    return transportHost.request(method, params)
  }
  throw new Error('This Hermes Desktop can only browse the active profile. Update Desktop for profile browsing.')
}

async function discoverRoutes() {
  if (typeof host.profileRoutes !== 'function' || typeof host.requestProfile !== 'function') {
    return null
  }
  return currentRoutes(host, true)
}

async function openSessionForRoute(route, sessionId, intent = 'in-place', sessionHost = host) {
  const normalized = await routeForRequest(route, sessionHost, true)
  if (typeof sessionHost.openSession !== 'function') {
    throw new Error('Profile-aware session opening is unavailable on this Hermes Desktop build.')
  }

  if (isLegacyRoute(normalized)) {
    return sessionHost.openSession(sessionId, {
      profile: normalized.profile,
      intent,
      keepAllProfilesScope: false
    })
  }

  // The current Desktop SDK's explicit-route branch enables its aggregate
  // sidebar scope whenever `options.route` is present. That is incompatible
  // with Navigator v1, which deliberately has no aggregate scope. Use the
  // profile-only opening contract after explicitly activating the owner; the
  // SDK then follows its normal profile switch path without taking the
  // explicit-route branch. This is safe only when the activation door exists.
  if (typeof sessionHost.ensureAgent !== 'function') {
    throw new Error('Profile-aware session opening without aggregate scope is unavailable on this Hermes Desktop build.')
  }

  await sessionHost.ensureAgent(normalized.connectionId, normalized.profile)
  return sessionHost.openSession(sessionId, {
    profile: normalized.profile,
    intent,
    keepAllProfilesScope: false
  })
}
const SESSIONS_LIMIT = 500
const TREE_PREVIEW_LIMIT = 100
const PROJECT_SESSION_LIMIT = 2000
// Rows mounted at once in the Timeline / an expanded project; "Show more" adds a page.
const ROW_PAGE_SIZE = 100
// The project list some views need (Move menu, bulk move) never uses session previews.
const PROJECT_LIST_PARAMS = { preview_limit: 1 }

function fetchProjectList(route) {
  return requestForRoute(route, 'projects.tree', PROJECT_LIST_PARAMS)
}

// `session.list` is answered on two wires. The standalone gateway takes {limit}
// (up to SESSIONS_LIMIT) and returns stored sessions. The canonical gateway (hosted
// and shared backends) lists only OPEN sessions unless `scope: 'stored'` is asked
// for, refuses a limit above SESSION_PAGE_LIMIT and pages with `cursor`. Each rung
// below is one way to ask. The plugin moves down a rung only on the refusal that
// names what the next rung drops, so a real failure is shown and never retried.
const SESSION_PAGE_LIMIT = 200
const MAX_SESSION_PAGES = 10
const SESSION_WIRE_MEMO_MS = 5 * 60 * 1000
// `scope` stays first: the standalone gateway names the FIRST unknown field in its refusal.
const SESSION_LIST_RUNGS = [{ scope: 'stored', picker: true }, { scope: 'stored' }, null]
// The rung that last worked per route, so a standalone gateway is not asked (and
// refused) on every 15 s refresh. It expires, so a backend upgrade is noticed.
const sessionListRungs = new Map()

function resetSessionListWire() {
  sessionListRungs.clear()
}

// A backend from before Hermes checked request fields ignores `scope` and answers a
// plain list without one. That answer is the standalone wire, not stored history.
const answeredWithoutScope = new WeakSet()
// A refusal on a later page (a cursor, say) is a real failure: only the first request
// can show that the backend does not know a field.
const laterPageFailures = new WeakSet()

// The rung to try after `error` on `rung`, or null when the error is a real failure.
function nextSessionListRung(rung, error) {
  if (error && typeof error === 'object' && laterPageFailures.has(error)) return null
  if (rung < 2 && answeredWithoutScope.has(error)) return 2
  const message = String(error?.message ?? error ?? '')
  if (rung < 2 && message.includes('invalid params for session.list: scope:')) return 2
  // The canonical refusal is the bare code `invalid_params`; on the first request it can only be `picker`.
  if (rung === 0 && message.includes('invalid_params')) return 1
  return null
}

async function readSessionList(route, rung) {
  const asked = SESSION_LIST_RUNGS[rung]
  if (!asked) {
    const plain = await requestForRoute(route, 'session.list', { limit: SESSIONS_LIMIT })
    if (!Array.isArray(plain?.sessions)) throw new Error('Invalid session list response')
    return plain
  }
  const byId = new Map()
  let cursor
  for (let page = 0; page < MAX_SESSION_PAGES && byId.size < SESSIONS_LIMIT; page += 1) {
    let answer
    try {
      answer = await requestForRoute(route, 'session.list', {
        ...asked,
        limit: Math.min(SESSION_PAGE_LIMIT, SESSIONS_LIMIT - byId.size),
        ...(cursor ? { cursor } : {})
      })
    } catch (error) {
      if (page > 0 && error && typeof error === 'object') laterPageFailures.add(error)
      throw error
    }
    if (!Array.isArray(answer?.sessions)) throw new Error('Invalid session list response')
    if (answer.scope === undefined) {
      const ignored = new Error('This backend ignores the session.list scope')
      answeredWithoutScope.add(ignored)
      throw ignored
    }
    // A list of open sessions must never pass for the history.
    if (answer.scope !== 'stored') throw new Error('Session list did not return stored sessions')
    // Pages are built one by one, so a conversation can come back on a later page.
    for (const row of answer.sessions) if (row?.id != null && !byId.has(row.id)) byId.set(row.id, row)
    cursor = answer.next_cursor
    if (!cursor) break
  }
  return { sessions: [...byId.values()], scope: 'stored' }
}

async function fetchSessionList(route) {
  const key = routeKey(route)
  const memo = sessionListRungs.get(key)
  const fresh = Boolean(memo) && Date.now() - memo.at < SESSION_WIRE_MEMO_MS
  let rung = fresh ? memo.rung : 0
  let remembered = fresh
  for (;;) {
    try {
      const result = await readSessionList(route, rung)
      if (rung === 0) sessionListRungs.delete(key)
      else sessionListRungs.set(key, { rung, at: fresh && memo.rung === rung ? memo.at : Date.now() })
      return result
    } catch (error) {
      // The remembered plain request is refused by a canonical gateway: the backend behind
      // this route changed (a legacy route follows whichever gateway is active). Ask afresh.
      if (remembered && rung === 2 && String(error?.message ?? error ?? '').includes('invalid_params')) {
        remembered = false
        sessionListRungs.delete(key)
        rung = 0
        continue
      }
      const next = nextSessionListRung(rung, error)
      if (next === null) {
        sessionListRungs.delete(key)
        throw error
      }
      remembered = false
      rung = next
    }
  }
}

// One definition for the Timeline's session list, shared by the Timeline and the
// prefetch that warms it when the Navigator opens (same key, same fetch).
function sessionListQuery(route) {
  return {
    queryKey: queryKey('sessions', route),
    queryFn: () => fetchSessionList(route),
    enabled: Boolean(route),
    refetchInterval: 15000,
    staleTime: 5000
  }
}

// Warm the Timeline in the background so switching to it shows rows at once.
// A one-off fetch: it adds no poll while the user stays on Projects.
function prefetchTimeline(route, client = queryClient) {
  if (!route || typeof client?.prefetchQuery !== 'function') return
  const { queryKey: key, queryFn, staleTime } = sessionListQuery(route)
  void Promise.resolve(client.prefetchQuery({ queryKey: key, queryFn, staleTime })).catch(() => {})
}

// ── Recency ──────────────────────────────────────────────────────────────────
// "Recent" means last activity, not the moment a chat was created: a chat resumed
// today belongs at the top. Rows carry the time as `last_active_at` (canonical
// picker rows) or `last_active` (persisted-session rows). The standalone gateway's
// session.list sends neither, but it answers newest-activity first, so without a
// time the order it gave is kept. Sorting those rows by `started_at` buried every
// resumed chat under newer, quieter ones.
function activityOf(session) {
  const value = Number(session?.last_active_at ?? session?.last_active)
  return Number.isFinite(value) && value > 0 ? value : 0
}

function sessionRecency(session) {
  return activityOf(session) || Number(session?.started_at) || 0
}

function orderByRecency(rows) {
  const list = Array.isArray(rows) ? [...rows] : []
  if (!list.some(activityOf)) return list
  return list
    .map((row, index) => ({ row, index }))
    .sort((a, b) => sessionRecency(b.row) - sessionRecency(a.row) || a.index - b.index)
    .map(entry => entry.row)
}

// ── All agents, recent ───────────────────────────────────────────────────────
// One flat newest-first list across every agent, for Desktop's default shell, which
// has none. It reads `host.listPersistedSessions(route, { profile: 'all' })`: ONE
// request per machine that the source reads straight from state.db, so no agent's
// gateway is dialled and nothing polls (the query refreshes on open, on Refresh and
// when its data is stale). The host asks for the newest-created rows and caps one
// read at 500, so a chat created long ago and resumed today can fall outside it:
// the panel says so when a machine returns a full page.
const ALL_RECENT_LIMIT = 500
const ALL_RECENT_STALE_MS = 30 * 1000
// Sources the official recents leave out (workers, tool runs, one-shot runs, cron).
const ALL_RECENT_HIDDEN_SOURCES = new Set(['kanban', 'tool', 'oneshot', 'cron'])
const ALL_RECENT_UNSUPPORTED = 'all_recent_unsupported'

// One read per machine (connection). A legacy active route has no descriptor: the host reads it with null.
function recentSources(routes) {
  const sources = new Map()
  for (const route of normalizeRoutes(routes)) {
    if (sources.has(route.connectionId)) continue
    sources.set(route.connectionId, { connectionId: route.connectionId, route: isLegacyRoute(route) ? null : route })
  }
  return [...sources.values()]
}

function recentRouteFor(routes, connectionId, profile) {
  const name = text(profile) || 'default'
  return normalizeRoutes(routes).find(route => route.connectionId === connectionId && route.profile === name) || null
}

function keepRecentRow(row) {
  if (!row || row.id == null || row.archived) return false
  if ((row.message_count ?? 0) <= 0) return false
  return !ALL_RECENT_HIDDEN_SOURCES.has(text(row.source).toLowerCase())
}

// Which machine owns a row. Desktop answers `profile: 'all'` with the union of EVERY
// connected gateway (Electron's mergeRemoteProfileSessions), so a read addressed to one
// machine also returns the others' chats. A row from another gateway carries that
// gateway's registry id as `connection_id`; the primary's own rows may carry none, and
// then the machine that was read owns them. Trusting the read instead of the tag filed a
// chat under every machine that returned it (the same chat twice, one copy on the wrong
// machine). A legacy route has no registry id, so there the tag does not apply.
function recentOwnerOf(session, readConnectionId) {
  if (readConnectionId === LEGACY_ACTIVE_CONNECTION) return readConnectionId
  return text(session?.connection_id) || readConnectionId
}

async function fetchAllRecent(routes, transportHost = host) {
  if (typeof transportHost?.listPersistedSessions !== 'function') {
    const unsupported = new Error('“All agents” needs a newer Hermes Desktop (it reads sessions across agents with listPersistedSessions).')
    unsupported.code = ALL_RECENT_UNSUPPORTED
    throw unsupported
  }
  const sources = recentSources(routes)
  const settled = await Promise.allSettled(
    sources.map(source => transportHost.listPersistedSessions(source.route, { profile: 'all', limit: ALL_RECENT_LIMIT }))
  )
  const rows = []
  const errors = []
  const capped = []
  const seen = new Set()
  const lost = new Set()
  settled.forEach((outcome, index) => {
    const source = sources[index]
    if (outcome.status === 'rejected') {
      errors.push({ connectionId: source.connectionId, message: text(outcome.reason?.message ?? outcome.reason) || 'read failed' })
      return
    }
    const sessions = Array.isArray(outcome.value?.sessions) ? outcome.value.sessions : []
    if (sessions.length >= ALL_RECENT_LIMIT) capped.push(source.connectionId)
    for (const session of sessions) {
      if (!keepRecentRow(session)) continue
      const owner = recentOwnerOf(session, source.connectionId)
      const route = recentRouteFor(routes, owner, session.profile)
      // A chat whose agent is not in the catalogue cannot be opened or changed from here.
      // Each such chat is counted once, however many reads returned it.
      if (!route) {
        lost.add(`${owner}\u0000${session.id}`)
        continue
      }
      const key = rowKey(route, session.id)
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({ session, route })
    }
  })
  if (errors.length === sources.length && sources.length > 0) {
    throw new Error(errors[0].message)
  }
  rows.sort((a, b) => sessionRecency(b.session) - sessionRecency(a.session))
  return { rows, errors, capped, unroutable: lost.size }
}

// ── Live activity (active agent) ─────────────────────────────────────────────
// One active-agent poll (`session.active_list` + `subagent.roster`, every 10 s
// while Navigator is open) feeds BOTH the live summary bar and per-row title
// suffix icons (needs you, quiet, subagents with count, background processes).
// Never dials idle agents; degrades gracefully if an older backend lacks one RPC.
const LIVE_ACTIVITY_POLL_MS = 10 * 1000
// Matches Desktop's SESSION_WATCHDOG_TIMEOUT_MS (5 minutes of silence on a working turn).
const QUIET_TURN_MS = 5 * 60 * 1000
const LIVE_ACTIVITY_PREFIX = [ID, 'live-activity']

// Prompt-cache warmth comes from gateway EVENTS, never from an RPC. The `session.usage` RPC also
// refreshes the Nous account (one portal request per call), so the poll must not send it. The
// gateway already pushes the same `cache_warm_until` with each `session.usage` tick and each
// `message.complete`, and the Desktop hands every event to plugins at no cost (`ctx.onEvent`).
const CACHE_WARM_EVENT_TYPES = ['session.usage', 'message.complete']
const CACHE_WARM_MAX_ENTRIES = 200
// runtime session id -> deadline exactly as the gateway sent it (epoch seconds; 0 = cold now).
const cacheWarmByRuntimeId = new Map()

// Same read as the Desktop's own `usageFromTick`: the nested `usage` block, else the top-level field.
function recordCacheWarmth(event) {
  const runtimeId = text(event?.session_id)
  const payload = event?.payload
  if (!runtimeId || !payload || typeof payload !== 'object') return
  const raw = payload.usage?.cache_warm_until ?? payload.usage?.prompt_cache_warm_until ?? payload.prompt_cache_warm_until
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw))) return
  cacheWarmByRuntimeId.delete(runtimeId) // re-insert: the Map's order is the eviction order
  cacheWarmByRuntimeId.set(runtimeId, Number(raw))
  while (cacheWarmByRuntimeId.size > CACHE_WARM_MAX_ENTRIES) {
    cacheWarmByRuntimeId.delete(cacheWarmByRuntimeId.keys().next().value)
  }
}

function resetCacheWarmth() {
  cacheWarmByRuntimeId.clear()
}

function toEpochMs(raw) {
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return 0
  return value > 1e12 ? value : value * 1000
}

function summarizeLiveActivity(activeSessions, rosterSessions, nowMs = Date.now(), route = null, extras = {}) {
  const byStoredId = Object.create(null)
  const ensure = (id) => {
    if (!byStoredId[id]) {
      byStoredId[id] = {
        status: null,
        waiting: false,
        working: false,
        quiet: false,
        quietMinutes: 0,
        subagents: 0,
        background: 0,
        tasks: [],
        cacheWarmUntilMs: 0,
        hotCache: false,
        hotCacheMinutes: 0,
        inMemory: false,
        title: ''
      }
    }
    return byStoredId[id]
  }

  for (const item of Array.isArray(activeSessions) ? activeSessions : []) {
    if (!item || typeof item !== 'object') continue
    const storedId = text(item.session_key) || text(item.id)
    if (!storedId) continue
    const status = text(item.status).toLowerCase() || 'idle'
    const waiting = status === 'waiting'
    const working = status === 'working' || status === 'starting' || status === 'streaming'
    const lastActiveMs = toEpochMs(item.last_active ?? item.started_at)
    const quiet = status === 'working' && lastActiveMs > 0 && nowMs - lastActiveMs >= QUIET_TURN_MS
    const quietMinutes = quiet ? Math.max(1, Math.floor((nowMs - lastActiveMs) / 60000)) : 0

    const entry = ensure(storedId)
    entry.inMemory = true
    if (text(item.title)) entry.title = text(item.title)
    if (waiting) {
      entry.waiting = true
      entry.status = 'waiting'
      entry.quiet = false
      entry.quietMinutes = 0
    } else {
      if (working) entry.working = true
      if (!entry.waiting) {
        if (!entry.status || entry.status === 'idle') entry.status = status
        if (quiet && !entry.quiet) {
          entry.quiet = true
          entry.quietMinutes = quietMinutes
        } else if (quiet && quietMinutes > entry.quietMinutes) {
          entry.quietMinutes = quietMinutes
        }
      }
    }
  }

  for (const item of Array.isArray(rosterSessions) ? rosterSessions : []) {
    if (!item || typeof item !== 'object') continue
    const storedId = text(item.session_id)
    if (!storedId) continue
    const subagents = Math.max(0, Math.floor(Number(item.subagents) || 0))
    const background = Math.max(0, Math.floor(Number(item.background) || 0))
    const tasks = Array.isArray(item.tasks) ? item.tasks.filter(t => t && typeof t === 'object') : []
    if (!subagents && !background && tasks.length === 0) continue

    const entry = ensure(storedId)
    entry.subagents += subagents
    entry.background += background
    if (tasks.length) entry.tasks = [...entry.tasks, ...tasks]
  }

  const usageByStoredId = extras?.usageByStoredId
  if (usageByStoredId && typeof usageByStoredId === 'object') {
    for (const [rawId, usage] of Object.entries(usageByStoredId)) {
      const storedId = text(rawId)
      if (!storedId || !usage || typeof usage !== 'object') continue
      const warmUntilMs = toEpochMs(usage.cache_warm_until ?? usage.prompt_cache_warm_until)
      if (warmUntilMs > nowMs) {
        const entry = ensure(storedId)
        if (warmUntilMs > entry.cacheWarmUntilMs) {
          entry.cacheWarmUntilMs = warmUntilMs
          entry.hotCache = true
          entry.hotCacheMinutes = Math.max(1, Math.ceil((warmUntilMs - nowMs) / 60000))
        }
      }
    }
  }

  const rawAgents = extras?.statusSnapshot && typeof extras.statusSnapshot === 'object'
    ? extras.statusSnapshot.active_agents
    : null
  const activeAgents = rawAgents !== null && rawAgents !== undefined && Number.isFinite(Number(rawAgents))
    ? Math.max(0, Math.floor(Number(rawAgents)))
    : null

  const counts = {
    activeAgents,
    waiting: 0,
    working: 0,
    quiet: 0,
    inMemory: 0,
    subagents: 0,
    background: 0,
    hotCaches: 0
  }
  const details = { waitingTitles: [], workingTitles: [], quietTitles: [], subagentGoals: [], hotCacheTitles: [] }

  for (const [id, entry] of Object.entries(byStoredId)) {
    const label = entry.title || id
    if (entry.inMemory) counts.inMemory += 1
    if (entry.waiting) {
      counts.waiting += 1
      details.waitingTitles.push(label)
    } else if (entry.working) {
      counts.working += 1
      details.workingTitles.push(label)
      if (entry.quiet) {
        counts.quiet += 1
        details.quietTitles.push(`${label} (${entry.quietMinutes}m)`)
      }
    }
    if (entry.subagents > 0) {
      counts.subagents += entry.subagents
      for (const task of entry.tasks) {
        const goal = text(task.goal)
        if (goal) details.subagentGoals.push(goal)
      }
    }
    if (entry.background > 0) counts.background += entry.background
    if (entry.hotCache) {
      counts.hotCaches += 1
      details.hotCacheTitles.push(`${label} (~${entry.hotCacheMinutes}m)`)
    }
  }

  return {
    route: normalizeRoute(route),
    counts,
    details,
    byStoredId,
    fetchedAt: nowMs
  }
}

async function fetchLiveActivity(route, transportHost = host, nowMs = Date.now()) {
  const normalized = normalizeRoute(route)
  if (!normalized) throw new Error('Profile route unavailable')

  const statusPromise = typeof transportHost?.status === 'function' && isWindowMachineRoute(normalized)
    ? Promise.resolve().then(() => transportHost.status())
    : Promise.reject(new Error('status_unavailable'))

  const [activeRes, rosterRes, statusRes] = await Promise.allSettled([
    requestForRoute(normalized, 'session.active_list', {}, transportHost),
    requestForRoute(normalized, 'subagent.roster', {}, transportHost),
    statusPromise
  ])

  if (activeRes.status === 'rejected' && rosterRes.status === 'rejected') {
    throw activeRes.reason
  }

  const activeAvailable = activeRes.status === 'fulfilled'
  const rosterAvailable = rosterRes.status === 'fulfilled'
  const statusAvailable = statusRes.status === 'fulfilled' && Boolean(statusRes.value && typeof statusRes.value === 'object')
  const activeSessions = activeAvailable && Array.isArray(activeRes.value?.sessions) ? activeRes.value.sessions : []
  const rosterSessions = rosterAvailable && Array.isArray(rosterRes.value?.sessions) ? rosterRes.value.sessions : []
  const statusSnapshot = statusAvailable ? statusRes.value : null

  // Prompt-cache warmth: read what the events recorded for this route's live sessions. No RPC.
  const usageByStoredId = Object.create(null)
  for (const item of activeSessions) {
    const runtimeId = text(item?.id)
    if (!runtimeId || !cacheWarmByRuntimeId.has(runtimeId)) continue
    const storedId = text(item.session_key) || runtimeId
    const warmUntil = cacheWarmByRuntimeId.get(runtimeId)
    const known = usageByStoredId[storedId]
    if (!known || warmUntil > known.cache_warm_until) usageByStoredId[storedId] = { cache_warm_until: warmUntil }
  }

  return {
    ...summarizeLiveActivity(activeSessions, rosterSessions, nowMs, normalized, { usageByStoredId, statusSnapshot }),
    activeAvailable,
    rosterAvailable,
    statusAvailable
  }
}

function liveActivityQuery(route, transportHost = host) {
  const normalized = normalizeRoute(route)
  return {
    queryKey: queryKey('live-activity', normalized),
    queryFn: () => fetchLiveActivity(normalized, transportHost),
    enabled: Boolean(normalized),
    refetchInterval: LIVE_ACTIVITY_POLL_MS,
    staleTime: 5000,
    retry: false
  }
}

function liveStatusForRow(liveActivity, route, sessionId) {
  const id = text(sessionId)
  if (!id || !liveActivity?.byStoredId || !liveActivity.route || !route) return null
  if (routeKey(route) !== routeKey(liveActivity.route)) return null
  return liveActivity.byStoredId[id] || null
}

function formatListTooltip(prefix, items) {
  if (!items || items.length === 0) return prefix
  const shown = items.slice(0, 4).join(', ')
  const extra = items.length > 4 ? ` (+${items.length - 4})` : ''
  return `${prefix}: ${shown}${extra}`
}

function formatLiveActivityParts(liveActivity) {
  const c = liveActivity?.counts
  if (!c) return []
  const d = liveActivity.details || {}
  const parts = []
  const hasActive = (c.activeAgents > 0) || c.waiting > 0 || c.working > 0 || c.subagents > 0 || c.background > 0

  if (c.waiting > 0) {
    parts.push({
      id: 'waiting',
      icon: 'bell-dot',
      text: `${c.waiting} needs you`,
      title: formatListTooltip('Waiting for your decision or answer', d.waitingTitles),
      tone: 'warning'
    })
  }
  if (c.activeAgents > 0) {
    parts.push({
      id: 'agents',
      icon: 'robot',
      text: `${c.activeAgents} agent${c.activeAgents === 1 ? '' : 's'}`,
      title: `${c.activeAgents} active agent run${c.activeAgents === 1 ? '' : 's'} reported by the gateway`,
      tone: 'accent'
    })
  }
  if (c.working > 0) {
    parts.push({
      id: 'working',
      icon: 'dot-accent',
      text: `${c.working} running`,
      title: formatListTooltip('Turns in progress', d.workingTitles),
      tone: 'accent'
    })
  }
  if (c.quiet > 0) {
    parts.push({
      id: 'quiet',
      icon: 'clock',
      text: `${c.quiet} quiet`,
      title: formatListTooltip('Running turn silent for 5+ min', d.quietTitles),
      tone: 'muted'
    })
  }
  if (c.subagents > 0) {
    parts.push({
      id: 'subagents',
      icon: 'agent',
      text: `${c.subagents} subagent${c.subagents === 1 ? '' : 's'}`,
      title: formatListTooltip(`${c.subagents} subagent${c.subagents === 1 ? '' : 's'} running`, d.subagentGoals),
      tone: 'accent'
    })
  }
  if (c.background > 0) {
    parts.push({
      id: 'background',
      icon: 'terminal',
      text: `${c.background} bg`,
      title: `${c.background} background process${c.background === 1 ? '' : 'es'} running`,
      tone: 'secondary'
    })
  }
  if (!hasActive) {
    parts.push({
      id: 'idle',
      icon: null,
      text: 'Idle',
      title: 'No active turns or background work on this agent',
      tone: 'quaternary'
    })
  }
  if (c.hotCaches > 0) {
    parts.push({
      id: 'hot-cache',
      icon: 'flame',
      text: `${c.hotCaches} hot`,
      title: formatListTooltip(`${c.hotCaches} session${c.hotCaches === 1 ? '' : 's'} with a hot prompt cache`, d.hotCacheTitles),
      tone: 'success'
    })
  }
  if (c.inMemory > 0) {
    parts.push({
      id: 'in-memory',
      icon: null,
      text: `${c.inMemory} live`,
      title: `${c.inMemory} concurrent session${c.inMemory === 1 ? '' : 's'} in gateway memory`,
      tone: 'quaternary'
    })
  }
  return parts
}

// The all-agents list is the front door when this Desktop can read it; older builds open on Projects.
const viewAtom = atom(typeof host?.listPersistedSessions === 'function' ? 'all' : 'projects')
const queryAtom = atom('')
const browseStateAtom = atom({ manual: false, selected: null, unavailable: null })
// Stand-in for a Desktop that has no focused-busy flag, so SessionRow can read
// one atom on every render instead of calling a hook only for the focused row.
const idleBusyAtom = atom(false)

// WhereDialog state atom: { open: boolean, route: any }
const whereStateAtom = atom({ open: false, route: null })

// Derived whereOpenAtom convenience
const whereOpenAtom = {
  get: () => Boolean(whereStateAtom.get()?.open),
  set: (val) => {
    const cur = whereStateAtom.get() || { open: false, route: null }
    whereStateAtom.set({ ...cur, open: Boolean(val) })
  }
}

function openWhereDialog(route = null) {
  whereStateAtom.set({ open: true, route: route ?? null })
}

function closeWhereDialog() {
  whereStateAtom.set({ open: false, route: null })
}

function readAtom(value) {
  return value && typeof value.get === 'function' ? value.get() : value
}

function focusedOwner() {
  if (!host.state.focusedSessionOwner) return activeOwner()
  // A present-but-null owner is deliberately ambiguous/unresolved in the SDK;
  // do not reinterpret it as the active route when duplicate ids may exist.
  const owner = readAtom(host.state.focusedSessionOwner)
  return owner && text(owner.profile) ? owner : null
}

function invalidateRoute(route) {
  queryClient.invalidateQueries({ queryKey: queryKey('sessions', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('projects-tree', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('projects-list', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('project-sessions', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('live-activity', route) })
  // The All agents list shows this route's chats too.
  queryClient.invalidateQueries({ queryKey: ALL_RECENT_KEY })
}

function setView(view) {
  if (view === 'sessions' || view === 'projects' || view === 'all') {
    viewAtom.set(view)
    // Bulk selection belongs to one agent; the all-agents list has none.
    if (view === 'all') setSelectMode(false)
  }
}

// Track focused session from location hash
function focusIdFromLocation() {
  if (typeof window === 'undefined') return ''
  const raw = (window.location.hash || '').slice(1) || '/'
  const path = raw.split('?')[0]
  if (path === '/' || path.startsWith('/settings') || path.startsWith('/command-center') || path.startsWith('/navigator')) {
    return ''
  }
  const id = path.slice(1)
  return id && !id.includes('/') ? decodeURIComponent(id) : ''
}

const focusAtom = atom(typeof window !== 'undefined' ? focusIdFromLocation() : '')

if (typeof window !== 'undefined') {
  const sync = () => focusAtom.set(focusIdFromLocation())
  window.addEventListener('hashchange', sync)
  window.addEventListener('popstate', sync)
}

function timeAgo(seconds) {
  if (!seconds) return ''
  const mins = Math.max(0, Math.floor((Date.now() / 1000 - seconds) / 60))
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  return `${Math.floor(days / 30)}mo`
}

function formatTokens(tokens) {
  if (!tokens) return '0'
  if (tokens >= 1_000_000) return (tokens / 1_000_000).toFixed(1) + 'M'
  if (tokens >= 1_000) return (tokens / 1_000).toFixed(0) + 'k'
  return String(tokens)
}

// ── Shared UI Tokens & Styles ─────────────────────────────────────────────

const hintStyle = 'text-[0.75rem] leading-snug text-(--ui-text-quaternary)'
const rowBtn =
  'group relative flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] ' +
  'text-(--ui-text-primary) transition-colors hover:bg-(--chrome-action-hover)'
const rowBtnActive =
  rowBtn + ' bg-(--chrome-action-hover) font-medium border-l-2 border-(--ui-accent)'
const chipBtn =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-(--ui-stroke-secondary) ' +
  'text-(--ui-text-secondary) transition-colors hover:bg-(--chrome-action-hover) ' +
  'hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40'
const segActive = 'shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium'
const segIdle =
  'shrink-0 rounded-md px-2.5 py-1 text-[0.75rem] font-medium text-(--ui-text-secondary) hover:bg-(--chrome-action-hover)'
// The active segment wears Desktop's own active-control tint, like the sidebar's
// active row. It is set inline: the app's stylesheet holds only the utility classes
// its own source uses, so a class that only this plugin uses may produce no CSS.
const segActiveStyle = {
  backgroundColor: 'var(--ui-control-active-background, var(--chrome-action-hover))',
  color: 'var(--ui-text-primary)'
}

const selectBoxOnStyle = {
  backgroundColor: 'var(--ui-control-active-background, var(--chrome-action-hover))',
  borderColor: 'var(--ui-accent)',
  color: 'var(--ui-accent)'
}

// Props for one segment of a segmented control, so every control wears the same colours.
function segmentProps(active) {
  return active ? { className: segActive, style: segActiveStyle } : { className: segIdle }
}

function IconOr({ icon, glyph }) {
  const Cmp = icons?.[icon]
  return Cmp ? jsx(Cmp, { className: 'h-3.5 w-3.5 shrink-0' }) : jsx('span', { className: 'text-xs shrink-0', children: glyph })
}

// ── Session Context Menu Actions & Storage Helpers ──────────────────────────

// Navigator state (pins, colours, unread marks, tags) lives in the plugin's own
// namespaced store, ctx.storage, and nowhere else. The real sidebar's pin and
// colour are only ever changed through the public host.sessions verbs, and only
// for the profile the Desktop window is actually showing.

function createMemoryStorage() {
  const map = new Map()
  return {
    get: (key, fallback) => (map.has(key) ? JSON.parse(map.get(key)) : fallback),
    set: (key, value) => { map.set(key, JSON.stringify(value)) },
    remove: (key) => { map.delete(key) }
  }
}

// Wraps a storage with a read-through cache: a row asks for its pin / unread /
// colour / tags on every render, and ctx.storage parses JSON on every get, so
// 500 rows meant thousands of parses. Writes update the cache; clear() drops it
// (another window changed the stored value).
// Desktop drops a write that does not fit (or is not allowed) without an error, so
// set() reads the value back and throws: a change that is not stored must not look saved.
function withReadCache(storage) {
  const cache = new Map()
  return {
    get(key, fallback) {
      if (!cache.has(key)) cache.set(key, storage.get(key, null))
      const value = cache.get(key)
      return value === null || value === undefined ? fallback : value
    },
    set(key, value) {
      storage.set(key, value)
      if (JSON.stringify(storage.get(key, null)) !== JSON.stringify(value)) {
        cache.delete(key)
        throw new Error('Desktop storage is full or blocked, so Navigator could not save this change.')
      }
      cache.set(key, value)
    },
    remove(key) {
      storage.remove(key)
      cache.set(key, null)
    },
    clear() {
      cache.clear()
    }
  }
}

// Replaced by ctx.storage in register(). The in-memory default keeps helpers
// usable before registration and in tests.
let pluginStorage = withReadCache(createMemoryStorage())
let pluginOs = null
// Routes whose legacy localStorage tags were already looked for this session.
const legacyTagsChecked = new Set()
// Routes whose legacy tags could not be stored yet: the legacy copy is the only one.
const legacyTagsUnsaved = new Set()

function setPluginContext(ctx) {
  if (ctx?.storage) {
    pluginStorage = withReadCache(ctx.storage)
    legacyTagsChecked.clear()
    legacyTagsUnsaved.clear()
    tagsMapCache.clear()
  }
  pluginOs = ctx?.os ?? null
}

function setPluginStorage(storage) {
  pluginStorage = withReadCache(storage || createMemoryStorage())
  legacyTagsChecked.clear()
  legacyTagsUnsaved.clear()
  tagsMapCache.clear()
}

// Is this route the profile the Desktop window is showing right now? Only then
// can host.sessions.* address its sidebar rows.
function isActiveRoute(route) {
  const normalized = normalizeRoute(route)
  const owner = activeOwner()
  if (!normalized || !owner) return false
  if (isLegacyRoute(normalized)) return normalized.profile === text(owner.profile)
  return normalized.connectionId === text(owner.connectionId) && normalized.profile === text(owner.profile)
}

// The registry id of the connection the Desktop window is on. Desktop can publish none
// in `host.state.connectionId` for its primary path; `host.activeConnectionId()` (the
// connection `host.request` hits) still names it.
function windowConnectionId() {
  const published = text(activeOwner()?.connectionId)
  if (published) return published
  try {
    return typeof host.activeConnectionId === 'function' ? text(host.activeConnectionId()) : ''
  } catch {
    return ''
  }
}

// Is this route on the machine the Desktop window is connected to? Desktop keeps one
// live status store (what SessionStatusDot reads), keyed by stored chat id and fed from
// that machine: a local or legacy route, or a route on the window's own connection.
// A chat on another connected machine has no entry there.
function isWindowMachineRoute(route) {
  const normalized = normalizeRoute(route)
  if (!normalized) return false
  if (isLocalRoute(normalized)) return true
  return normalized.connectionId === windowConnectionId()
}

async function copyText(value) {
  try {
    if (pluginOs?.writeClipboard && (await pluginOs.writeClipboard(value))) return true
  } catch {
    // fall through to the web clipboard
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // reported by the caller
  }
  return false
}

async function copyWithToast(value, label) {
  const ok = await copyText(value)
  if (ok) host.notify({ kind: 'success', message: `${label} copied to clipboard` })
  else host.notifyError?.(new Error('Clipboard is unavailable'), `Failed to copy ${label.toLowerCase()}`)
  return ok
}

// For click handlers that write Navigator's own storage: a failed write is shown.
function reportStorageError(title, change) {
  try {
    change()
  } catch (err) {
    host.notifyError?.(err, title)
  }
}

function readIdList(route, base) {
  const key = storageKey(base, route)
  if (!key) return []
  const list = pluginStorage.get(key, [])
  return Array.isArray(list) ? list.filter(id => typeof id === 'string') : [] // filter() copies
}

function writeIdList(route, base, list) {
  const key = storageKey(base, route)
  if (!key) return false
  if (list.length) pluginStorage.set(key, list)
  else pluginStorage.remove(key)
  return true
}

function isSessionPinned(sessionId, session, route) {
  if (session?.pinned === true) return true
  return readIdList(route, 'pins').includes(sessionId)
}

function readColorMap(route) {
  const key = storageKey('colors', route)
  const map = key ? pluginStorage.get(key, {}) : {}
  return map && typeof map === 'object' && !Array.isArray(map) ? { ...map } : {}
}

function getSessionColorOverride(sessionId, route) {
  return readColorMap(route)[sessionId] || null
}

function setSessionColorOverride(sessionId, color, route) {
  const key = storageKey('colors', route)
  if (!key) return
  const map = readColorMap(route)
  if (color) map[sessionId] = color
  else delete map[sessionId]
  if (Object.keys(map).length) pluginStorage.set(key, map)
  else pluginStorage.remove(key)
  if (isActiveRoute(route)) host.sessions?.setColor?.(sessionId, color || null)
}

async function toggleSessionPin(sessionId, currentlyPinned, route) {
  const list = readIdList(route, 'pins')
  const next = currentlyPinned
    ? list.filter(id => id !== sessionId)
    : [sessionId, ...list.filter(id => id !== sessionId)]
  if (!writeIdList(route, 'pins', next)) throw new Error('Navigator storage is unavailable.')
  if (isActiveRoute(route)) host.sessions?.pin?.(sessionId, !currentlyPinned)
  return !currentlyPinned
}

async function toggleSessionUnread(sessionId, currentlyUnread, route) {
  const list = readIdList(route, 'unread')
  const next = currentlyUnread
    ? list.filter(id => id !== sessionId)
    : [sessionId, ...list.filter(id => id !== sessionId)]
  if (!writeIdList(route, 'unread', next)) throw new Error('Navigator storage is unavailable.')
  return !currentlyUnread
}

// ─── Session Tags Storage & Utilities ────────────────────────────────────────

const TAGS_STORAGE_BASE = 'sessionTags'
// Pre-0.8.1 builds kept tags in the page's localStorage; read once, then removed.
const LEGACY_TAGS_STORAGE_BASE = 'hermes.desktop.sessionTags'
const TAG_MAX_LEN = 32
const TAGS_PER_SESSION_MAX = 16

const tagsRevisionAtom = atom(0)
let tagsRevisionCounter = 0
function bumpTagsRevision() {
  tagsRevisionCounter += 1
  tagsRevisionAtom.set(tagsRevisionCounter)
}

function normalizeTag(input) {
  if (input == null) return ''
  return String(input)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
    .slice(0, TAG_MAX_LEN)
    .replace(/-+$/, '')
}

function djb2Hash(str) {
  let hash = 5381
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) >>> 0
  }
  return hash
}

function tagColor(tag) {
  const t = normalizeTag(tag)
  if (!t) return 'var(--ui-text-quaternary)'
  const hue = djb2Hash(t) % 360
  return `hsl(${hue} 68% 58%)`
}

function tagColorSoft(color, percent = 16) {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

function tagsKey(route) {
  return storageKey(TAGS_STORAGE_BASE, route)
}

function sanitizeTagList(list) {
  if (!Array.isArray(list)) return []
  const out = []
  const seen = new Set()
  for (const item of list) {
    const n = normalizeTag(item)
    if (n && !seen.has(n)) {
      seen.add(n)
      out.push(n)
      if (out.length >= TAGS_PER_SESSION_MAX) break
    }
  }
  return out
}

function cleanTagsMap(raw) {
  const cleanMap = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [id, list] of Object.entries(raw)) {
      const clean = sanitizeTagList(list)
      if (clean.length) cleanMap[id] = clean
    }
  }
  return cleanMap
}

// One-shot import of tags a pre-0.8.1 build saved in localStorage: move them into
// ctx.storage, then delete the old entry so this never runs twice. When the new copy
// cannot be stored, the old entry stays, its tags still show, and the import runs again
// at the next read or is completed by the next tag change that is stored.
function migrateLegacyTags(route, key) {
  const legacyKey = storageKey(LEGACY_TAGS_STORAGE_BASE, route)
  if (!legacyKey || typeof window === 'undefined') return {}
  let migrated
  try {
    const raw = window.localStorage?.getItem(legacyKey)
    if (!raw) return {}
    migrated = cleanTagsMap(JSON.parse(raw))
  } catch {
    return {}
  }
  try {
    if (Object.keys(migrated).length) pluginStorage.set(key, migrated)
  } catch {
    legacyTagsUnsaved.add(key)
    legacyTagsChecked.delete(key)
    return migrated
  }
  dropLegacyTags(route, key)
  return migrated
}

function dropLegacyTags(route, key) {
  legacyTagsUnsaved.delete(key)
  try {
    window.localStorage.removeItem(storageKey(LEGACY_TAGS_STORAGE_BASE, route))
  } catch {
    // The stored copy wins from now on.
  }
}

// Parsed + sanitised tags per route. Rows ask for their tags on every render, so
// reading ctx.storage (a JSON.parse of the whole map) per row made a 500-row
// Timeline quadratic. The cache is dropped on every write and whenever another
// window changes the stored value; treat what tagsMapFor returns as read-only.
const tagsMapCache = new Map()
const NO_TAGS = Object.freeze({})

function invalidateTagsCache() {
  tagsMapCache.clear()
  pluginStorage.clear()
}

function tagsMapFor(route) {
  const key = tagsKey(route)
  if (!key) return NO_TAGS
  let map = tagsMapCache.get(key)
  if (!map) {
    const stored = pluginStorage.get(key, null)
    if (stored !== null) map = cleanTagsMap(stored)
    else if (legacyTagsChecked.has(key)) map = {}
    else {
      legacyTagsChecked.add(key)
      map = migrateLegacyTags(route, key)
    }
    tagsMapCache.set(key, map)
  }
  return map
}

// A private copy for callers that edit the map before writing it back.
function readSessionTagsMap(route) {
  return { ...tagsMapFor(route) }
}

function writeSessionTagsMap(route, map) {
  const key = tagsKey(route)
  if (!key) return
  const cleanMap = cleanTagsMap(map)
  if (Object.keys(cleanMap).length) pluginStorage.set(key, cleanMap)
  else pluginStorage.remove(key)
  // This write holds the legacy tags too, or the user removed them.
  if (legacyTagsUnsaved.has(key)) {
    dropLegacyTags(route, key)
    legacyTagsChecked.add(key)
  }
  tagsMapCache.set(key, cleanMap)
  bumpTagsRevision()
}

function getSessionTags(sessionId, route) {
  if (!sessionId) return []
  return tagsMapFor(route)[sessionId] || []
}

function setSessionTags(sessionId, tags, route) {
  if (!sessionId) return
  const map = readSessionTagsMap(route)
  const clean = sanitizeTagList(tags)
  if (clean.length === 0) {
    delete map[sessionId]
  } else {
    map[sessionId] = clean
  }
  writeSessionTagsMap(route, map)
}

function addSessionTag(sessionId, tag, route) {
  const n = normalizeTag(tag)
  if (!sessionId || !n) return false
  const cur = getSessionTags(sessionId, route)
  if (cur.includes(n)) return true
  if (cur.length >= TAGS_PER_SESSION_MAX) return false
  setSessionTags(sessionId, [...cur, n], route)
  return true
}

function removeSessionTag(sessionId, tag, route) {
  const n = normalizeTag(tag)
  if (!sessionId || !n) return
  const cur = getSessionTags(sessionId, route)
  if (!cur.includes(n)) return
  setSessionTags(sessionId, cur.filter(t => t !== n), route)
}

function toggleSessionTag(sessionId, tag, route) {
  const n = normalizeTag(tag)
  if (!sessionId || !n) return
  const cur = getSessionTags(sessionId, route)
  reportStorageError('Failed to change the tag', () => {
    if (cur.includes(n)) removeSessionTag(sessionId, n, route)
    else addSessionTag(sessionId, n, route)
  })
}

function getAllRouteTags(route) {
  const map = tagsMapFor(route)
  const s = new Set()
  for (const tags of Object.values(map)) {
    for (const t of tags) s.add(t)
  }
  return [...s].sort()
}

// ─── Query Parsing & Filter Matching ─────────────────────────────────────────

function parseSessionQuery(query) {
  const q = String(query || '').trim()
  if (!q) return { tags: [], text: [] }
  const tags = []
  const text = []
  const parts = q.split(/\s+/)
  for (const part of parts) {
    if (!part) continue
    if (part.startsWith('#')) {
      const t = normalizeTag(part.slice(1))
      if (t && !tags.includes(t)) tags.push(t)
    } else {
      text.push(part.toLowerCase())
    }
  }
  return { tags, text }
}

function matchesSessionFilter(session, query, tags, legacyMatch) {
  const q = String(query || '').trim()
  if (!q) return true
  const { tags: reqTags, text } = parseSessionQuery(q)

  if (reqTags.length > 0) {
    const sessionTags = tags || []
    for (const t of reqTags) {
      if (!sessionTags.includes(t)) return false
    }
  }

  if (text.length > 0) {
    if (typeof legacyMatch === 'function') {
      return legacyMatch(session, text.join(' '))
    }
    const searchable = `${session?.title || ''} ${session?.preview || ''} ${session?.id || ''}`.toLowerCase()
    for (const term of text) {
      if (!searchable.includes(term)) return false
    }
  }

  return true
}

function toggleTagInQuery(query, tag) {
  const n = normalizeTag(tag)
  if (!n) return query || ''
  const { tags, text } = parseSessionQuery(query || '')
  const idx = tags.indexOf(n)
  if (idx >= 0) {
    tags.splice(idx, 1)
  } else {
    tags.push(n)
  }
  const parts = [...text, ...tags.map(t => `#${t}`)]
  return parts.join(' ')
}

// ─── Saved Views ─────────────────────────────────────────────────────────────
//
// A saved view is a named search: the filter text (with any #tags) plus the
// Projects/Timeline mode it was saved in. Stored per profile route in
// ctx.storage because tags are per route, so a view's #tags only mean something
// on the profile that owns them.

const VIEWS_MAX = 20
const VIEW_NAME_MAX = 32

const viewsRevisionAtom = atom(0)
let viewsRevisionCounter = 0
function bumpViewsRevision() {
  viewsRevisionCounter += 1
  viewsRevisionAtom.set(viewsRevisionCounter)
}

function normalizeViewName(input) {
  return String(input ?? '').replace(/\s+/g, ' ').trim().slice(0, VIEW_NAME_MAX).trim()
}

function normalizeViewQuery(input) {
  return String(input ?? '').replace(/\s+/g, ' ').trim()
}

function normalizeViewMode(mode) {
  return mode === 'sessions' ? 'sessions' : 'projects'
}

function suggestViewName(query) {
  return normalizeViewName(normalizeViewQuery(query).replace(/#/g, ''))
}

// Storage is user-editable and cross-window, so never trust its shape.
function sanitizeViews(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const views = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const name = normalizeViewName(raw.name)
    const query = normalizeViewQuery(raw.query)
    const id = typeof raw.id === 'string' ? raw.id : ''
    if (!name || !query || !id || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    views.push({ id, name, query, mode: normalizeViewMode(raw.mode) })
    if (views.length >= VIEWS_MAX) break
  }
  return views
}

function viewsKey(route) {
  return storageKey('views', route)
}

function getSavedViews(route) {
  const key = viewsKey(route)
  return key ? sanitizeViews(pluginStorage.get(key, [])) : []
}

function writeSavedViews(route, views) {
  const key = viewsKey(route)
  if (!key) return false
  if (views.length) pluginStorage.set(key, views)
  else pluginStorage.remove(key)
  bumpViewsRevision()
  return true
}

let viewIdCounter = 0
function newViewId() {
  viewIdCounter += 1
  return `v${Date.now().toString(36)}${viewIdCounter.toString(36)}`
}

// Saving under an existing name (any case) updates that view in place, so
// "re-save to change what it filters" works without a separate edit flow.
function saveView(route, { name, query, mode } = {}) {
  const cleanName = normalizeViewName(name)
  const cleanQuery = normalizeViewQuery(query)
  if (!viewsKey(route)) return { ok: false, reason: 'unavailable' }
  if (!cleanName) return { ok: false, reason: 'name' }
  if (!cleanQuery) return { ok: false, reason: 'query' }

  const views = getSavedViews(route)
  const existing = views.findIndex(v => v.name.toLowerCase() === cleanName.toLowerCase())
  const view = {
    id: existing >= 0 ? views[existing].id : newViewId(),
    name: cleanName,
    query: cleanQuery,
    mode: normalizeViewMode(mode)
  }
  if (existing >= 0) views[existing] = view
  else if (views.length >= VIEWS_MAX) return { ok: false, reason: 'limit' }
  else views.push(view)

  try {
    writeSavedViews(route, views)
  } catch {
    return { ok: false, reason: 'storage' }
  }
  return { ok: true, view, replaced: existing >= 0 }
}

function deleteView(route, id) {
  const views = getSavedViews(route)
  const next = views.filter(v => v.id !== id)
  if (next.length === views.length) return false
  writeSavedViews(route, next)
  return true
}

function viewIsActive(view, query, mode) {
  return (
    normalizeViewQuery(query).toLowerCase() === view.query.toLowerCase() &&
    normalizeViewMode(mode) === view.mode
  )
}

function applyView(view) {
  queryAtom.set(view.query)
  setView(view.mode)
}

function summarizeSaveView(result, name) {
  if (result.ok) {
    return { kind: 'success', message: `${result.replaced ? 'Updated' : 'Saved'} view “${result.view.name}”` }
  }
  const reasons = {
    name: 'Give the view a name',
    query: 'Type a filter or pick a tag first',
    limit: `You can keep up to ${VIEWS_MAX} views. Delete one first`,
    unavailable: 'Views are unavailable for this profile',
    storage: 'Desktop storage is full or blocked, so the view was not saved'
  }
  return { kind: 'error', message: reasons[result.reason] || `Could not save “${normalizeViewName(name)}”` }
}

function SaveViewDialog({ open, onOpenChange, route, query, mode }) {
  const [name, setName] = useState(() => suggestViewName(query))
  const submit = () => {
    const result = saveView(route, { name, query, mode })
    host.notify(summarizeSaveView(result, name))
    if (result.ok) onOpenChange(false)
    return result
  }
  return jsx(Dialog, {
    open,
    onOpenChange,
    children: jsxs(DialogContent, {
      className: 'max-w-sm p-4',
      children: [
        jsxs(DialogHeader, {
          children: [
            jsx(DialogTitle, { children: 'Save view' }),
            jsx('p', {
              className: 'mt-0.5 text-xs text-(--ui-text-quaternary) break-words',
              children: `${normalizeViewMode(mode) === 'sessions' ? 'Timeline' : 'Projects'} · ${normalizeViewQuery(query)}`
            })
          ]
        }),
        jsx(Input, {
          autoFocus: true,
          placeholder: 'View name…',
          value: name,
          maxLength: VIEW_NAME_MAX,
          onChange: (e) => setName(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter' && !e.nativeEvent?.isComposing) {
              e.preventDefault()
              submit()
            }
          },
          className: 'mt-2 w-full text-xs'
        }),
        jsxs(DialogFooter, {
          className: 'mt-3 pt-2 border-t border-(--ui-stroke-secondary) flex justify-end gap-1.5',
          children: [
            jsx(Button, { type: 'button', variant: 'ghost', onClick: () => onOpenChange(false), children: 'Cancel' }),
            jsx(Button, { type: 'button', disabled: !normalizeViewName(name), onClick: submit, children: 'Save' })
          ]
        })
      ]
    })
  })
}

function SavedViewsBar({ route, className }) {
  useValue(viewsRevisionAtom)
  const query = useValue(queryAtom)
  const mode = useValue(viewAtom)
  const [saveOpen, setSaveOpen] = useState(false)
  if (!route) return null

  const views = getSavedViews(route)
  const canSave = Boolean(normalizeViewQuery(query)) && !views.some(v => viewIsActive(v, query, mode))
  if (!views.length && !canSave) return null

  return jsxs('div', {
    className: `flex items-center gap-1 overflow-x-auto py-0.5 no-scrollbar ${className || ''}`.trim(),
    role: 'group',
    'aria-label': 'Saved views',
    children: [
      jsx('span', {
        className: 'shrink-0 text-[0.625rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
        children: 'Views:'
      }),
      ...views.map(view => {
        const active = viewIsActive(view, query, mode)
        return jsxs('span', {
          key: view.id,
          className: `inline-flex shrink-0 items-center rounded-md border text-[0.6875rem] ${active ? 'border-(--ui-accent) bg-(--ui-accent)/15 text-(--ui-text-primary)' : 'border-(--ui-stroke-secondary) text-(--ui-text-secondary)'}`,
          children: [
            jsx('button', {
              type: 'button',
              className: 'rounded-l-md px-1.5 py-0.5 hover:bg-(--chrome-action-hover)',
              'aria-pressed': active,
              title: `${view.mode === 'sessions' ? 'Timeline' : 'Projects'} · ${view.query}`,
              onClick: () => applyView(view),
              children: view.name
            }),
            jsx('button', {
              type: 'button',
              className: 'rounded-r-md px-1 py-0.5 text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover) hover:text-(--ui-text-primary)',
              'aria-label': `Delete view ${view.name}`,
              title: 'Delete view',
              onClick: () => reportStorageError('Failed to delete the view', () => {
                deleteView(route, view.id)
                host.notify({ kind: 'info', message: `Deleted view “${view.name}”` })
              }),
              children: '×'
            })
          ]
        })
      }),
      canSave ? jsxs('button', {
        type: 'button',
        className: 'inline-flex shrink-0 items-center gap-1 rounded-md border border-dashed border-(--ui-stroke-secondary) px-1.5 py-0.5 text-[0.6875rem] text-(--ui-text-secondary) hover:bg-(--chrome-action-hover) hover:text-(--ui-text-primary)',
        title: 'Save the current filter as a view',
        onClick: () => setSaveOpen(true),
        children: [jsx(Codicon, { name: 'bookmark', size: '0.75rem' }), jsx('span', { children: 'Save view' })]
      }) : null,
      saveOpen ? jsx(SaveViewDialog, { open: saveOpen, onOpenChange: setSaveOpen, route, query, mode }) : null
    ]
  })
}

// ─── Tag UI Components ───────────────────────────────────────────────────────

function TagPill({ tag, active = false, onClick, onRemove, className, title }) {
  const n = normalizeTag(tag)
  if (!n) return null
  const color = tagColor(n)
  const bg = tagColorSoft(color, active ? 28 : 14)

  const handleClick = (e) => {
    if (onClick) {
      e.stopPropagation()
      onClick(n)
    }
  }

  return jsxs('span', {
    role: onClick ? 'button' : undefined,
    tabIndex: onClick ? 0 : undefined,
    onClick: handleClick,
    title: title || (active ? `Active tag filter: #${n}` : `Filter by #${n}`),
    className: `inline-flex items-center gap-1 rounded-[3px] px-1.5 py-0.2 text-[0.625rem] font-medium leading-none select-none transition-colors border ${
      active
        ? 'border-(--ui-accent) text-(--ui-text-primary)'
        : 'border-transparent text-(--ui-text-secondary) hover:text-(--ui-text-primary)'
    } ${onClick ? 'cursor-pointer hover:bg-(--chrome-action-hover)' : ''} ${className || ''}`.trim(),
    style: {
      backgroundColor: bg,
      borderColor: active ? color : undefined,
      color: active ? color : undefined
    },
    children: [
      jsx('span', {
        className: 'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
        style: { backgroundColor: color }
      }),
      jsx('span', { className: 'truncate max-w-[80px]', children: n }),
      onRemove ? jsx('button', {
        type: 'button',
        title: `Remove tag ${n}`,
        className: 'hover:text-destructive p-0.5 leading-none',
        onClick: (e) => {
          e.stopPropagation()
          onRemove(n)
        },
        children: '×'
      }) : null
    ]
  })
}

function SessionTagBadges({ tags, maxVisible = 2, onTagClick, className }) {
  if (!tags || !tags.length) return null
  const visible = tags.slice(0, maxVisible)
  const hiddenCount = tags.length - visible.length

  return jsxs('div', {
    className: `inline-flex items-center gap-1 shrink-0 ${className || ''}`.trim(),
    children: [
      visible.map(t => jsx(TagPill, {
        tag: t,
        onClick: onTagClick
      }, t)),
      hiddenCount > 0 ? jsx('span', {
        className: 'text-[0.625rem] font-medium text-(--ui-text-quaternary) tabular-nums',
        title: tags.slice(maxVisible).join(', '),
        children: `+${hiddenCount}`
      }) : null
    ]
  })
}

function TagFilterBar({ route, className }) {
  useValue(tagsRevisionAtom)
  const currentQuery = useValue(queryAtom)
  const { tags: activeTags } = parseSessionQuery(currentQuery)
  const availableTags = getAllRouteTags(route)

  if (!availableTags || availableTags.length === 0) return null

  const handleTagToggle = (tag) => {
    const next = toggleTagInQuery(currentQuery, tag)
    queryAtom.set(next)
  }

  return jsxs('div', {
    className: `flex items-center gap-1 overflow-x-auto py-1 px-0.5 no-scrollbar ${className || ''}`.trim(),
    children: [
      jsx('span', {
        className: 'text-[0.625rem] font-semibold text-(--ui-text-quaternary) uppercase tracking-wider shrink-0 pl-1',
        children: 'Tags:'
      }),
      availableTags.map(t => jsx(TagPill, {
        tag: t,
        active: activeTags.includes(t),
        onClick: () => handleTagToggle(t)
      }, t))
    ]
  })
}

function TagDialog({ open, onOpenChange, session, route }) {
  useValue(tagsRevisionAtom)
  const [inputVal, setInputVal] = useState('')
  const sessionId = session?.id
  const assignedTags = open && sessionId ? getSessionTags(sessionId, route) : []
  const availableTags = open ? getAllRouteTags(route) : []

  const handleAdd = (tagToAdd) => {
    const n = normalizeTag(tagToAdd || inputVal)
    if (!n || !sessionId) return
    reportStorageError('Failed to save the tag', () => {
      addSessionTag(sessionId, n, route)
      setInputVal('')
    })
  }

  const handleRemove = (tagToRemove) => {
    if (!sessionId) return
    reportStorageError('Failed to remove the tag', () => removeSessionTag(sessionId, tagToRemove, route))
  }

  const handleToggle = (tagToToggle) => {
    if (!sessionId) return
    toggleSessionTag(sessionId, tagToToggle, route)
  }

  return jsx(Dialog, {
    open,
    onOpenChange: (val) => {
      onOpenChange(val)
      if (!val) setInputVal('')
    },
    children: jsxs(DialogContent, {
      className: 'max-w-sm p-4',
      children: [
        jsxs(DialogHeader, {
          children: [
            jsx(DialogTitle, { children: 'Manage Tags' }),
            jsx('p', {
              className: 'text-xs text-(--ui-text-quaternary) mt-0.5 truncate',
              children: session?.title || session?.preview || session?.id || 'Session'
            })
          ]
        }),

        // Assigned Tags
        jsxs('div', {
          className: 'mt-3 mb-2',
          children: [
            jsx('div', {
              className: 'text-xs font-semibold text-(--ui-text-secondary) mb-1.5',
              children: 'Assigned Tags'
            }),
            assignedTags.length === 0
              ? jsx('p', { className: 'text-xs text-(--ui-text-quaternary) italic', children: 'No tags assigned yet.' })
              : jsx('div', {
                  className: 'flex flex-wrap gap-1.5',
                  children: assignedTags.map(t => jsx(TagPill, {
                    tag: t,
                    active: true,
                    onRemove: () => handleRemove(t)
                  }, t))
                })
          ]
        }),

        // Add Tag Input
        jsxs('div', {
          className: 'mt-3 flex gap-1.5',
          children: [
            jsx(Input, {
              autoFocus: true,
              placeholder: 'New tag name…',
              value: inputVal,
              onChange: (e) => setInputVal(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  handleAdd()
                }
              },
              className: 'flex-1 text-xs'
            }),
            jsx(Button, {
              type: 'button',
              disabled: !inputVal.trim(),
              onClick: () => handleAdd(),
              children: 'Add'
            })
          ]
        }),

        // Quick Pick from existing route tags
        availableTags.filter(t => !assignedTags.includes(t)).length > 0 ? jsxs('div', {
          className: 'mt-3 border-t border-(--ui-stroke-secondary) pt-2',
          children: [
            jsx('div', {
              className: 'text-[0.6875rem] font-medium text-(--ui-text-quaternary) mb-1',
              children: 'Quick add existing tag:'
            }),
            jsx('div', {
              className: 'flex flex-wrap gap-1 max-h-24 overflow-y-auto',
              children: availableTags.filter(t => !assignedTags.includes(t)).map(t => jsx('button', {
                type: 'button',
                key: t,
                onClick: () => handleAdd(t),
                className: 'rounded border border-(--ui-stroke-secondary) px-1.5 py-0.5 text-xs text-(--ui-text-secondary) hover:text-(--ui-text-primary) hover:bg-(--chrome-action-hover) transition-colors',
                children: `+ ${t}`
              }))
            })
          ]
        }) : null,

        jsxs(DialogFooter, {
          className: 'mt-4 pt-2 border-t border-(--ui-stroke-secondary) flex justify-end',
          children: [
            jsx(Button, {
              type: 'button',
              variant: 'ghost',
              onClick: () => onOpenChange(false),
              children: 'Done'
            })
          ]
        })
      ]
    })
  })
}

function copySessionId(sessionId) {
  return copyWithToast(sessionId, 'Session ID')
}

async function mutateForRoute(route, method, params = {}) {
  clearRouteCatalogCache()
  return requestForRoute(route, method, params, host, undefined, { fresh: true })
}

async function openSessionSafely(route, sessionId, intent = 'in-place') {
  try {
    await openSessionForRoute(route, sessionId, intent)
  } catch (err) {
    host.notifyError?.(err, intent === 'window' ? 'Failed to open session in a new window' : 'Failed to open session')
  }
}

// A stored session (what the Navigator lists) has no runtime id until it is
// loaded, and the gateway's per-session calls (session.title, session.history)
// only accept runtime ids; sent a stored id they answer "session not found".
// withStoredSession borrows the live handle when the session is already open, and
// otherwise resumes it for the duration of `fn` and closes it again. It never closes a
// handle that somebody else uses: resuming a session that is already live returns the
// SAME runtime id, so closing it would end the user's open session.
async function withStoredSession(route, storedId, fn, { fresh = true } = {}) {
  const active = await requestForRoute(route, 'session.active_list', {}, host, undefined, { fresh })
  const open = (active?.sessions || []).find(row => row?.session_key === storedId)
  if (open?.id) {
    try {
      return await fn(open.id)
    } catch (error) {
      // On a shared (canonical) backend a chat can be live although this window never resumed
      // it. Desktop then refuses an edit before it sends anything: resume it and ask once more.
      if (!String(error?.message ?? error ?? '').includes('Session revision unavailable')) throw error
    }
  }

  const resumed = await requestForRoute(route, 'session.resume', { session_id: storedId, lazy: true })
  const runtimeId = resumed?.session_id
  if (!runtimeId) throw new Error('Could not open the session')
  try {
    return await fn(runtimeId)
  } finally {
    if (!open?.id) await closeBorrowedSession(route, runtimeId)
  }
}

// Ends a runtime that withStoredSession started, unless somebody opened the same chat in the
// meantime. The gateway stamps a new runtime with equal `started_at` and `last_active`, and each
// resume by a client moves `last_active`. Leaving every runtime open is not an option: it lives as
// long as this window's connection, and Delete then answers "cannot delete an active session".
async function closeBorrowedSession(route, runtimeId) {
  try {
    const active = await requestForRoute(route, 'session.active_list', {})
    const row = (active?.sessions || []).find(item => item?.id === runtimeId)
    // Without proof that the runtime is unused (a missing row or time), it stays open.
    if (!Number.isFinite(row?.last_active) || !(row.last_active <= row.started_at)) return
    await requestForRoute(route, 'session.close', { session_id: runtimeId })
  } catch {
    // Best effort: the backend ends the runtime when this window's connection closes.
  }
}

async function renameSession(session, route, title) {
  clearRouteCatalogCache()
  const result = await withStoredSession(route, session.id, runtimeId =>
    requestForRoute(route, 'session.title', { session_id: runtimeId, title })
  )
  invalidateRoute(route)
  return result
}

function fetchSessionMessages(session, route) {
  return withStoredSession(route, session.id, async runtimeId => {
    const history = await requestForRoute(route, 'session.history', { session_id: runtimeId })
    return history?.messages || []
  })
}

async function branchSession(session, route) {
  host.notify({ kind: 'info', message: 'Branching session…' })
  try {
    // branch_stored copies the transcript on the backend; it takes the stored id as parent_session_id.
    const result = await mutateForRoute(route, 'session.branch_stored', { parent_session_id: session.id })
    const newId = result?.stored_session_id
    if (!newId) throw new Error('Branch did not return a session id')
    invalidateRoute(route)
    await openSessionForRoute(route, newId)
    host.notify({ kind: 'success', message: 'Branched to new session' })
    return newId
  } catch (err) {
    host.notifyError?.(err, 'Failed to branch session')
    return null
  }
}

async function exportSession(session, route) {
  host.notify({ kind: 'info', message: 'Preparing session export…' })
  try {
    const messages = await fetchSessionMessages(session, route)
    const payload = {
      exported_at: new Date().toISOString(),
      session_id: session.id,
      title: session.title || null,
      session,
      message_count: messages.length,
      messages
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const downloadUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = downloadUrl
    const safeTitle = (session.title || 'session')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
    anchor.download = `${safeTitle || 'session'}-${session.id.slice(0, 8)}.json`
    anchor.click()
    URL.revokeObjectURL(downloadUrl)
    host.notify({ kind: 'success', message: 'Session exported successfully' })
  } catch (err) {
    host.notifyError?.(err, 'Failed to export session')
  }
}

async function moveSessionToProject(sessionId, project, route) {
  const targetCwd = (project?.path || project?.repos?.find(r => r.path)?.path || '').trim()
  if (!targetCwd) {
    host.notify({ kind: 'error', message: 'Target project has no directory path' })
    return
  }
  try {
    await mutateForRoute(route, 'session.workspace.move', { session_key: sessionId, cwd: targetCwd })
    invalidateRoute(route)
    host.notify({ kind: 'success', message: `Moved to ${project.label || project.name || project.id}` })
  } catch (err) {
    host.notifyError?.(err, 'Failed to move session to project')
  }
}

// A shared (canonical) backend takes an edit only with the chat's current revision, which a resume
// gives to Desktop. Desktop itself refuses when this window never resumed the chat ("Session
// revision unavailable"); the backend refuses an old revision ("revision_conflict"). Neither
// refusal changed anything, so it is safe to resume and ask again.
function needsResume(error) {
  return /Session revision unavailable|revision_conflict/.test(String(error?.message ?? error ?? ''))
}

// The one archive path, for the row menu and for the bulk action. `session.archive` is the flag
// behind Desktop's Archived chats. Never fall back to `session.set_hidden`: a hidden chat is in
// neither list. The stored id goes first, open chat or not: a resume and close would mark the chat
// ended, and `hermes sessions prune` selects ended chats.
async function archiveStoredSession(sessionId, route, { fresh = true } = {}) {
  const archive = (id, options) =>
    requestForRoute(route, 'session.archive', { session_id: id, archived: true }, host, undefined, options)
  try {
    return await archive(sessionId, { fresh })
  } catch (error) {
    if (!needsResume(error)) throw error
  }
  return withStoredSession(route, sessionId, runtimeId => archive(runtimeId), { fresh: false })
}

async function archiveSession(sessionId, route) {
  try {
    clearRouteCatalogCache()
    await archiveStoredSession(sessionId, route)
    invalidateRoute(route)
    host.notify({ kind: 'success', message: 'Session archived' })
  } catch (err) {
    host.notifyError?.(err, 'Failed to archive session')
  }
}

async function deleteSession(sessionId, route) {
  try {
    await mutateForRoute(route, 'session.delete', { session_id: sessionId })
    invalidateRoute(route)
    host.notify({ kind: 'success', message: 'Session deleted' })
    const owner = focusedOwner()
    if (focusedOnRoute(owner, route, focusAtom.get(), sessionId)) host.navigate('/')
  } catch (err) {
    host.notifyError?.(err, 'Failed to delete session')
  }
}

async function openSessionInNewWindow(sessionId, route) {
  await openSessionSafely(route, sessionId, 'window')
}

// ── Bulk Selection & Actions ─────────────────────────────────────────────────
//
// Selection is scoped to ONE profile route at a time: ids are stored with the
// routeKey they were picked under, so a selection can never leak into another
// profile's list and every bulk request goes to the route that owns the ids.

const EMPTY_SELECTION = { active: false, routeKey: '', ids: [] }
const selectionAtom = atom(EMPTY_SELECTION)

function selectionFor(state, route) {
  const key = route ? routeKey(route) : ''
  return key && state?.routeKey === key ? state.ids : []
}

function toggleSelection(state, route, sessionId) {
  const key = routeKey(route)
  if (!key || !sessionId) return state || EMPTY_SELECTION
  const base = selectionFor(state, route)
  const ids = base.includes(sessionId) ? base.filter(id => id !== sessionId) : [...base, sessionId]
  return { active: true, routeKey: key, ids }
}

function addToSelection(state, route, sessionIds) {
  const key = routeKey(route)
  if (!key) return state || EMPTY_SELECTION
  const ids = [...selectionFor(state, route)]
  for (const id of sessionIds || []) if (id && !ids.includes(id)) ids.push(id)
  return { active: true, routeKey: key, ids }
}

function removeFromSelection(state, route, sessionIds) {
  const key = routeKey(route)
  if (!key) return state || EMPTY_SELECTION
  const drop = new Set(sessionIds || [])
  return {
    active: Boolean(state?.active),
    routeKey: key,
    ids: selectionFor(state, route).filter(id => !drop.has(id))
  }
}

function setSelectMode(on) {
  selectionAtom.set(on ? { active: true, routeKey: '', ids: [] } : EMPTY_SELECTION)
}

function toggleSessionSelected(route, sessionId) {
  selectionAtom.set(toggleSelection(selectionAtom.get(), route, sessionId))
}

function selectSessions(route, sessionIds) {
  selectionAtom.set(addToSelection(selectionAtom.get(), route, sessionIds))
}

function deselectSessions(route, sessionIds) {
  selectionAtom.set(removeFromSelection(selectionAtom.get(), route, sessionIds))
}

// Sequential on purpose: one bad session must not abort the rest, and the
// backend is not hammered with a burst of parallel destructive calls.
async function runBulk(ids, worker) {
  const done = []
  const failed = []
  for (const id of ids) {
    try {
      await worker(id)
      done.push(id)
    } catch (error) {
      failed.push({ id, error })
    }
  }
  return { done, failed }
}

// A session with a turn in flight must not be archived, deleted or moved out
// from under the agent. The route's own gateway says which ones run (local and remote
// alike); Desktop's `busyBySession` cannot, because it is keyed by runtime id. Every
// status except `idle` counts: working, starting, or waiting for an answer.
async function busyStoredIds(route) {
  let reason = 'the answer has no session list'
  try {
    const active = await requestForRoute(route, 'session.active_list', {}, host, undefined, { fresh: true })
    if (Array.isArray(active?.sessions)) {
      return new Set(active.sessions
        .filter(row => (text(row?.status).toLowerCase() || 'idle') !== 'idle')
        .map(row => text(row.session_key) || text(row.id)))
    }
  } catch (error) {
    reason = text(error?.message ?? error)
  }
  throw new Error(`Navigator could not read which chats are running, so nothing was changed: ${reason}`)
}

const BULK_ACTIONS = {
  archive: {
    verb: 'Archived',
    // The batch already resolved the route fresh.
    run: (id, route) => archiveStoredSession(id, route, { fresh: false })
  },
  delete: {
    verb: 'Deleted',
    build: id => ['session.delete', { session_id: id }]
  },
  move: {
    verb: 'Moved',
    build: (id, { cwd }) => ['session.workspace.move', { session_key: id, cwd }]
  }
}

function summarizeBulk(verb, { done = [], failed = [], skipped = [] } = {}) {
  const parts = []
  if (done.length) parts.push(`${verb} ${done.length} session${done.length === 1 ? '' : 's'}`)
  if (failed.length) {
    const reason = String(failed[0]?.error?.message || '').slice(0, 80)
    parts.push(`${failed.length} failed${reason ? ` (${reason})` : ''}`)
  }
  if (skipped.length) parts.push(`${skipped.length} skipped (running)`)
  if (!parts.length) parts.push('No sessions selected')
  return { kind: failed.length ? 'error' : done.length ? 'success' : 'info', message: parts.join(' · ') }
}

async function bulkMutate(action, ids, route, options = {}) {
  const spec = BULK_ACTIONS[action]
  if (!spec) throw new Error(`Unknown bulk action: ${action}`)

  // The running check resolves the route fresh; the rest of the batch reuses the cached catalog.
  clearRouteCatalogCache()
  const busy = await busyStoredIds(route)
  const skipped = ids.filter(id => busy.has(id))
  const result = await runBulk(ids.filter(id => !busy.has(id)), id => {
    if (spec.run) return spec.run(id, route)
    const [method, params] = spec.build(id, options)
    return requestForRoute(route, method, params)
  })

  invalidateRoute(route)
  deselectSessions(route, result.done)
  const outcome = { action, ...result, skipped }
  host.notify(summarizeBulk(spec.verb, outcome))

  if (action === 'delete' && result.done.length) {
    const owner = focusedOwner()
    const focusedId = focusAtom.get()
    if (result.done.some(id => focusedOnRoute(owner, route, focusedId, id))) host.navigate('/')
  }
  return outcome
}

// Tags are local storage, so the whole batch is one read-modify-write.
function bulkTag(ids, route, tag, mode = 'add') {
  const n = normalizeTag(tag)
  const result = { changed: 0, unchanged: 0, full: 0 }
  if (!n) return result
  const map = readSessionTagsMap(route)
  for (const id of ids) {
    const cur = map[id] || []
    if (mode === 'add') {
      if (cur.includes(n)) result.unchanged += 1
      else if (cur.length >= TAGS_PER_SESSION_MAX) result.full += 1
      else {
        map[id] = [...cur, n]
        result.changed += 1
      }
    } else if (!cur.includes(n)) {
      result.unchanged += 1
    } else {
      const next = cur.filter(t => t !== n)
      if (next.length) map[id] = next
      else delete map[id]
      result.changed += 1
    }
  }
  if (result.changed) writeSessionTagsMap(route, map)
  return result
}

function summarizeTag(tag, mode, { changed = 0, unchanged = 0, full = 0 } = {}) {
  const n = normalizeTag(tag)
  const parts = []
  if (changed) parts.push(`${mode === 'add' ? 'Tagged' : 'Untagged'} ${changed} session${changed === 1 ? '' : 's'} #${n}`)
  if (unchanged) parts.push(`${unchanged} unchanged`)
  if (full) parts.push(`${full} at the ${TAGS_PER_SESSION_MAX}-tag limit`)
  if (!parts.length) parts.push('Nothing to change')
  return { kind: full && !changed ? 'error' : changed ? 'success' : 'info', message: parts.join(' · ') }
}

const bulkBtn =
  'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-(--ui-stroke-secondary) px-2 ' +
  'text-[0.6875rem] font-medium text-(--ui-text-secondary) transition-colors ' +
  'hover:bg-(--chrome-action-hover) hover:text-(--ui-text-primary) disabled:cursor-not-allowed disabled:opacity-40'

function SelectBox({ checked = false, indeterminate = false, onToggle, label }) {
  const on = checked || indeterminate
  return jsx('span', {
    role: 'checkbox',
    'aria-checked': indeterminate && !checked ? 'mixed' : Boolean(checked),
    'aria-label': label,
    tabIndex: 0,
    className:
      'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border transition-colors ' +
      (on ? '' : 'border-(--ui-stroke-secondary) hover:border-(--ui-accent)'),
    // A ticked box wears the active-control tint with an accent tick (inline, see segActiveStyle).
    style: on ? selectBoxOnStyle : undefined,
    onClick: (e) => {
      e.stopPropagation()
      onToggle()
    },
    onKeyDown: (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        onToggle()
      }
    },
    children: on ? jsx(Codicon, { name: checked ? 'check' : 'dash', size: '0.625rem' }) : null
  })
}

function BulkTagDialog({ open, onOpenChange, ids = [], route }) {
  useValue(tagsRevisionAtom)
  const [inputVal, setInputVal] = useState('')
  const available = getAllRouteTags(route)
  const tag = normalizeTag(inputVal)

  const apply = (mode) => {
    if (!tag) return
    reportStorageError('Failed to save the tags', () => {
      host.notify(summarizeTag(tag, mode, bulkTag(ids, route, tag, mode)))
      setInputVal('')
      onOpenChange(false)
    })
  }

  return jsx(Dialog, {
    open,
    onOpenChange: (val) => {
      onOpenChange(val)
      if (!val) setInputVal('')
    },
    children: jsxs(DialogContent, {
      className: 'max-w-sm p-4',
      children: [
        jsxs(DialogHeader, {
          children: [
            jsx(DialogTitle, { children: 'Tag selected sessions' }),
            jsx('p', {
              className: 'text-xs text-(--ui-text-quaternary) mt-0.5',
              children: `${ids.length} session${ids.length === 1 ? '' : 's'} selected`
            })
          ]
        }),
        jsx(Input, {
          autoFocus: true,
          placeholder: 'Tag name…',
          value: inputVal,
          onChange: (e) => setInputVal(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter') apply('add')
          },
          className: 'mt-2 w-full text-xs'
        }),
        available.length > 0 ? jsx('div', {
          className: 'mt-2 flex max-h-24 flex-wrap gap-1 overflow-y-auto',
          children: available.map(t => jsx('button', {
            type: 'button',
            key: t,
            onClick: () => setInputVal(t),
            className: 'rounded border border-(--ui-stroke-secondary) px-1.5 py-0.5 text-xs text-(--ui-text-secondary) hover:text-(--ui-text-primary) hover:bg-(--chrome-action-hover) transition-colors',
            children: `#${t}`
          }))
        }) : null,
        jsxs(DialogFooter, {
          className: 'mt-3 pt-2 border-t border-(--ui-stroke-secondary) flex justify-end gap-1.5',
          children: [
            jsx(Button, { type: 'button', variant: 'ghost', onClick: () => onOpenChange(false), children: 'Cancel' }),
            jsx(Button, { type: 'button', variant: 'ghost', disabled: !tag, onClick: () => apply('remove'), children: 'Remove tag' }),
            jsx(Button, { type: 'button', disabled: !tag, onClick: () => apply('add'), children: 'Add tag' })
          ]
        })
      ]
    })
  })
}

function BulkBar({ route }) {
  const selection = useValue(selectionAtom)
  const ids = selectionFor(selection, route)
  const count = ids.length
  const [working, setWorking] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [tagOpen, setTagOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)

  const treeQuery = useQuery({
    queryKey: queryKey('projects-list', route),
    queryFn: () => fetchProjectList(route),
    enabled: Boolean(route) && moveOpen,
    staleTime: 60000
  })
  const movableProjects = (treeQuery.data?.projects || []).filter(p => !p.isNoProject && resolveProjectCwd(p))

  const run = async (fn) => {
    setWorking(true)
    try {
      await fn()
    } catch (err) {
      host.notifyError?.(err, 'Bulk action failed')
    } finally {
      setWorking(false)
    }
  }

  const idle = count === 0 || working
  return jsxs('div', {
    className: 'flex flex-wrap items-center gap-1.5 border-b border-(--ui-stroke-secondary) bg-(--ui-bg-subtle) px-2.5 py-1.5',
    role: 'toolbar',
    'aria-label': 'Bulk session actions',
    children: [
      jsx('span', {
        className: 'mr-auto text-[0.75rem] font-medium text-(--ui-text-primary) tabular-nums',
        children: count ? `${count} selected` : 'Select sessions'
      }),
      jsxs('button', {
        type: 'button', className: bulkBtn, disabled: idle, title: 'Add or remove a tag on the selected sessions',
        onClick: () => setTagOpen(true),
        children: [jsx(Codicon, { name: 'tag', size: '0.75rem' }), jsx('span', { children: 'Tag…' })]
      }),
      jsxs('button', {
        type: 'button', className: bulkBtn, disabled: idle, title: 'Move the selected sessions to a project',
        onClick: () => setMoveOpen(true),
        children: [jsx(Codicon, { name: 'folder', size: '0.75rem' }), jsx('span', { children: 'Move…' })]
      }),
      jsxs('button', {
        type: 'button', className: bulkBtn, disabled: idle, title: 'Archive the selected sessions',
        onClick: () => void run(() => bulkMutate('archive', ids, route)),
        children: [jsx(Codicon, { name: 'archive', size: '0.75rem' }), jsx('span', { children: 'Archive' })]
      }),
      jsxs('button', {
        type: 'button', className: bulkBtn, disabled: idle, title: 'Delete the selected sessions',
        onClick: () => setDeleteOpen(true),
        children: [jsx(Codicon, { name: 'trash', size: '0.75rem' }), jsx('span', { children: 'Delete' })]
      }),
      jsx('button', {
        type: 'button', className: bulkBtn, disabled: count === 0 || working, title: 'Clear the selection',
        onClick: () => deselectSessions(route, ids),
        children: 'Clear'
      }),
      jsx(ConfirmDialog, {
        open: deleteOpen,
        onClose: () => setDeleteOpen(false),
        title: `Delete ${count} session${count === 1 ? '' : 's'}`,
        description: `Delete the ${count} selected session${count === 1 ? '' : 's'}? Sessions that are currently running are skipped. This action cannot be undone.`,
        confirmLabel: 'Delete',
        destructive: true,
        onConfirm: () => run(() => bulkMutate('delete', ids, route))
      }),
      jsx(BulkTagDialog, { open: tagOpen, onOpenChange: setTagOpen, ids, route }),
      jsx(WhereDialog, {
        open: moveOpen,
        onOpenChange: setMoveOpen,
        projects: movableProjects,
        route,
        title: 'Move sessions',
        description: `Move ${count} selected session${count === 1 ? '' : 's'} to which project?`,
        includeHome: false,
        onPick: (project) => run(() => bulkMutate('move', ids, route, { cwd: resolveProjectCwd(project) }))
      })
    ]
  })
}

// ── Project-Scoped Session Creation & "Where?" Dialog ────────────────────────

function resolveProjectCwd(project) {
  if (!project || project.isNoProject) return null
  return (project.path || project.repos?.find(r => r.path)?.path || '').trim() || null
}

async function createSessionInProject(targetProject, route) {
  const label = targetProject?.isNoProject || !targetProject
    ? 'Home'
    : (targetProject.label || targetProject.name || targetProject.id)
  let newId = null
  try {
    const targetCwd = resolveProjectCwd(targetProject)
    if (targetProject && !targetProject.isNoProject && !targetCwd) {
      throw new Error('Project has no folder or repository path; cannot start a project session.')
    }
    const params = {}
    if (targetCwd !== null) {
      params.cwd = targetCwd
      // A deliberate pick: without this flag the backend treats the folder as an
      // inherited default and lets a named profile's own terminal.cwd win.
      params.cwd_explicit = true
    }
    const result = await createSessionOnRoute(route, params)
    newId = result?.stored_session_id || result?.session_key || result?.session_id
    if (!newId) throw new Error('Create session did not return a session id')
    invalidateRoute(route)
    await openSessionForRoute(route, newId, 'in-place')
    host.notify({ kind: 'success', message: `Started new session in ${label}` })
    return newId
  } catch (err) {
    host.notifyError?.(err, newId
      ? `Session ${newId} was created in ${label}, but could not be opened`
      : `Failed to create session in ${label}`)
    throw err
  }
}

// A backend older than `cwd_explicit` rejects the whole create at admission, so
// its handler never ran and one resend without the field cannot make a second
// session. Those backends always honoured the folder they were sent.
async function createSessionOnRoute(route, params) {
  try {
    return await mutateForRoute(route, 'session.create', params)
  } catch (error) {
    const message = String(error?.message ?? error ?? '')
    if (!params.cwd_explicit || !message.includes('invalid params for session.create: cwd_explicit:')) throw error
    const { cwd_explicit: _dropped, ...compatible } = params
    return mutateForRoute(route, 'session.create', compatible)
  }
}

function WhereDialog({
  open,
  onOpenChange,
  projects = [],
  route,
  title = 'Start New Session',
  description = 'Where would you like to create this session?',
  includeHome = true,
  onPick = null
}) {
  const [filter, setFilter] = useState('')
  const q = filter.trim().toLowerCase()

  const homeItem = {
    id: '__home__',
    isNoProject: true,
    label: 'Home',
    path: null
  }

  const projectItems = projects.filter(p => !p.isNoProject)
  const filteredProjects = q
    ? projectItems.filter(p => {
        const name = (p.label || p.name || p.id || '').toLowerCase()
        const path = (p.path || '').toLowerCase()
        return name.includes(q) || path.includes(q)
      })
    : projectItems

  const handleSelect = async (target) => {
    onOpenChange(false)
    setFilter('')
    if (onPick) {
      await Promise.resolve(onPick(target)).catch(() => {})
      return
    }
    await createSessionInProject(target, route).catch(() => {})
  }

  return jsx(Dialog, {
    open,
    onOpenChange: (val) => {
      onOpenChange(val)
      if (!val) setFilter('')
    },
    children: jsxs(DialogContent, {
      className: 'max-w-md p-4',
      children: [
        jsxs(DialogHeader, {
          children: [
            jsx(DialogTitle, { children: title }),
            jsx('p', {
              className: 'text-xs text-(--ui-text-quaternary) mt-0.5',
              children: description
            })
          ]
        }),
        jsx(Input, {
          autoFocus: true,
          placeholder: 'Filter projects…',
          value: filter,
          onChange: (e) => setFilter(e.target.value),
          className: 'mt-2 mb-2 w-full text-xs'
        }),
        jsxs('div', {
          className: 'max-h-64 min-h-24 overflow-y-auto space-y-1 pr-1',
          children: [
            // Home (Always available at top unless filtered specifically out)
            (includeHome && (!q || 'home'.includes(q))) ? jsx('button', {
              type: 'button',
              className: 'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-(--chrome-action-hover) transition-colors border border-transparent hover:border-(--ui-stroke-secondary)',
              onClick: () => void handleSelect(homeItem),
              children: [
                jsx(IconOr, { icon: 'Home', glyph: '🏠' }),
                jsxs('div', {
                  className: 'min-w-0 flex-1',
                  children: [
                    jsx('div', { className: 'font-semibold text-(--ui-text-primary)', children: 'Home' }),
                    jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-quaternary) truncate', children: 'No workspace · general chat' })
                  ]
                })
              ]
            }) : null,

            // Filtered Projects
            filteredProjects.map(proj => {
              const name = proj.label || proj.name || proj.id
              const pCwd = resolveProjectCwd(proj)
              return jsx('button', {
                key: proj.id,
                type: 'button',
                className: 'flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs hover:bg-(--chrome-action-hover) transition-colors border border-transparent hover:border-(--ui-stroke-secondary)',
                onClick: () => void handleSelect(proj),
                children: [
                  proj.color
                    ? jsx('span', {
                        className: 'h-2.5 w-2.5 shrink-0 rounded-full',
                        style: { backgroundColor: proj.color }
                      })
                    : jsx(IconOr, { icon: 'Folder', glyph: '📁' }),
                  jsxs('div', {
                    className: 'min-w-0 flex-1',
                    children: [
                      jsx('div', { className: 'font-semibold text-(--ui-text-primary) truncate', children: name }),
                      pCwd ? jsx('div', { className: 'text-[0.6875rem] text-(--ui-text-quaternary) truncate', children: pCwd }) : null
                    ]
                  })
                ]
              })
            }),

            (filteredProjects.length === 0 && (!includeHome || !q || !'home'.includes(q))) ? jsx('div', {
              className: `${hintStyle} py-3 text-center`,
              children: 'No matching projects found'
            }) : null
          ]
        }),
        jsxs(DialogFooter, {
          className: 'mt-3 pt-2 border-t border-(--ui-stroke-secondary) flex justify-end',
          children: [
            jsx(Button, {
              type: 'button',
              variant: 'ghost',
              onClick: () => {
                onOpenChange(false)
                setFilter('')
              },
              children: 'Cancel'
            })
          ]
        })
      ]
    })
  })
}

// ── Profile Identity Glyph & Colors ──────────────────────────────────────────

function profileColor(name) {
  if (typeof sdkProfileColor === 'function') {
    const res = sdkProfileColor(name)
    if (res !== undefined) return res
  }
  const key = text(name)
  if (!key || key.toLowerCase() === 'default') return null
  let hash = 0
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0
  }
  const hue = hash % 360
  return `hsl(${hue} 68% 58%)`
}

function profileColorSoft(color, percent = 16) {
  if (typeof sdkProfileColorSoft === 'function') {
    const res = sdkProfileColorSoft(color, percent)
    if (res !== undefined) return res
  }
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

function resolveSessionProfile(session, route) {
  const sProfile = text(session?.profile)
  if (sProfile) return sProfile
  const rProfile = text(route?.profile)
  if (rProfile) return rProfile
  return 'default'
}

function shouldShowProfileBadge(profileName) {
  const key = text(profileName).toLowerCase()
  return Boolean(key && key !== 'default')
}

function ProfileGlyph({ name, colorOverride, className }) {
  const profileKey = text(name)
  if (!shouldShowProfileBadge(profileKey)) return null

  const initial = profileKey.replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase() || '?'
  const color = colorOverride || profileColor(profileKey) || 'var(--ui-text-quaternary)'
  const bg = profileColorSoft(color, 22)
  const label = `Owned by profile ${profileKey}`

  return jsx('span', {
    role: 'img',
    'aria-label': label,
    title: label,
    className: `grid size-4 shrink-0 place-items-center rounded-[3px] text-[0.5rem] font-semibold uppercase leading-none ${className || ''}`.trim(),
    style: {
      backgroundColor: bg,
      color: color
    },
    children: initial
  })
}

// ── Live Status Suffix Icons & Summary Bar (v0.11.0) ────────────────────────

const STATUS_BADGE_TONES = {
  warning: {
    color: 'var(--ui-status-warning, var(--ui-yellow))',
    backgroundColor: 'color-mix(in srgb, var(--ui-status-warning, var(--ui-yellow)) 14%, transparent)'
  },
  accent: {
    color: 'var(--ui-accent)',
    backgroundColor: 'color-mix(in srgb, var(--ui-accent) 14%, transparent)'
  },
  success: {
    color: 'var(--ui-green)',
    backgroundColor: 'color-mix(in srgb, var(--ui-green) 14%, transparent)'
  },
  secondary: {
    color: 'var(--ui-text-secondary)',
    backgroundColor: 'color-mix(in srgb, var(--ui-text-secondary) 12%, transparent)'
  },
  muted: {
    color: 'var(--ui-text-tertiary)',
    backgroundColor: 'color-mix(in srgb, var(--ui-text-secondary) 12%, transparent)'
  }
}

const LIVE_PART_COLORS = {
  warning: 'var(--ui-status-warning, var(--ui-yellow))',
  accent: 'var(--ui-accent)',
  success: 'var(--ui-green)',
  secondary: 'var(--ui-text-secondary)',
  muted: 'var(--ui-text-tertiary)',
  quaternary: 'var(--ui-text-quaternary)'
}

function SessionStatusIcons({ liveStatus }) {
  if (!liveStatus) return null
  const badges = []

  if (liveStatus.waiting) {
    badges.push(jsx('span', {
      'data-status-icon': 'needs-you',
      role: 'img',
      'aria-label': 'Needs you',
      title: 'Needs you — waiting for your decision or answer',
      className: 'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[0.625rem] font-medium leading-none',
      style: STATUS_BADGE_TONES.warning,
      children: jsx(Codicon, { name: 'bell-dot', size: '0.6875rem' })
    }, 'needs-you'))
  } else if (liveStatus.quiet) {
    const mins = liveStatus.quietMinutes || 5
    badges.push(jsx('span', {
      'data-status-icon': 'quiet',
      role: 'img',
      'aria-label': `Quiet (${mins}m)`,
      title: `Quiet — turn in progress, silent for ${mins} min`,
      className: 'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[0.625rem] font-medium leading-none',
      style: STATUS_BADGE_TONES.muted,
      children: jsx(Codicon, { name: 'clock', size: '0.6875rem' })
    }, 'quiet'))
  }

  if (liveStatus.subagents > 0) {
    const goals = (liveStatus.tasks || []).map(t => text(t?.goal)).filter(Boolean)
    const countLabel = `${liveStatus.subagents} subagent${liveStatus.subagents === 1 ? '' : 's'} running`
    badges.push(jsxs('span', {
      'data-status-icon': 'subagents',
      role: 'img',
      'aria-label': countLabel,
      title: formatListTooltip(countLabel, goals),
      className: 'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[0.625rem] font-medium leading-none tabular-nums',
      style: STATUS_BADGE_TONES.accent,
      children: [
        jsx(Codicon, { name: 'agent', size: '0.6875rem' }),
        jsx('span', { children: String(liveStatus.subagents) })
      ]
    }, 'subagents'))
  }

  if (liveStatus.background > 0) {
    const countLabel = `${liveStatus.background} background process${liveStatus.background === 1 ? '' : 'es'} running`
    badges.push(jsxs('span', {
      'data-status-icon': 'background',
      role: 'img',
      'aria-label': countLabel,
      title: countLabel,
      className: 'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[0.625rem] font-medium leading-none tabular-nums',
      style: STATUS_BADGE_TONES.secondary,
      children: [
        jsx(Codicon, { name: 'terminal', size: '0.6875rem' }),
        jsx('span', { children: String(liveStatus.background) })
      ]
    }, 'background'))
  }

  if (liveStatus.hotCache) {
    const cacheLabel = liveStatus.hotCacheMinutes
      ? `Hot prompt cache — ~${liveStatus.hotCacheMinutes}m left`
      : 'Hot prompt cache'
    badges.push(jsx('span', {
      'data-status-icon': 'hot-cache',
      role: 'img',
      'aria-label': cacheLabel,
      title: cacheLabel,
      className: 'inline-flex shrink-0 items-center gap-0.5 rounded px-1 py-0.5 text-[0.625rem] font-medium leading-none',
      style: STATUS_BADGE_TONES.success,
      children: jsx(Codicon, { name: 'flame', size: '0.6875rem' })
    }, 'hot-cache'))
  }

  if (badges.length === 0) return null
  return jsx('span', {
    className: 'inline-flex shrink-0 items-center gap-1',
    children: badges
  })
}

function LiveActivityBar({ liveActivity, showScope = false }) {
  const parts = formatLiveActivityParts(liveActivity)
  if (parts.length === 0) return null
  const scopeLabel = showScope && liveActivity?.route ? (text(liveActivity.route.profile) || routeLabel(liveActivity.route)) : ''

  return jsxs('div', {
    'data-live-activity-bar': 'true',
    role: 'status',
    title: liveActivity?.route
      ? `Live activity for active agent ${routeLabel(liveActivity.route)} (updates every 10s)`
      : 'Live activity for active agent (updates every 10s)',
    className: 'flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-(--ui-stroke-secondary) px-2.5 py-1 text-[0.6875rem] leading-tight tabular-nums',
    children: [
      scopeLabel ? jsx('span', {
        className: 'shrink-0 font-medium',
        style: { color: 'var(--ui-text-secondary)' },
        children: `${scopeLabel}:`
      }) : null,
      ...parts.map((part, index) => jsxs('span', {
        'data-live-part': part.id,
        title: part.title,
        className: 'inline-flex shrink-0 items-center gap-1',
        style: {
          color: LIVE_PART_COLORS[part.tone] || 'var(--ui-text-tertiary)',
          fontWeight: part.tone === 'warning' || part.tone === 'accent' ? 500 : undefined
        },
        children: [
          index > 0 ? jsx('span', {
            'aria-hidden': 'true',
            style: { color: 'var(--ui-text-quaternary)' },
            children: '·'
          }) : null,
          part.icon === 'dot-accent'
            ? jsx('span', {
                'aria-hidden': 'true',
                className: 'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
                style: { backgroundColor: 'var(--ui-accent)' }
              })
            : part.icon
              ? jsx(Codicon, { name: part.icon, size: '0.6875rem' })
              : null,
          jsx('span', { children: part.text })
        ]
      }, part.id))
    ]
  })
}

// ── Session Row with Context Menu ───────────────────────────────────────────

function SessionStatusIndicator({ session, route, colorOverride }) {
  // The official dot for every chat on the window's machine, local or remote (see
  // isWindowMachineRoute). Gating on `mode: 'local'` left a Desktop that is connected
  // to a remote Hermes with a neutral dot on every row.
  if (isWindowMachineRoute(route) && typeof SessionStatusDot === 'function') {
    return jsx(SessionStatusDot, {
      storedSessionId: session.id,
      session,
      className: 'shrink-0'
    })
  }

  // A chat on another connected machine: Desktop holds no live status for it.
  return jsx('span', {
    className: 'inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-(--ui-text-quaternary)',
    style: colorOverride ? { backgroundColor: colorOverride, opacity: 0.9 } : undefined
  })
}

function SessionRow({ session, focused, project, allProjects, route, liveStatus = null }) {
  const owner = focusedOwner()
  const isCurrent = focused && focusedOnRoute(owner, route, focusAtom.get(), session.id)
  const tokenStr = formatTokens((session.input_tokens || 0) + (session.output_tokens || 0))
  const ageStr = timeAgo(sessionRecency(session))
  const meta = [tokenStr !== '0' ? tokenStr : null, ageStr].filter(Boolean).join(' · ')

  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(session.title || '')
  const [renaming, setRenaming] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const [pinned, setPinned] = useState(() => isSessionPinned(session.id, session, route))
  const [unread, setUnread] = useState(() => Boolean(session.unread) || readIdList(route, 'unread').includes(session.id))
  const [colorOverride, setColorOverride] = useState(() => getSessionColorOverride(session.id, route))

  // Find target projects for "Move to project"
  const currentProjectId = project?.id
  const currentCwd = session.cwd || (project?.path || project?.repos?.find(r => r.path)?.path || '').trim()
  const targetProjects = (allProjects || []).filter((p) => {
    if (p.isNoProject) return false
    if (currentProjectId && p.id === currentProjectId) return false
    const rootPath = (p.path || p.repos?.find(r => r.path)?.path || '').trim()
    if (!rootPath) return false
    if (currentCwd && rootPath === currentCwd) return false
    return true
  })

  const submitRename = async () => {
    const next = renameValue.trim()
    if (!next || next === (session.title || '').trim()) {
      setRenameOpen(false)
      return
    }
    setRenaming(true)
    try {
      await renameSession(session, route, next)
      host.notify({ kind: 'success', message: 'Renamed session' })
      setRenameOpen(false)
    } catch (err) {
      host.notifyError?.(err, 'Failed to rename session')
    } finally {
      setRenaming(false)
    }
  }

  const onWindowMachine = isWindowMachineRoute(route)
  const busyMap = useValue(host?.state?.busyBySession) || {}
  // Hooks must run on every render: read the focused busy flag unconditionally.
  const focusedBusy = useValue(host?.state?.busy || idleBusyAtom)
  // Desktop keys busyBySession by RUNTIME id and a row holds the STORED id, so on a
  // current Desktop only the focused chat gets host.state.busy; the active-agent live
  // poll fills in unfocused running / subagent / background rows (dropping the arc when
  // waiting on user input so the amber needs-you cue stands out cleanly).
  const hasLiveArc = Boolean(
    liveStatus && !liveStatus.waiting && (liveStatus.working || liveStatus.subagents > 0 || liveStatus.background > 0)
  )
  const isBusy = Boolean(
    hasLiveArc || (onWindowMachine && session.id && (busyMap[session.id] || (isCurrent && focusedBusy)))
  )

  const selection = useValue(selectionAtom)
  const selectMode = Boolean(selection?.active)
  const selected = selectMode && selectionFor(selection, route).includes(session.id)

  const sessionProfile = resolveSessionProfile(session, route)
  const [tagDialogOpen, setTagDialogOpen] = useState(false)
  useValue(tagsRevisionAtom)
  const sessionTags = session.id ? getSessionTags(session.id, route) : []

  const rowButton = jsxs('button', {
    type: 'button',
    className: (isCurrent ? rowBtnActive : rowBtn) + (selected ? ' bg-(--ui-accent)/10' : ''),
    'aria-pressed': selectMode ? selected : undefined,
    onClick: () => {
      if (selectMode) toggleSessionSelected(route, session.id)
      else void openSessionSafely(route, session.id)
    },
    title: session.title || session.preview || session.id,
    children: [
      isBusy ? jsx('span', { 'aria-hidden': 'true', className: 'arc-border arc-row' }) : null,
      selectMode ? jsx(SelectBox, {
        checked: selected,
        label: `Select ${session.title || session.preview || session.id}`,
        onToggle: () => toggleSessionSelected(route, session.id)
      }) : null,
      jsx(SessionStatusIndicator, { session, route, colorOverride }),
      shouldShowProfileBadge(sessionProfile) ? jsx(ProfileGlyph, { name: sessionProfile }) : null,
      jsx('span', {
        className: 'min-w-0 flex-1 truncate text-left',
        children: session.title || session.preview || session.id
      }),
      jsx(SessionStatusIcons, { liveStatus }),
      sessionTags.length > 0 ? jsx(SessionTagBadges, {
        tags: sessionTags,
        maxVisible: 2,
        onTagClick: (tag) => {
          queryAtom.set(toggleTagInQuery(queryAtom.get(), tag))
        }
      }) : null,
      meta ? jsx('span', {
        className: 'shrink-0 text-[0.6875rem] text-(--ui-text-quaternary) tabular-nums',
        children: meta
      }) : null
    ]
  })

  return jsxs('div', {
    className: 'relative w-full',
    children: [
      jsxs(ContextMenu, {
        children: [
          jsx(ContextMenuTrigger, {
            asChild: true,
            children: rowButton
          }),
          jsxs(ContextMenuContent, {
            className: 'w-48',
            children: [
              // 1. New window
              jsxs(ContextMenuItem, {
                onSelect: () => {
                  haptic?.('selection')
                  void openSessionInNewWindow(session.id, route)
                },
                children: [
                  jsx(Codicon, { name: 'link-external', size: '0.875rem' }),
                  jsx('span', { children: 'New window' })
                ]
              }),
              // 2. Rename...
              jsxs(ContextMenuItem, {
                onSelect: () => {
                  haptic?.('selection')
                  setRenameValue(session.title || '')
                  setRenameOpen(true)
                },
                children: [
                  jsx(Codicon, { name: 'edit', size: '0.875rem' }),
                  jsx('span', { children: 'Rename…' })
                ]
              }),
              // 3. Pin / Unpin
              jsxs(ContextMenuItem, {
                onSelect: async () => {
                  haptic?.('selection')
                  try {
                    const next = await toggleSessionPin(session.id, pinned, route)
                    setPinned(next)
                    host.notify({
                      kind: 'info',
                      message: next ? 'Pinned in Navigator' : 'Unpinned in Navigator'
                    })
                  } catch (err) {
                    host.notifyError?.(err, 'Failed to update Navigator pin')
                  }
                },
                children: [
                  jsx(Codicon, { name: 'pin', size: '0.875rem' }),
                  jsx('span', { children: pinned ? 'Unpin' : 'Pin' })
                ]
              }),
              // 4. Mark as unread / Mark as read
              jsxs(ContextMenuItem, {
                onSelect: async () => {
                  haptic?.('selection')
                  try {
                    const next = await toggleSessionUnread(session.id, unread, route)
                    setUnread(next)
                    host.notify({
                      kind: 'info',
                      message: next ? 'Marked unread in Navigator' : 'Marked read in Navigator'
                    })
                  } catch (err) {
                    host.notifyError?.(err, 'Failed to update Navigator unread state')
                  }
                },
                children: [
                  jsx(Codicon, { name: unread ? 'mail-read' : 'mail', size: '0.875rem' }),
                  jsx('span', { children: unread ? 'Mark as read' : 'Mark as unread' })
                ]
              }),
              // 5. Appearance
              jsxs(ContextMenuSub, {
                children: [
                  jsxs(ContextMenuSubTrigger, {
                    children: [
                      jsx(Codicon, { name: 'symbol-color', size: '0.875rem' }),
                      jsx('span', { children: 'Appearance' })
                    ]
                  }),
                  jsx(ContextMenuSubContent, {
                    className: 'p-2',
                    children: jsx(ColorSwatches, {
                      clearIcon: 'circle-slash',
                      clearLabel: 'No color',
                      onChange: (color) => {
                        haptic?.('selection')
                        reportStorageError('Failed to save the colour', () => {
                          setSessionColorOverride(session.id, color, route)
                          setColorOverride(color)
                        })
                      },
                      swatches: PROFILE_SWATCHES,
                      value: colorOverride
                    })
                  })
                ]
              }),
              // 6. Copy ID
              jsxs(ContextMenuItem, {
                onSelect: () => {
                  haptic?.('selection')
                  copySessionId(session.id)
                },
                children: [
                  jsx(Codicon, { name: 'copy', size: '0.875rem' }),
                  jsx('span', { children: 'Copy ID' })
                ]
              }),
              // 6b. Tags
              jsxs(ContextMenuItem, {
                onSelect: () => {
                  haptic?.('selection')
                  setTagDialogOpen(true)
                },
                children: [
                  jsx(Codicon, { name: 'tag', size: '0.875rem' }),
                  jsx('span', { children: 'Tags…' })
                ]
              }),
              // Separator 1
              jsx(ContextMenuSeparator, {}),
              // Fast-path: New session in this project (if within project)
              (project && !project.isNoProject) ? jsxs(ContextMenuItem, {
                onSelect: () => void createSessionInProject(project, route).catch(() => {}),
                children: [
                  jsx(Codicon, { name: 'add', size: '0.875rem' }),
                  jsx('span', { children: `New session in ${project.label || project.name || project.id}` })
                ]
              }) : null,
              // Chooser-path: New session (choose location)… (always available)
              jsxs(ContextMenuItem, {
                onSelect: () => openWhereDialog(route),
                children: [
                  jsx(Codicon, { name: 'add', size: '0.875rem' }),
                  jsx('span', { children: 'New session (choose location)…' })
                ]
              }),
              // 7. Branch
              jsxs(ContextMenuItem, {
                onSelect: () => void branchSession(session, route),
                children: [
                  jsx(Codicon, { name: 'repo-forked', size: '0.875rem' }),
                  jsx('span', { children: 'Branch' })
                ]
              }),
              // 8. Export
              jsxs(ContextMenuItem, {
                onSelect: () => void exportSession(session, route),
                children: [
                  jsx(Codicon, { name: 'cloud-download', size: '0.875rem' }),
                  jsx('span', { children: 'Export' })
                ]
              }),
              // 9. Move to project
              jsxs(ContextMenuSub, {
                children: [
                  jsxs(ContextMenuSubTrigger, {
                    children: [
                      jsx(Codicon, { name: 'folder', size: '0.875rem' }),
                      jsx('span', { children: 'Move to project' })
                    ]
                  }),
                  jsx(ContextMenuSubContent, {
                    children: targetProjects.length === 0
                      ? jsx(ContextMenuItem, { disabled: true, children: 'No other projects' })
                      : targetProjects.map(proj =>
                          jsx(ContextMenuItem, {
                            key: proj.id,
                            onSelect: () => void moveSessionToProject(session.id, proj, route),
                            children: proj.label || proj.name || proj.id
                          })
                        )
                  })
                ]
              }),
              // Separator 2
              jsx(ContextMenuSeparator, {}),
              // 10. Archive
              jsxs(ContextMenuItem, {
                onSelect: () => void archiveSession(session.id, route),
                children: [
                  jsx(Codicon, { name: 'archive', size: '0.875rem' }),
                  jsx('span', { children: 'Archive' })
                ]
              }),
              // 11. Delete
              jsxs(ContextMenuItem, {
                variant: 'destructive',
                className: 'text-destructive focus:text-destructive',
                onSelect: () => {
                  haptic?.('warning')
                  setDeleteOpen(true)
                },
                children: [
                  jsx(Codicon, { name: 'trash', size: '0.875rem' }),
                  jsx('span', { children: 'Delete' })
                ]
              })
            ]
          })
        ]
      }),
      // Rename Dialog (mounted only while open: 500 idle dialogs per Timeline was costly)
      renameOpen ? jsx(Dialog, {
        open: renameOpen,
        onOpenChange: setRenameOpen,
        children: jsxs(DialogContent, {
          className: 'max-w-md',
          children: [
            jsx(DialogHeader, {
              children: jsx(DialogTitle, { children: 'Rename session' })
            }),
            jsx(Input, {
              autoFocus: true,
              disabled: renaming,
              value: renameValue,
              onChange: (e) => setRenameValue(e.target.value),
              onKeyDown: (e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submitRename()
                } else if (e.key === 'Escape') {
                  setRenameOpen(false)
                }
              },
              placeholder: 'Untitled session'
            }),
            jsxs(DialogFooter, {
              children: [
                jsx(Button, {
                  type: 'button',
                  variant: 'ghost',
                  disabled: renaming,
                  onClick: () => setRenameOpen(false),
                  children: 'Cancel'
                }),
                jsx(Button, {
                  type: 'button',
                  disabled: renaming,
                  onClick: () => void submitRename(),
                  children: renaming ? 'Saving…' : 'Save'
                })
              ]
            })
          ]
        })
      }) : null,
      // Delete Confirmation Dialog
      deleteOpen ? jsx(ConfirmDialog, {
        open: deleteOpen,
        onClose: () => setDeleteOpen(false),
        title: 'Delete session',
        description: `Are you sure you want to delete "${session.title || session.preview || session.id}"? This action cannot be undone.`,
        confirmLabel: 'Delete',
        destructive: true,
        onConfirm: () => deleteSession(session.id, route)
      }) : null,
      // Tag Management Dialog
      tagDialogOpen ? jsx(TagDialog, {
        open: tagDialogOpen,
        onOpenChange: setTagDialogOpen,
        session,
        route
      }) : null
    ]
  })
}

// ── Sessions Flattened View ──────────────────────────────────────────────────

function ShowMoreButton({ total, shown, onMore }) {
  if (total <= shown) return null
  const next = Math.min(ROW_PAGE_SIZE, total - shown)
  return jsx('button', {
    type: 'button',
    className: 'mt-1 w-full rounded py-1 text-center text-[0.6875rem] font-medium text-(--ui-accent) hover:bg-(--chrome-action-hover) transition-colors',
    onClick: onMore,
    children: `Show ${next} more (${total - shown} hidden)`
  })
}

function SessionBrowser({ route, liveActivity = null }) {
  const [shown, setShown] = useState(ROW_PAGE_SIZE)
  useValue(tagsRevisionAtom)
  const q = useValue(queryAtom).trim()
  const currentId = useValue(focusAtom)
  const tagsMap = tagsMapFor(route)
  const selection = useValue(selectionAtom)

  const listQuery = useQuery(sessionListQuery(route))

  // Only the project list is needed here (Move menu), so skip the session previews
  // and keep it out of the Projects view's cache entry.
  const treeQuery = useQuery({
    queryKey: queryKey('projects-list', route),
    queryFn: () => fetchProjectList(route),
    enabled: Boolean(route),
    staleTime: 60000
  })

  const allProjects = treeQuery.data?.projects || []
  const rawSessions = listQuery.data?.sessions ?? []
  const filtered = orderByRecency(
    rawSessions
      .filter((s) => (s.message_count ?? 0) > 0)
      .filter((s) => {
        const sTags = tagsMap[s.id] || []
        return matchesSessionFilter(s, q, sTags)
      })
  )
  const selectedIds = new Set(selectionFor(selection, route))
  const visibleSelectedCount = filtered.filter(s => selectedIds.has(s.id)).length

  return jsxs('div', {
    className: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    children: [
      jsx(TagFilterBar, { route, className: 'px-2 pb-1 border-b border-(--ui-stroke-secondary)' }),
      jsxs('div', {
        className: `${hintStyle} flex items-center gap-2 px-3 py-1`,
        children: [
          selection?.active && filtered.length ? jsx(SelectBox, {
            checked: visibleSelectedCount === filtered.length,
            indeterminate: visibleSelectedCount > 0 && visibleSelectedCount < filtered.length,
            label: 'Select all visible sessions',
            onToggle: () => (visibleSelectedCount === filtered.length ? deselectSessions : selectSessions)(route, filtered.map(s => s.id))
          }) : null,
          jsx('span', {
            children: listQuery.status === 'pending'
              ? 'Loading sessions…'
              : listQuery.status === 'error'
                ? describeBrowseError(listQuery.error, route, 'sessions')
                : `${filtered.length} session${filtered.length === 1 ? '' : 's'}`
          })
        ]
      }),
      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-1.5 pb-3',
        children: [
          ...filtered.slice(0, shown).map((s) =>
            jsx(SessionRow, {
              session: s,
              focused: s.id === currentId,
              allProjects,
              route,
              liveStatus: liveStatusForRow(liveActivity, route, s.id)
            }, rowKey(route, s.id))
          ),
          jsx(ShowMoreButton, { total: filtered.length, shown, onMore: () => setShown(shown + ROW_PAGE_SIZE) }, '__more__')
        ]
      })
    ]
  })
}

// ── All agents, recent ───────────────────────────────────────────────────────

const ALL_RECENT_KEY = [ID, 'all-recent']

function refreshAllRecent() {
  queryClient.invalidateQueries({ queryKey: ALL_RECENT_KEY })
  queryClient.invalidateQueries({ queryKey: LIVE_ACTIVITY_PREFIX })
}

function describeAllRecentNotes({ errors = [], capped = [], unroutable = 0 } = {}) {
  const notes = []
  for (const failure of errors) notes.push(`Couldn’t read ${failure.connectionId}: ${failure.message}`)
  if (capped.length) {
    notes.push('Reads the 500 newest-created chats per machine; a chat created earlier and resumed today may be missing.')
  }
  if (unroutable) notes.push(`${unroutable} chat${unroutable === 1 ? '' : 's'} from an agent Navigator cannot reach ${unroutable === 1 ? 'is' : 'are'} not shown.`)
  return notes
}

function AllRecentBrowser({ routes, liveActivity = null }) {
  const [shown, setShown] = useState(ROW_PAGE_SIZE)
  useValue(tagsRevisionAtom)
  const q = useValue(queryAtom).trim()
  const currentId = useValue(focusAtom)
  const catalogKey = normalizeRoutes(routes).map(routeKey).sort().join('|')

  const recentQuery = useQuery({
    queryKey: [...ALL_RECENT_KEY, catalogKey],
    queryFn: () => fetchAllRecent(routes),
    enabled: Boolean(catalogKey),
    staleTime: ALL_RECENT_STALE_MS
  })

  const tagMaps = new Map()
  const tagsFor = (route, id) => {
    const key = routeKey(route)
    if (!tagMaps.has(key)) tagMaps.set(key, tagsMapFor(route))
    return tagMaps.get(key)[id] || []
  }
  const rows = (recentQuery.data?.rows ?? []).filter(({ session, route }) =>
    matchesSessionFilter(session, q, tagsFor(route, session.id))
  )
  const notes = recentQuery.data ? describeAllRecentNotes(recentQuery.data) : []

  return jsxs('div', {
    className: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    children: [
      jsx('div', {
        className: `${hintStyle} px-3 py-1`,
        children: !catalogKey
          ? 'Loading agents…'
          : recentQuery.status === 'pending'
            ? 'Loading recent chats…'
            : recentQuery.status === 'error'
              ? text(recentQuery.error?.message) || 'Couldn’t load recent chats. Try refresh.'
              : `${rows.length} recent chat${rows.length === 1 ? '' : 's'} · all agents`
      }),
      notes.length
        ? jsx('div', { className: `${hintStyle} px-3 pb-1`, role: 'status', children: notes.join(' ') })
        : null,
      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-1.5 pb-3',
        children: [
          ...rows.slice(0, shown).map(({ session, route }) =>
            jsx(SessionRow, {
              session,
              focused: session.id === currentId,
              allProjects: [],
              route,
              liveStatus: liveStatusForRow(liveActivity, route, session.id)
            }, rowKey(route, session.id))
          ),
          jsx(ShowMoreButton, { total: rows.length, shown, onMore: () => setShown(shown + ROW_PAGE_SIZE) }, '__more__')
        ]
      })
    ]
  })
}

// ── Projects Grouped View ────────────────────────────────────────────────────

function extractSessionsFromProjectTree(project) {
  if (!project) return []
  const rows = []
  for (const repo of project.repos ?? []) {
    for (const group of repo.groups ?? []) {
      for (const session of group.sessions ?? []) {
        if (session?.id) rows.push(session)
      }
    }
  }
  return rows
}

function ProjectCard({ project, allProjects, currentId, filterQuery, route, liveActivity = null }) {
  const [expanded, setExpanded] = useState(true)
  const [loadAll, setLoadAll] = useState(false)
  const [shown, setShown] = useState(ROW_PAGE_SIZE)

  const preview = project.previewSessions ?? []
  const totalCount = Number(project.sessionCount ?? preview.length)

  // Full session fetch when requested or if totalCount > preview.length
  const fullQuery = useQuery({
    queryKey: queryKey('project-sessions', route, [project.id]),
    queryFn: () => requestForRoute(route, 'projects.project_sessions', {
      project_id: project.id,
      session_limit: PROJECT_SESSION_LIMIT
    }),
    enabled: Boolean(route) && loadAll,
    staleTime: 10000
  })

  let sessions = loadAll
    ? extractSessionsFromProjectTree(fullQuery.data?.project)
    : preview

  const tagsMap = tagsMapFor(route)

  if (filterQuery) {
    sessions = sessions.filter((s) => {
      const sTags = tagsMap[s.id] || []
      return matchesSessionFilter(s, filterQuery, sTags)
    })
  }

  const hasTruncated = !loadAll && totalCount > preview.length

  const onWindowMachine = isWindowMachineRoute(route)
  const busyMap = useValue(host?.state?.busyBySession) || {}
  const activeCount = (sessions || []).filter(s => {
    if (!s?.id) return false
    const live = liveStatusForRow(liveActivity, route, s.id)
    if (live && (live.working || live.waiting || live.subagents > 0 || live.background > 0)) return true
    return Boolean(onWindowMachine && busyMap[s.id])
  }).length

  const projectLabel = project.isNoProject ? 'Home' : (project.label || project.name || project.id)
  const projectCwd = resolveProjectCwd(project)

  const selection = useValue(selectionAtom)
  const selectedIds = new Set(selectionFor(selection, route))
  const visibleSelectedCount = (sessions || []).filter(s => s?.id && selectedIds.has(s.id)).length

  const headerRow = jsxs('div', {
    className: 'flex w-full items-center gap-1.5 px-2 py-1 cursor-pointer select-none rounded hover:bg-(--chrome-action-hover)',
    onClick: () => setExpanded(!expanded),
    children: [
      jsx('button', {
        type: 'button',
        className: 'text-(--ui-text-quaternary) hover:text-(--ui-text-primary) p-0.5',
        children: jsx(IconOr, {
          icon: expanded ? 'ChevronDown' : 'ChevronRight',
          glyph: expanded ? '▼' : '▶'
        })
      }),
      selection?.active && sessions.length ? jsx(SelectBox, {
        checked: visibleSelectedCount === sessions.length,
        indeterminate: visibleSelectedCount > 0 && visibleSelectedCount < sessions.length,
        label: `Select all sessions in ${projectLabel}`,
        onToggle: () => (visibleSelectedCount === sessions.length ? deselectSessions : selectSessions)(route, sessions.map(s => s.id))
      }) : null,
      project.color
        ? jsx('span', {
            className: 'h-2.5 w-2.5 shrink-0 rounded-full',
            style: { backgroundColor: project.color }
          })
        : project.isNoProject
          ? jsx(IconOr, { icon: 'Home', glyph: '🏠' })
          : jsx(IconOr, { icon: 'Folder', glyph: '📁' }),
      jsx('span', {
        className: 'min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wider text-(--ui-text-primary)',
        children: projectLabel
      }),
      activeCount > 0 ? jsx('span', {
        className: 'shrink-0 flex items-center gap-1 rounded-full bg-(--ui-accent)/15 px-1.5 py-0.2 text-[0.625rem] font-medium text-(--ui-accent)',
        title: `${activeCount} active session${activeCount === 1 ? '' : 's'}`,
        children: [
          jsx('span', { className: 'inline-block h-1.5 w-1.5 rounded-full bg-(--ui-accent)' }),
          jsx('span', { children: `${activeCount} active` })
        ]
      }) : null,
      jsx('button', {
        type: 'button',
        className: 'shrink-0 flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium text-(--ui-text-secondary) hover:text-(--ui-text-primary) hover:bg-(--chrome-action-hover) border border-(--ui-stroke-secondary) transition-colors',
        title: `New session in ${projectLabel}`,
        onClick: (e) => {
          e.stopPropagation()
          void createSessionInProject(project, route).catch(() => {})
        },
        children: [
          jsx(Codicon, { name: 'add', size: '0.75rem' }),
          jsx('span', { className: 'hidden sm:inline', children: 'New' })
        ]
      }),
      !project.isNoProject ? jsx('button', {
        type: 'button',
        className: 'shrink-0 flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium text-(--ui-text-secondary) hover:text-(--ui-text-primary) hover:bg-(--chrome-action-hover) border border-(--ui-stroke-secondary) transition-colors',
        title: `Open Cockpit for ${projectLabel}`,
        onClick: (e) => {
          e.stopPropagation()
          const slug = project.id || project.name || project.label || ''
          host.navigate(`/cockpit?project=${encodeURIComponent(slug)}`)
        },
        children: [
          jsx(IconOr, { icon: 'Zap', glyph: '⚡' }),
          jsx('span', { className: 'hidden sm:inline', children: 'Cockpit' })
        ]
      }) : null,
      jsx('span', {
        className: 'shrink-0 text-[0.6875rem] font-medium text-(--ui-text-quaternary) tabular-nums',
        children: String(totalCount)
      })
    ]
  })

  return jsxs('div', {
    className: 'mb-3 rounded-lg border border-(--ui-stroke-secondary) bg-(--ui-bg-subtle)/30 p-1.5',
    children: [
      // Project Header with Context Menu
      jsxs(ContextMenu, {
        children: [
          jsx(ContextMenuTrigger, {
            asChild: true,
            children: headerRow
          }),
          jsxs(ContextMenuContent, {
            className: 'w-48',
            children: [
              // Fast-path: New session in this project
              jsxs(ContextMenuItem, {
                onSelect: () => void createSessionInProject(project, route).catch(() => {}),
                children: [
                  jsx(Codicon, { name: 'add', size: '0.875rem' }),
                  jsx('span', { children: `New session in ${projectLabel}` })
                ]
              }),
              // Chooser-path: New session (choose location)…
              jsxs(ContextMenuItem, {
                onSelect: () => openWhereDialog(route),
                children: [
                  jsx(Codicon, { name: 'add', size: '0.875rem' }),
                  jsx('span', { children: 'New session (choose location)…' })
                ]
              }),
              !project.isNoProject ? jsxs(ContextMenuItem, {
                onSelect: () => {
                  const slug = project.id || project.name || project.label || ''
                  host.navigate(`/cockpit?project=${encodeURIComponent(slug)}`)
                },
                children: [
                  jsx(Codicon, { name: 'zap', size: '0.875rem' }),
                  jsx('span', { children: 'Open Cockpit' })
                ]
              }) : null,
              projectCwd ? jsxs(ContextMenuItem, {
                onSelect: () => void copyWithToast(projectCwd, 'Project path'),
                children: [
                  jsx(Codicon, { name: 'copy', size: '0.875rem' }),
                  jsx('span', { children: 'Copy path' })
                ]
              }) : null
            ]
          })
        ]
      }),

      // Inner Sessions List
      expanded ? jsxs('div', {
        className: 'mt-1 flex flex-col',
        children: [
          jsx('div', {
            className: 'max-h-72 min-h-0 overflow-y-auto pl-2 pr-1 space-y-0.5',
            children: loadAll && fullQuery.status === 'pending'
              ? jsx('div', { className: `${hintStyle} px-2 py-1`, children: 'Loading full history…' })
              : sessions.length === 0
                ? jsx('div', { className: `${hintStyle} px-2 py-1`, children: 'No matching sessions' })
                : [
                    ...sessions.slice(0, shown).map((s) =>
                      jsx(SessionRow, {
                        session: s,
                        focused: s.id === currentId,
                        project,
                        allProjects,
                        route,
                        liveStatus: liveStatusForRow(liveActivity, route, s.id)
                      }, `${project.id}/${rowKey(route, s.id)}`)
                    ),
                    jsx(ShowMoreButton, { total: sessions.length, shown, onMore: () => setShown(shown + ROW_PAGE_SIZE) }, '__more__')
                  ]
          }),
          hasTruncated ? jsx('button', {
            type: 'button',
            className: 'mt-1 w-full rounded py-1 text-center text-[0.6875rem] font-medium text-(--ui-accent) hover:bg-(--chrome-action-hover) transition-colors',
            onClick: () => setLoadAll(true),
            children: `Show all ${totalCount} sessions`
          }) : null
        ]
      }) : null
    ]
  })
}

function ProjectBrowser({ route, liveActivity = null }) {
  useValue(tagsRevisionAtom)
  const q = useValue(queryAtom).trim()
  const currentId = useValue(focusAtom)

  const treeQuery = useQuery({
    queryKey: queryKey('projects-tree', route),
    queryFn: () => requestForRoute(route, 'projects.tree', { preview_limit: TREE_PREVIEW_LIMIT }),
    enabled: Boolean(route),
    refetchInterval: 20000,
    staleTime: 8000
  })

  if (treeQuery.status === 'pending') {
    return jsx('div', { className: `${hintStyle} p-3`, children: 'Loading project catalog…' })
  }

  if (treeQuery.status === 'error') {
    return jsx('div', {
      className: `${hintStyle} p-3`,
      role: 'alert',
      children: describeBrowseError(treeQuery.error, route, 'projects')
    })
  }

  const projects = [...(treeQuery.data?.projects ?? [])]
    .sort((a, b) => {
      // Keep Home / unassigned at the top like stock sidebar, then most active
      if (a.isNoProject) return -1
      if (b.isNoProject) return 1
      return (b.lastActive ?? 0) - (a.lastActive ?? 0)
    })

  if (projects.length === 0) {
    return jsx('div', { className: `${hintStyle} p-3`, children: 'No projects registered on this profile.' })
  }

  return jsxs('div', {
    className: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    children: [
      jsx(TagFilterBar, { route, className: 'px-2 pb-1 border-b border-(--ui-stroke-secondary)' }),
      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-2 py-1.5',
        children: projects.map((p) =>
          jsx(ProjectCard, { project: p, allProjects: projects, currentId, filterQuery: q, route, liveActivity }, `${routeKey(route)}/${p.id}`)
        )
      })
    ]
  })
}

// ── Navigator Shell (Main Pane) ──────────────────────────────────────────────

function useRouteCatalog(connectionId, profile) {
  const [routes, setRoutes] = useState([])
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const generation = useRef(0)

  const refresh = async () => {
    const requestGeneration = ++generation.current
    setStatus('loading')
    try {
      const next = await discoverRoutes()
      if (requestGeneration !== generation.current) return []
      if (next === null) {
        const fallback = legacyActiveRoute(profile)
        const legacy = fallback ? [fallback] : []
        setRoutes(legacy)
        setStatus(legacy.length ? 'legacy' : 'error')
        setError(legacy.length ? 'Profile browsing needs a newer Hermes Desktop; showing the active profile only.' : 'No active profile is available.')
        browseStateAtom.set(reconcileBrowseState({ manual: false, selected: null }, legacy, connectionId, profile))
        return legacy
      }
      setRoutes(next)
      setStatus(next.length ? 'ready' : 'error')
      setError(next.length ? '' : 'No profile routes are currently available.')
      browseStateAtom.set(reconcileBrowseState(browseStateAtom.get(), next, connectionId, profile))
      return next
    } catch (reason) {
      if (requestGeneration !== generation.current) return []
      setRoutes([])
      setStatus('error')
      setError(reason?.message || 'Profile routes are unavailable.')
      browseStateAtom.set(reconcileBrowseState(browseStateAtom.get(), [], connectionId, profile))
      return []
    }
  }

  useEffect(() => {
    generation.current += 1
    void refresh()
  }, [connectionId, profile])

  return { routes, status, error, refresh }
}

function ProfileSelector({ catalog, activeRoute }) {
  const browse = useValue(browseStateAtom)
  const duplicates = duplicateProfileNames(catalog.routes)
  const selected = browse.selected || (!browse.manual ? activeRoute : null)

  return jsxs('div', {
    className: 'border-b border-(--ui-stroke-secondary) px-2.5 py-2',
    children: [
      jsxs('div', {
        className: 'mb-1 flex items-center justify-between gap-2',
        children: [
          jsx('span', { className: hintStyle, children: 'Browse profile' }),
          jsx('button', {
            type: 'button',
            className: chipBtn,
            disabled: catalog.status === 'loading',
            title: 'Refresh profile routes and this profile’s data',
            onClick: async () => {
              await catalog.refresh()
              if (browseStateAtom.get().selected) invalidateRoute(browseStateAtom.get().selected)
            },
            children: jsx(IconOr, { icon: 'RefreshCw', glyph: '↻' })
          })
        ]
      }),
      catalog.routes.length
        ? jsx('div', {
            className: 'min-w-0 overflow-x-auto overflow-y-hidden',
            children: jsx('div', {
              className: 'flex w-max items-center gap-1',
              role: 'group',
              'aria-label': 'Navigator profile scope',
              children: catalog.routes.map(route => {
                const key = routeKey(route)
                const chosen = selected && key === routeKey(selected)
                const active = activeRoute && key === routeKey(activeRoute)
                const label = routeLabel(route, duplicates)
                return jsx('button', {
                  type: 'button',
                  key,
                  ...segmentProps(chosen),
                  'aria-pressed': Boolean(chosen),
                  'aria-label': `${label}${active ? ', active Desktop profile' : ''}`,
                  title: active ? `${label} — active Desktop profile` : `Browse ${label}`,
                  onClick: () => browseStateAtom.set({ manual: true, selected: route, unavailable: null }),
                  children: `${label}${active ? ' · active' : ''}`
                })
              })
            })
          })
        : jsx('div', { className: hintStyle, children: catalog.error || 'Loading profile routes…' }),
      browse.unavailable
        ? jsx('div', {
            className: `${hintStyle} mt-1`,
            children: `The selected profile (${routeLabel(browse.unavailable, duplicates)}) is no longer available. Choose another profile.`
          })
        : catalog.status === 'legacy'
          ? jsx('div', { className: `${hintStyle} mt-1`, children: catalog.error })
          : null
    ]
  })
}

// The full page is a route with no chrome of its own, so give it a way out:
// back to wherever the user came from, else home.
function closeNavigatorPage() {
  try {
    if (typeof window !== 'undefined' && window.history?.length > 1) {
      window.history.back()
      return
    }
  } catch {
    // fall through to home
  }
  host.navigate('/')
}

function NavigatorShell({ onClose } = {}) {
  const view = useValue(viewAtom)
  const q = useValue(queryAtom)
  const profile = useValue(host.state.profile)
  const connectionId = host.state.connectionId ? useValue(host.state.connectionId) : ''
  const browse = useValue(browseStateAtom)
  const catalog = useRouteCatalog(connectionId, profile)
  const activeRoute = activeRouteFrom(catalog.routes, connectionId, profile)
  const selectedRoute = browse.selected || (!browse.manual ? activeRoute : null)
  const liveRoute = activeRoute || (catalog.status === 'legacy' ? legacyActiveRoute(profile) : null)
  const liveQuery = useQuery(liveActivityQuery(liveRoute))
  const liveActivity = liveQuery.data || null
  const showLiveScope = Boolean(
    liveActivity?.route && (view === 'all' || (selectedRoute && routeKey(selectedRoute) !== routeKey(liveActivity.route)))
  )
  const whereState = useValue(whereStateAtom)
  const whereOpen = Boolean(whereState?.open)
  const selection = useValue(selectionAtom)
  const selectMode = Boolean(selection?.active)
  const isAll = view === 'all'

  // Warm the Timeline as soon as a profile is chosen, so the switch is instant.
  const selectedRouteKey = routeKey(selectedRoute)
  useEffect(() => {
    prefetchTimeline(selectedRoute)
  }, [selectedRouteKey])

  // WhereDialog starts the session on this route, so its project list comes from the same one:
  // a row in All agents can belong to another machine than the selected profile.
  const whereRoute = whereState?.route || selectedRoute
  const projectsQuery = useQuery({
    queryKey: queryKey('where-projects', whereRoute),
    queryFn: () => requestForRoute(whereRoute, 'projects.tree'),
    enabled: Boolean(whereRoute && whereOpen),
    staleTime: ROUTE_CACHE_TTL_MS
  })
  const availableProjects = (projectsQuery.data?.projects || [])

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col bg-(--ui-bg-primary) text-(--ui-text-primary)',
    children: [
      onClose ? jsxs('div', {
        className: 'flex items-center justify-between gap-2 border-b border-(--ui-stroke-secondary) px-2.5 py-1.5',
        children: [
          jsx('span', { className: 'text-[0.8125rem] font-semibold text-(--ui-text-primary)', children: 'Navigator' }),
          jsx('button', {
            type: 'button',
            className: chipBtn,
            'aria-label': 'Close Navigator',
            title: 'Close Navigator',
            onClick: onClose,
            children: jsx(Codicon, { name: 'close', size: '0.875rem' })
          })
        ]
      }) : null,
      isAll ? null : jsx(ProfileSelector, { catalog, activeRoute }),
      jsxs('div', {
        className: 'flex flex-col gap-2 border-b border-(--ui-stroke-secondary) p-2.5',
        children: [
          jsxs('div', {
            className: 'flex items-center justify-between gap-1',
            children: [
              jsxs('div', {
                className: 'flex items-center gap-1 rounded-md bg-(--ui-bg-subtle) p-0.5',
                children: [
                  jsx('button', {
                    type: 'button',
                    ...segmentProps(isAll),
                    title: 'The newest chats from every agent, one list',
                    onClick: () => setView('all'),
                    children: 'All agents'
                  }),
                  jsx('button', {
                    type: 'button',
                    ...segmentProps(view === 'projects'),
                    onClick: () => setView('projects'),
                    children: 'Projects'
                  }),
                  jsx('button', {
                    type: 'button',
                    ...segmentProps(view === 'sessions'),
                    title: 'The chats of the profile chosen below, newest activity first',
                    onClick: () => setView('sessions'),
                    children: 'Timeline'
                  })
                ]
              }),
              jsxs('div', {
                className: 'flex items-center gap-1',
                children: [
                  jsx('button', {
                    type: 'button',
                    className: chipBtn + (selectMode ? ' border-(--ui-accent) text-(--ui-accent)' : ''),
                    disabled: !selectedRoute || isAll,
                    'aria-pressed': selectMode,
                    title: isAll ? 'Bulk actions work on one agent: pick Projects or Timeline' : selectMode ? 'Exit select mode' : 'Select sessions for bulk actions',
                    onClick: () => setSelectMode(!selectMode),
                    children: jsx(Codicon, { name: 'checklist', size: '0.875rem' })
                  }),
                  jsx('button', {
                    type: 'button',
                    className: chipBtn,
                    disabled: !selectedRoute || isAll,
                    title: 'New session (choose location)',
                    onClick: () => openWhereDialog(selectedRoute),
                    children: jsx(Codicon, { name: 'add', size: '0.875rem' })
                  }),
                  jsx('button', {
                    type: 'button',
                    className: chipBtn,
                    disabled: !isAll && !selectedRoute,
                    title: isAll ? 'Refresh recent chats from all agents' : selectedRoute ? `Refresh ${routeLabel(selectedRoute)}` : 'Choose a profile first',
                    onClick: () => (isAll ? refreshAllRecent() : selectedRoute && invalidateRoute(selectedRoute)),
                    children: jsx(IconOr, { icon: 'RefreshCw', glyph: '↻' })
                  })
                ]
              })
            ]
          }),
          jsx('input', {
            type: 'search',
            placeholder: 'Filter sessions or projects…',
            value: q,
            onChange: (e) => queryAtom.set(e.target.value),
            className: 'w-full rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-subtle) px-2.5 py-1 text-xs text-(--ui-text-primary) outline-none placeholder:text-(--ui-text-quaternary) focus:border-(--ui-accent)'
          }),
          isAll ? null : jsx(SavedViewsBar, { route: selectedRoute }, routeKey(selectedRoute) || 'no-route')
        ]
      }),
      selectMode && selectedRoute && !isAll ? jsx(BulkBar, { route: selectedRoute }, routeKey(selectedRoute)) : null,
      jsx(LiveActivityBar, { liveActivity, showScope: showLiveScope }),
      jsx(WhereDialog, {
        open: whereOpen,
        onOpenChange: (val) => {
          if (!val) closeWhereDialog()
          else openWhereDialog(selectedRoute)
        },
        projects: availableProjects,
        route: whereRoute
      }),
      jsxs(ContextMenu, {
        children: [
          jsx(ContextMenuTrigger, {
            asChild: true,
            children: jsx('div', {
              className: 'min-h-0 flex flex-1 flex-col overflow-hidden',
              children: isAll
                ? jsx(AllRecentBrowser, { routes: catalog.routes, liveActivity }, 'all-recent')
                : selectedRoute
                  ? (view === 'projects'
                      ? jsx(ProjectBrowser, { route: selectedRoute, liveActivity }, routeKey(selectedRoute))
                      : jsx(SessionBrowser, { route: selectedRoute, liveActivity }, routeKey(selectedRoute)))
                  : jsx('div', { className: `${hintStyle} p-3`, children: catalog.error || 'Choose a profile to browse.' })
            })
          }),
          jsxs(ContextMenuContent, {
            className: 'w-48',
            children: [
              jsxs(ContextMenuItem, {
                disabled: !selectedRoute,
                onSelect: () => selectedRoute && openWhereDialog(selectedRoute),
                children: [
                  jsx(Codicon, { name: 'add', size: '0.875rem' }),
                  jsx('span', { children: 'New session (choose location)…' })
                ]
              }),
              jsx(ContextMenuSeparator, {}),
              jsxs(ContextMenuItem, {
                disabled: !selectedRoute,
                onSelect: () => selectedRoute && invalidateRoute(selectedRoute),
                children: [
                  jsx(Codicon, { name: 'refresh', size: '0.875rem' }),
                  jsx('span', { children: 'Refresh' })
                ]
              })
            ]
          })
        ]
      })
    ]
  })
}

// ── Plugin Registration ──────────────────────────────────────────────────────

export default {
  id: ID,
  name: 'Sidebar Navigator',
  description: 'Uncapped project session browser with inner scrolling and instant search.',
  defaultEnabled: true,

  register(ctx) {
    setPluginContext(ctx)

    // Another Desktop window may change this plugin's stored state; drop the
    // parsed-tags cache and repaint. (ctx.storage keys carry this prefix.)
    if (typeof window !== 'undefined') {
      ctx.addEventListener?.(window, 'storage', (event) => {
        if (!event?.key || String(event.key).includes(`hermes.plugin.${ID}.`)) {
          invalidateTagsCache()
          bumpTagsRevision()
          bumpViewsRevision()
        }
      })
    }

    // Hot prompt-cache flags come from the usage events the Desktop already receives: no RPC, no account refresh.
    for (const type of CACHE_WARM_EVENT_TYPES) ctx.onEvent?.(type, recordCacheWarmth)

    // 1. Layout Pane: Can be docked on the left rail or stacked alongside sessions
    ctx.register({
      id: 'navigator-pane',
      area: 'panes',
      title: 'Navigator',
      order: 15,
      data: { placement: 'left', width: '280px' },
      render: () => jsx(NavigatorShell, {})
    })

    // 2. Full-Page Route: Reachable via /navigator
    ctx.register({
      id: 'navigator-page',
      area: ROUTES_AREA,
      data: { path: '/navigator' },
      render: () => jsx(NavigatorShell, { onClose: closeNavigatorPage })
    })

    // 3. Sidebar Nav Item: Quick navigation icon in the left toolbar
    ctx.register({
      id: 'navigator-nav',
      area: SIDEBAR_NAV_AREA,
      data: {
        path: '/navigator',
        label: 'Navigator',
        codicon: 'list-tree'
      }
    })

    // 4. Command Palette Actions (Cmd/Ctrl + K)
    ctx.register({
      id: 'palette-open-all-recent',
      area: PALETTE_AREA,
      data: {
        id: 'navigator.all-recent',
        label: 'Sidebar Navigator: Recent Chats From All Agents',
        keywords: ['recent', 'recents', 'all', 'agents', 'profiles', 'latest', 'navigator'],
        action: 'navigator.all-recent',
        run: () => {
          setView('all')
          host.navigate('/navigator')
        }
      }
    })
    ctx.register({
      id: 'palette-open-navigator',
      area: PALETTE_AREA,
      data: {
        id: 'navigator.open',
        label: 'Sidebar Navigator: Open All Projects & Sessions',
        keywords: ['sidebar', 'projects', 'sessions', 'all', 'navigator', 'search'],
        action: 'navigator.open',
        run: () => {
          host.navigate('/navigator')
        }
      }
    })
  }
}
