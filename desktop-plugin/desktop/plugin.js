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
  archiveSession,
  archiveStoredSession,
  AllRecentBrowser,
  ProjectCard,
  NavigatorShell,
  DecisionsPanel,
  DecisionCard,
  TrailRow,
  decisionText,
  decisionAnswerMessage,
  decisionOtherDraft,
  decisionApprovalMessage,
  decisionContinueMessage,
  decisionChoices,
  decisionOutcomeLabel,
  draftDecision,
  fetchDecisions,
  navTabAtom,
  askedOnlyAtom,
  pinnedOnlyAtom,
  pinsRevisionAtom,
  setPinnedOnly,
  clearPendingPins,
  decisionSource,
  resetDecisionSource,
  refreshEngineSource,
  engineHealthQuery,
  NotesPanel,
  NavMenu,
  NavDialogs,
  NewNote,
  ChatSelect,
  noteChatChoices,
  notesChatAtom,
  linkNote,
  NOTE_CHAT_NONE_LABEL,
  NoteBody,
  TtlSelect,
  noteTimeLeft,
  navKeyDelta,
  pagePosition,
  stepPage,
  fetchNotes,
  fetchEngineSettings,
  addNote,
  saveNote,
  retimeNote,
  deleteNote,
  setNoteSharing,
  setNoteScope,
  clearTrail,
  exportNotes,
  notesViewAtom,
  notesPageAtom,
  notesDraftAtom,
  notesTtlAtom,
  notesEditAtom,
  navMenuAtom,
  navDialogAtom,
  TTL_CHOICES,
  DECISIONS_EMPTY_TEXT,
  CATCH_LABEL,
  CATCH_ON_TEXT,
  CATCH_OFF_TEXT,
  CatchSwitch,
  NOTES_EMPTY_TEXT,
  NOTES_OFF_TEXT,
  CONSENT_TEXT,
  SCOPE_CONSENT_TITLE,
  SCOPE_CONSENT_TEXT,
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
  describeAllRecentNotes,
  fetchAllRecent,
  invalidateRoute,
  refreshAllRecent,
  keepRecentRow,
  ALL_RECENT_LIMIT,
  LIVE_ACTIVITY_POLL_MS,
  CACHE_WARM_EVENT_TYPES,
  CACHE_WARM_MAX_ENTRIES,
  recordCacheWarmth,
  resetCacheWarmth,
  recordLastTurn,
  resetLastTurns,
  QUIET_TURN_MS,
  summarizeLiveActivity,
  fetchLiveActivity,
  liveActivityQuery,
  liveStatusForRow,
  formatLiveActivityParts,
  SessionStatusIcons,
  StateSprite,
  STATE_SPRITES,
  SPRITE_COLOURS,
  CacheFlame,
  SPRITE_CSS,
  chatState,
  YoloButton,
  YOLO_LOOKS,
  YOLO_MAX_ENTRIES,
  yoloParams,
  yoloChatId,
  setSessionYolo,
  recordSessionYolo,
  resetYolo,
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
  partitionBusy,
  removeFromSelection,
  runBulk,
  selectionAtom,
  selectSessions,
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
  // A choice that is away for now (`unavailable`) stays the user's choice, so it is selected again when it comes back.
  const choice = normalizeRoute(state?.selected) || normalizeRoute(state?.unavailable)
  const selected = choice ? reconcileRoute(choice, available) : null
  if (state?.manual) {
    return selected
      ? { manual: true, selected, unavailable: null }
      : { manual: true, selected: null, unavailable: choice }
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
// The canonical stored list leaves out every chat that is OPEN in the gateway, by design:
// those are in its `scope: 'live'` list, which is read too (readOpenChats).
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
  savedChats.clear()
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

/** One page of the canonical stored list, checked. */
async function readStoredPage(route, asked, limit, cursor) {
  let answer
  try {
    answer = await requestForRoute(route, 'session.list', { ...asked, limit, ...(cursor ? { cursor } : {}) })
  } catch (error) {
    if (cursor && error && typeof error === 'object') laterPageFailures.add(error)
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
  return answer
}

/** The chats that are open in a canonical gateway: at most 200, and there is no further page. */
async function readOpenChats(route, asked) {
  try {
    const answer = await requestForRoute(route, 'session.list', { ...asked, scope: 'live', limit: SESSION_PAGE_LIMIT })
    if (answer?.scope !== 'live' || !Array.isArray(answer.sessions)) throw new Error('Session list did not return the open chats')
    return answer.sessions
  } catch (error) {
    if (error && typeof error === 'object') laterPageFailures.add(error)
    throw error
  }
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
  let pages = 0
  let open = null
  do {
    const answer = await readStoredPage(route, asked, Math.min(SESSION_PAGE_LIMIT, SESSIONS_LIMIT - byId.size), cursor)
    // The first page shows that this is a canonical gateway. The open chats load beside the other pages.
    if (!open) {
      open = readOpenChats(route, asked)
      open.catch(() => {}) // reported by the await below, unless a page fails first
    }
    // Pages are built one by one, so a conversation can come back on a later page.
    for (const row of answer.sessions) if (row?.id != null && !byId.has(row.id)) byId.set(row.id, row)
    cursor = answer.next_cursor
    pages += 1
  } while (cursor && pages < MAX_SESSION_PAGES && byId.size < SESSIONS_LIMIT)
  return { sessions: [...byId.values()], scope: 'stored', open: await open, asked, cursor, pages }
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

// ── Every chat in the Timeline ──
// The gateway's list alone is not every chat: empty automatic runs use places in its 500 rows,
// and a canonical gateway leaves out chats that it did not adopt (messaging, API). So the
// Timeline adds what "All agents" reads for this one profile (fetchAgentRecent). That read is
// kept for a minute. It is read again when a chat left the gateway's list (archived or deleted
// elsewhere), and after a change in this window. When it cannot give every chat (no server half,
// another machine in focus), the further pages of a canonical list are read, also once a minute.
const SAVED_CHATS_MS = 60 * 1000
// route key -> { at, value, older, answer, further, ids }
const savedChats = new Map()

const hasMessages = row => (row?.message_count ?? 0) > 0

function askSavedChats(route, before) {
  // Until the answer is there, the last one counts.
  const entry = { at: Date.now(), value: before?.value, older: before?.older }
  entry.answer = fetchAgentRecent(route, host, { rest: pluginRest, ownerNow: focusedOwner }).then(value => { entry.value = value })
  savedChats.set(routeKey(route), entry)
  return entry
}

/** The stored pages after the first 500 rows, until 500 chats with messages, 10 pages in all, or the end. */
async function readFurtherPages(route, { sessions, asked, cursor, pages }) {
  const further = []
  let chats = sessions.filter(hasMessages).length
  while (cursor && pages < MAX_SESSION_PAGES && chats < SESSIONS_LIMIT) {
    const answer = await readStoredPage(route, asked, SESSION_PAGE_LIMIT, cursor)
    further.push(...answer.sessions)
    chats += answer.sessions.filter(hasMessages).length
    cursor = answer.next_cursor
    pages += 1
  }
  return { sessions: further, cursor }
}

/** Every id that names the chat of this row, in either answer. */
function chatIds(row) {
  const lineage = Array.isArray(row._lineage_ids) ? row._lineage_ids : []
  return [row.id, row.session_id, row.resolved_id, row._lineage_root_id, ...lineage].map(text).filter(Boolean)
}

// A chat that was compacted or reset has more than one id. A row, and the tags, pin, colour and unread
// mark of its chat, keep the id that the view gives. A shared gateway lists the chat by the first id.
// Two rules. A check that can only REFUSE (is the chat at work, is it in focus) asks for every id that
// this window ever saw with the chat (idsOfChat): a chat at work must be found under each of its ids.
// A step that CHANGES or removes something asks only for the ids in the row that was drawn last (ownIds):
// Hermes can later list one chat as two, and then the older ids name another chat.
const knownChatIds = new Map() // rowKey -> every id of that chat, for a chat that has more than one
const rowChatIds = new Map() // rowKey -> the ids in the row that was drawn last under that id

/** Each row notes its chat when it is drawn, so a chat that a user can click or tick is known. */
function noteChatIds(session, route) {
  rowChatIds.set(rowKey(route, session.id), [...new Set(chatIds(session))])
  const known = idsOfChat(session.id, route)
  const ids = chatIds(session)
  if (ids.every(id => known.includes(id))) return
  const all = [...new Set([...ids, ...ids.flatMap(id => idsOfChat(id, route))])]
  for (const id of all) knownChatIds.set(rowKey(route, id), all)
}

function idsOfChat(sessionId, route) {
  return knownChatIds.get(rowKey(route, sessionId)) ?? [sessionId]
}

function ownIds(sessionId, route) {
  return rowChatIds.get(rowKey(route, sessionId)) ?? [sessionId]
}

const sameChat = (one, other, route) => ownIds(one, route).includes(other) || ownIds(other, route).includes(one)

/**
 * One row for each chat. A chat that the gateway lists keeps the gateway's row and id, because the row actions,
 * tags and pins go by that id. A chat that only state.db shows is added.
 */
function mergeChats(route, list, saved, older) {
  const canonical = list.scope === 'stored'
  const seen = new Set()
  const once = rows => rows.filter(row => row?.id != null && !seen.has(row.id) && seen.add(row.id)).map(row => ({ ...row }))
  const open = once(list.open ?? [])
  const history = once([...list.sessions, ...(older?.sessions ?? [])])
  const rows = [...open, ...history]
  const untimed = !history.some(activityOf)
  const byId = new Map()
  const name = row => { for (const id of chatIds(row)) if (!byId.has(id)) byId.set(id, row) }
  rows.forEach(name)
  for (const session of saved?.sessions ?? []) {
    if (session?.id == null || recentOwnerOf(session, route.connectionId) !== route.connectionId) continue
    const ids = chatIds(session)
    const known = ids.map(id => byId.get(id)).find(Boolean)
    if (known) {
      if (!activityOf(known) && activityOf(session)) known.last_active = activityOf(session)
      if (!hasMessages(known) && hasMessages(session)) known.message_count = session.message_count
      if (session._lineage_ids && !known._lineage_ids) known._lineage_ids = session._lineage_ids
      continue
    }
    if (!keepRecentRow(session) || ids.some(id => justDeleted(rowKey(route, id)))) continue
    // After a compaction or a reset, a canonical gateway still calls its chat by the first id, which is then
    // `chat_id`. In a messaging chat `chat_id` is the platform's own id, so the lineage must hold it.
    const first = text(session.chat_id)
    const row = canonical && session._lineage_ids?.includes(first) ? { ...session, id: first } : session
    rows.push(row)
    for (const id of ids) byId.set(id, row)
  }
  // A list without times is newest activity first. Beside rows that have a time, each row needs one: it was
  // active no earlier than the row after it.
  if (untimed && rows.some(activityOf)) {
    let newest = 0
    for (const row of history.reverse()) {
      if (!activityOf(row)) row.last_active = Math.max(newest, Number(row.started_at) || 0)
      newest = Math.max(newest, activityOf(row))
    }
  }
  return rows
}

/** The Timeline's data: { sessions, complete }. `complete` false: a chat can be missing. Unset: go by the row count. */
async function fetchTimeline(route) {
  let kept = savedChats.get(routeKey(route))
  if (!(Date.now() - kept?.at < SAVED_CHATS_MS)) kept = askSavedChats(route, kept)
  const list = await fetchSessionList(route)
  const ids = new Set([...(list.open ?? []), ...list.sessions].filter(hasMessages).map(row => row.id))
  // Not the old answer here, also not for a moment: it holds the chat that left.
  if (kept.ids && [...kept.ids].some(id => !ids.has(id))) kept = askSavedChats(route)
  kept.ids = ids
  await inTime(kept.answer)
  const covered = Boolean(kept.value?.covered)
  if (kept.value && !covered && list.cursor) {
    // After a failed read the old pages do not count: they can hold a chat that is gone.
    kept.further ??= readFurtherPages(route, list).then(older => { kept.older = older }, () => { kept.older = undefined })
    await inTime(kept.further)
  }
  // Old further pages count only while the list still has more: else a chat that left would stay for good.
  const older = covered || !list.cursor ? null : kept.older
  const openCut = list.open?.length >= SESSION_PAGE_LIMIT
  return {
    sessions: mergeChats(route, list, kept.value, older),
    complete: covered ? !kept.value.full : openCut ? false : list.scope === 'stored' ? !(older ?? list).cursor : undefined
  }
}

// One definition for the Timeline's session list, shared by the Timeline and the
// prefetch that warms it when the Navigator opens (same key, same fetch).
function sessionListQuery(route) {
  return {
    queryKey: queryKey('sessions', route),
    queryFn: () => fetchTimeline(route),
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
// gateway is dialled. The host asks for the newest-created rows, caps one read at
// 500 and cannot leave cron or one-shot runs out, so those take places from real
// chats. For the agent in focus, Navigator's server half adds a second read with
// those runs removed first and the order by last activity. When a machine returns a
// full page, its other agents are asked one by one (fetchAgentRecent). The panel
// names an agent whose older chats can still be missing.
// The list reads again while it shows (timer), on window focus, and after a chat
// turn in this window.
const ALL_RECENT_LIMIT = 500
const ALL_RECENT_STALE_MS = 30 * 1000
const ALL_RECENT_POLL_MS = 60 * 1000
const ALL_RECENT_EVENT_TYPES = ['message.start', 'message.complete']
const ALL_RECENT_EVENT_GAP_MS = 10 * 1000
// Sources the official recents leave out (workers, tool runs, one-shot runs, cron).
const ALL_RECENT_HIDDEN_SOURCES = new Set(['kanban', 'tool', 'oneshot', 'cron'])
const ALL_RECENT_UNSUPPORTED = 'all_recent_unsupported'
// Every agent of a machine with a full page is read by itself, at most this many at one moment. Such an answer
// is used again for 5 minutes, unless you press Refresh or change a chat there.
const RECENT_AGENTS_AT_ONCE = 9
const RECENT_AGENT_MS = 5 * 60 * 1000
// The server half of another agent costs more than a read: Hermes starts one process for it (about 90 MB)
// and keeps it. So the list asks it for at most this many agents beside the one in focus.
const RECENT_HALVES_MAX = 9
// The list waits this long for them. A later answer shows with the next read.
const RECENT_AGENT_WAIT_MS = 5 * 1000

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

/** The recent chats of one agent from Navigator's server half. Null: no usable answer. Never throws. */
async function askServerRecent(rest, path) {
  try {
    const payload = await rest(path)
    if (!Array.isArray(payload?.sessions) || payload.errors?.length) return null
    return {
      sessions: payload.sessions.filter(Boolean).map(({ connection_id: _ignored, ...session }) => session),
      full: Number(payload.total) > payload.sessions.length
    }
  } catch {
    return null
  }
}

const machineOf = owner => (owner ? text(owner.connectionId) || LEGACY_ACTIVE_CONNECTION : null)

// The server half answers for the focused agent's machine only, so its rows are
// stamped with that machine and dropped if the focus moves during the read. Any
// failure leaves the list as the Desktop read gives it.
async function fetchServerRecent({ rest, ownerNow }) {
  if (typeof rest !== 'function') return null
  const before = ownerNow()
  if (!before) return null
  const answer = await askServerRecent(rest, `/sessions/recent?limit=${ALL_RECENT_LIMIT}`)
  const after = ownerNow()
  if (!answer || !after || machineOf(after) !== machineOf(before) || text(after.profile) !== text(before.profile)) return null
  return { ...answer, connectionId: machineOf(before), profile: text(before.profile) }
}

/** Does this page of the Desktop read hold every chat that it was asked for? */
const wholePage = page => Array.isArray(page?.sessions) && page.sessions.length < ALL_RECENT_LIMIT && !page.errors?.length

/**
 * The recent chats of one agent: { sessions, covered, full }. First Desktop's own read of that agent, on its
 * own connection. When that page is full, chats can be missing, and Navigator's server half is asked. That
 * works only on the machine of the chat in focus: `ctx.rest` always goes there, and `profile` in the path
 * names the agent. Hermes checks that this Desktop may read it. Never throws.
 */
async function fetchAgentRecent(route, transportHost, { rest, ownerNow }) {
  const own = answer => answer?.sessions.every(session => (text(session?.profile) || 'default') === route.profile)
  let page = null
  try {
    page = await transportHost.listPersistedSessions(isLegacyRoute(route) ? null : route, { profile: route.profile, limit: ALL_RECENT_LIMIT })
  } catch {
    // The server half may still answer.
  }
  const sessions = Array.isArray(page?.sessions) && own(page) ? page.sessions : []
  if (own(page) && wholePage(page)) return { sessions, covered: true, full: false }
  // Desktop picks the machine at the moment of the call, so nothing may wait between this check and the call.
  if (typeof rest === 'function' && machineOf(ownerNow()) === route.connectionId) {
    const answer = await askServerRecent(rest, `/sessions/recent?limit=${ALL_RECENT_LIMIT}&profile=${encodeURIComponent(route.profile)}`)
    // A server that does not read `profile` answers for the agent in focus: that is no answer of this one.
    if (own(answer)) return { ...answer, covered: true }
  }
  return { sessions, covered: false, full: false }
}

// route key -> { at, answer }: the last fetchAgentRecent of each agent.
const agentRecent = new Map()
const recentHalves = new Set() // the route keys of the other agents whose server half was asked
const recentQueue = []
let recentRunning = 0

/** Runs `job` when fewer than RECENT_AGENTS_AT_ONCE others run. */
async function inTurn(job) {
  if (recentRunning < RECENT_AGENTS_AT_ONCE) recentRunning += 1
  else await new Promise(resolve => recentQueue.push(resolve))
  try {
    return await job()
  } finally {
    // The place goes to the next one that waits.
    if (recentQueue.length) recentQueue.shift()()
    else recentRunning -= 1
  }
}

/** Resolves when `answer` does, or after RECENT_AGENT_WAIT_MS with `late`. `answer` must not reject. */
function inTime(answer, late) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(late), RECENT_AGENT_WAIT_MS)
    void answer.then(value => {
      clearTimeout(timer)
      resolve(value)
    })
  })
}

const NOT_READ = { sessions: [], covered: false, full: false }

/** fetchAgentRecent, but the server half of another agent is asked only within RECENT_HALVES_MAX. */
function fetchAgentWithinLimit(route, transportHost, { rest, ownerNow }) {
  const key = routeKey(route)
  const limited = async path => {
    const focused = machineOf(ownerNow()) === route.connectionId && text(ownerNow()?.profile) === route.profile
    if (!focused && !recentHalves.has(key) && recentHalves.size >= RECENT_HALVES_MAX) throw new Error('the limit of server halves')
    if (!focused) recentHalves.add(key)
    return rest(path)
  }
  return fetchAgentRecent(route, transportHost, { rest: typeof rest === 'function' ? limited : null, ownerNow })
}

function agentRecentOnce(route, transportHost, server) {
  const key = routeKey(route)
  if (!(Date.now() - agentRecent.get(key)?.at < RECENT_AGENT_MS)) {
    const entry = { at: Date.now() }
    agentRecent.set(key, entry)
    // After a Refresh, a read that still waits for its turn is not needed.
    entry.answer = inTurn(() => (agentRecent.get(key) === entry ? fetchAgentWithinLimit(route, transportHost, server) : NOT_READ))
  }
  return inTime(agentRecent.get(key).answer, NOT_READ)
}

// The chats this window deleted (row key -> time). Desktop shares equal reads in flight, so a
// list read that started before the Delete can answer after it and bring the row back until
// the next read. The rows stay out for as long as Desktop lets one such read run.
const DELETED_ROW_MS = 60 * 1000
const deletedRows = new Map()

function noteDeleted(sessionIds, route) {
  for (const id of sessionIds.flatMap(id => ownIds(id, route))) deletedRows.set(rowKey(route, id), Date.now())
}

function justDeleted(key) {
  return deletedRows.has(key) && Date.now() - deletedRows.get(key) < DELETED_ROW_MS
}

async function fetchAllRecent(routes, transportHost = host, server = { rest: pluginRest, ownerNow: focusedOwner }) {
  if (typeof transportHost?.listPersistedSessions !== 'function') {
    const unsupported = new Error('“All agents” needs a newer Hermes Desktop (it reads sessions across agents with listPersistedSessions).')
    unsupported.code = ALL_RECENT_UNSUPPORTED
    throw unsupported
  }
  const sources = recentSources(routes)
  const [settled, served] = await Promise.all([
    Promise.allSettled(
      sources.map(source => transportHost.listPersistedSessions(source.route, { profile: 'all', limit: ALL_RECENT_LIMIT }))
    ),
    fetchServerRecent(server)
  ])
  if (sources.length > 0 && settled.every(outcome => outcome.status === 'rejected')) {
    throw new Error(text(settled[0].reason?.message ?? settled[0].reason) || 'read failed')
  }
  const focused = sources.some(source => source.connectionId === served?.connectionId) ? served : null
  const isFocused = route => route.connectionId === focused?.connectionId && route.profile === focused.profile
  // The answer of the agent in focus is fresh each time. An older one must not count when the focus moves away.
  const agents = normalizeRoutes(routes)
  for (const route of agents) if (isFocused(route)) agentRecent.delete(routeKey(route))
  // A machine whose page is not full gave every chat, so its agents are not asked one by one.
  const fullMachines = sources.filter((_, index) => settled[index].status === 'fulfilled' && !wholePage(settled[index].value))
  const toAsk = agents.filter(route => fullMachines.some(m => m.connectionId === route.connectionId) && !isFocused(route))
  const asked = await Promise.all(toAsk.map(async route => ({ route, ...(await agentRecentOnce(route, transportHost, server)) })))
  const covers = route => isFocused(route) || asked.some(answer => answer.covered && routeKey(answer.route) === routeKey(route))
  const rows = []
  const errors = []
  const capped = []
  const uncovered = []
  for (const { connectionId } of fullMachines) {
    const here = agents.filter(route => route.connectionId === connectionId)
    const missing = here.filter(route => !covers(route))
    if (missing.length === here.length) capped.push(connectionId)
    else uncovered.push(...missing.map(route => routeLabel(route, duplicateProfileNames(agents))))
  }
  const seen = new Set()
  const lost = new Set()
  const add = (session, owner) => {
    if (!keepRecentRow(session)) return
    const route = recentRouteFor(routes, owner, session.profile)
    // A chat whose agent is not in the catalogue cannot be opened or changed from here.
    // Each such chat is counted once, however many reads returned it.
    if (!route) {
      lost.add(`${owner}\u0000${session.id}`)
      return
    }
    const key = rowKey(route, session.id)
    if (seen.has(key) || justDeleted(key)) return
    seen.add(key)
    rows.push({ session, route })
  }
  for (const session of focused?.sessions ?? []) add(session, focused.connectionId)
  settled.forEach((outcome, index) => {
    const source = sources[index]
    if (outcome.status === 'rejected') {
      errors.push({ connectionId: source.connectionId, message: text(outcome.reason?.message ?? outcome.reason) || 'read failed' })
      return
    }
    const sessions = Array.isArray(outcome.value?.sessions) ? outcome.value.sessions : []
    for (const session of sessions) add(session, recentOwnerOf(session, source.connectionId))
  })
  // Last, because these answers can be 5 minutes old: where a machine gave the chat too, that row counts.
  for (const { route, sessions } of asked) for (const session of sessions) add(session, route.connectionId)
  rows.sort((a, b) => sessionRecency(b.session) - sessionRecency(a.session))
  return { rows, errors, capped, uncovered, trimmed: Boolean(focused?.full) || asked.some(answer => answer.full), unroutable: lost.size }
}

// ── Live activity (active agent) ─────────────────────────────────────────────
// One active-agent poll (`session.active_list` + `subagent.roster`, every 10 s
// while Navigator is open) feeds BOTH the live summary bar and per-row title
// suffix icons (needs you, quiet, subagents with count, background processes).
// Never dials idle agents; degrades gracefully if an older backend lacks one RPC.
const LIVE_ACTIVITY_POLL_MS = 10 * 1000
// An older answer is not shown: the query keeps the last good one while the poll fails or hangs.
const LIVE_STALE_MS = 30 * 1000
// Matches Desktop's SESSION_WATCHDOG_TIMEOUT_MS (5 minutes of silence on a working turn).
const QUIET_TURN_MS = 5 * 60 * 1000
const LIVE_ACTIVITY_PREFIX = [ID, 'live-activity']
// The size of the hot-cache flame: more than 50 minutes left, 10 to 50, less than 10.
const FLAME_TALL_MS = 50 * 60 * 1000
const FLAME_EMBER_MS = 10 * 60 * 1000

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

// How the last turn of a chat ended, from the same events. Desktop hears the turns of each chat that it
// opened, in focus or not, and of no other chat. For a chat that was not heard, nothing is claimed.
const TURN_EVENT_TYPES = ['message.start', 'message.complete']
// runtime session id -> { end, machine, profile, settled, messages }. In memory only. One record for each id:
// on a shared gateway the runtime id is the stored id, so a copy of a chat in another profile has the same one.
const lastTurns = new Map()

/** 'done' | 'stopped' | 'failed', or null for an end that is none of these. */
function turnEnd(payload) {
  if (payload.status === 'error') return 'failed'
  // `failure_reason` and `unsaved`: the reply is there, but Hermes could not keep it.
  if (payload.status === 'complete') return payload.failure_reason || payload.unsaved ? null : 'done'
  // `interrupted` is not always a stop by the user. `paused`: a program stops the turn and continues it.
  // `warning`: a shared gateway says that its own restart or shutdown ended the turn.
  if (payload.status === 'interrupted') return payload.paused || payload.warning ? null : 'stopped'
  return null
}

function recordLastTurn(event) {
  const runtimeId = text(event?.session_id)
  if (!runtimeId) return
  if (event.type === 'message.start') lastTurns.delete(runtimeId)
  // Without a status it is not the end of a turn: for example, a queued message that was withdrawn.
  if (event.type !== 'message.complete' || !text(event.payload?.status)) return
  lastTurns.delete(runtimeId) // re-insert: the Map's order is the eviction order
  const end = turnEnd(event.payload)
  const machine = eventMachine(event)
  const profile = text(event.profile) // Desktop puts it on each event
  if (end && profile && machine !== null) lastTurns.set(runtimeId, { end, machine, profile, settled: false, messages: null })
  while (lastTurns.size > CACHE_WARM_MAX_ENTRIES) lastTurns.delete(lastTurns.keys().next().value)
}

function resetLastTurns() {
  lastTurns.clear()
}

/** The end of the last turn for one row of `session.active_list`, or null. */
function lastTurnOf(item, route) {
  const runtimeId = text(item?.id)
  const turn = lastTurns.get(runtimeId)
  // A shared gateway names the agent as Hermes does (`targetProfile`), another one as Desktop does (`profile`).
  if (!turn || turn.machine !== routeMachine(route) || ![route.targetProfile, route.profile].includes(turn.profile)) return null
  const idle = (text(item.status).toLowerCase() || 'idle') === 'idle'
  const messages = item.message_count ?? null
  if (!turn.settled) {
    // The poll can see the last moments of the turn that just ended, so the first idle answer is the base.
    if (idle) Object.assign(turn, { settled: true, messages })
  } else if (!idle || messages !== turn.messages) {
    lastTurns.delete(runtimeId) // a later turn that Desktop did not hear
    return null
  }
  return turn.end
}

function toEpochMs(raw) {
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return 0
  return value > 1e12 ? value : value * 1000
}

const flameSize = msLeft => (msLeft > FLAME_TALL_MS ? 'tall' : msLeft >= FLAME_EMBER_MS ? 'medium' : msLeft > 0 ? 'ember' : null)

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
        flame: null,
        lastTurn: null,
        mainRead: extras?.activeAvailable !== false, // was the state of the main chat read?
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
    // Off: `last_active` is not the time of the last output (on a shared gateway it is the start of the
    // chat), so every working chat older than 5 minutes read as silent. Turn this on again only with a
    // real time of the last output.
    const quiet = false
    const quietMinutes = 0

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
          entry.flame = flameSize(warmUntilMs - nowMs)
        }
      }
    }
  }

  for (const [storedId, end] of Object.entries(extras?.lastTurnByStoredId || {})) ensure(storedId).lastTurn = end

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
  const lastTurnByStoredId = Object.create(null)
  for (const item of activeSessions) {
    const runtimeId = text(item?.id)
    const end = lastTurnOf(item, normalized)
    // A mark says that nothing happens now. Without the roster, subagents can still work.
    if (end && rosterAvailable) lastTurnByStoredId[text(item.session_key) || runtimeId] = end
    if (!runtimeId || !cacheWarmByRuntimeId.has(runtimeId)) continue
    const storedId = text(item.session_key) || runtimeId
    const warmUntil = cacheWarmByRuntimeId.get(runtimeId)
    const known = usageByStoredId[storedId]
    if (!known || warmUntil > known.cache_warm_until) usageByStoredId[storedId] = { cache_warm_until: warmUntil }
  }

  return {
    ...summarizeLiveActivity(activeSessions, rosterSessions, nowMs, normalized, { usageByStoredId, lastTurnByStoredId, statusSnapshot, activeAvailable }),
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

/** `session`: a row, or one id. A shared gateway names the turn by the first id of a chat and its subagents by the newest. */
function liveStatusForRow(liveActivity, route, session) {
  if (!session || !liveActivity?.byStoredId || !liveActivity.route || !route) return null
  if (routeKey(route) !== routeKey(liveActivity.route)) return null
  const ids = typeof session === 'object' ? new Set(chatIds(session)) : [text(session)]
  const found = [...ids].map(id => liveActivity.byStoredId[id]).filter(Boolean)
  if (found.length < 2) return found[0] || null
  const sum = field => found.reduce((total, entry) => total + entry[field], 0)
  return {
    ...(found.find(entry => entry.inMemory) ?? found[0]),
    subagents: sum('subagents'),
    background: sum('background'),
    tasks: found.flatMap(entry => entry.tasks)
  }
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
// 'default' = chosen when the Navigator renders, so a Desktop that publishes
// listPersistedSessions after this module loads still opens on All agents (preview.8).
const viewAtom = atom('default')
function defaultView() {
  return typeof host?.listPersistedSessions === 'function' ? 'all' : 'projects'
}
function resolveView(raw) {
  return raw === 'all' || raw === 'projects' || raw === 'sessions' ? raw : defaultView()
}
const queryAtom = atom('')
const browseStateAtom = atom({ manual: false, selected: null, unavailable: null })
// Stand-in for a Desktop that has no focused-busy flag, so SessionRow can read
// one atom on every render instead of calling a hook only for the focused row.
const idleBusyAtom = atom(false)
// The same for a Desktop without host.state.busyBySession: the real useValue throws on a
// missing store, which blanked every row and project card (preview.8).
const noBusyMapAtom = atom({})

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
  savedChats.delete(routeKey(route)) // before the Timeline reads again
  queryClient.invalidateQueries({ queryKey: queryKey('sessions', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('projects-tree', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('projects-list', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('project-sessions', route) })
  queryClient.invalidateQueries({ queryKey: queryKey('live-activity', route) })
  // The All agents list shows this route's chats too: a rename, move, archive or delete shows at once.
  agentRecent.delete(routeKey(route))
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
// Desktop drops a write without an error when the browser storage is full or
// blocked. So each write is read back, and one that did not land throws: every
// caller tells the user, and the cache never shows a value that is not stored.
const NOT_STORED = 'The browser storage of Hermes Desktop is full or blocked, so this change was not saved.'

function withReadCache(storage) {
  const cache = new Map()
  // Marks of the preview build that could not be stored yet (see carryPreviewMarks): they show
  // from memory, and the next write of that key that lands contains them.
  const held = new Map()
  const toFlag = new Set()
  const landed = key => {
    held.delete(key)
    if (!toFlag.has(key)) return
    storage.set(CARRIED_PREFIX + key, true)
    if (storage.get(CARRIED_PREFIX + key, null) === true) toFlag.delete(key)
  }
  return {
    get(key, fallback) {
      if (held.has(key)) return held.get(key)
      if (!cache.has(key)) cache.set(key, storage.get(key, null))
      const value = cache.get(key)
      return value === null || value === undefined ? fallback : value
    },
    hold(key, value) {
      held.set(key, value)
      toFlag.add(key)
    },
    set(key, value) {
      storage.set(key, value)
      if (JSON.stringify(storage.get(key, null)) !== JSON.stringify(value)) {
        cache.delete(key) // the next read shows what is stored
        throw new Error(NOT_STORED)
      }
      cache.set(key, value)
      landed(key)
    },
    remove(key) {
      storage.remove(key)
      if (storage.get(key, null) !== null) throw new Error(NOT_STORED)
      cache.set(key, null)
      landed(key)
    },
    clear() {
      cache.clear()
    }
  }
}

// ── Carry-over from the 2.0.0 preview build ──
//
// The public line (0.x) had this plugin's id, so its marks are already in ctx.storage. The preview
// build had its own id. Desktop keeps ctx.storage as JSON under `hermes.plugin.<plugin id>.<key>`
// in localStorage (apps/desktop/src/contrib/plugin.ts), so ctx.storage cannot see the preview's
// marks. At each start, every preview key that was not carried yet is added to this plugin's value.
// Nothing under the preview's id is changed or deleted. A key counts as carried only after the new
// value and its flag were read back, so a full storage tries again at the next start.
const PREVIEW_ID = 'sidebar-navigator-v2forked'
const PREVIEW_PREFIX = `hermes.plugin.${PREVIEW_ID}.`
const CARRIED_PREFIX = 'carriedFromPreview.'
const BEFORE_PREVIEW_PREFIX = 'beforePreview.'
const PREVIEW_TAGS_FLAG = 'v1TagsImported' // set when the preview had copied the public line's tags

function previewValue(key) {
  try {
    const raw = window.localStorage.getItem(PREVIEW_PREFIX + key)
    return raw === null ? null : JSON.parse(raw)
  } catch {
    return null
  }
}

// Every preview key with its value. A tag flag with no tags means that the user removed them all.
function previewMarks() {
  const marks = new Map()
  try {
    const page = window.localStorage
    for (let i = 0; i < page.length; i += 1) {
      const name = page.key(i)
      if (!name?.startsWith(PREVIEW_PREFIX)) continue
      const key = name.slice(PREVIEW_PREFIX.length)
      if (!key.startsWith(`${PREVIEW_TAGS_FLAG}.`)) marks.set(key, previewValue(key))
      else {
        const tagsKey = TAGS_STORAGE_BASE + key.slice(PREVIEW_TAGS_FLAG.length)
        if (page.getItem(PREVIEW_PREFIX + tagsKey) === null) marks.set(tagsKey, {})
      }
    }
  } catch {
    // No page storage: nothing to carry.
  }
  return marks
}

const listOf = value => (Array.isArray(value) ? value : [])
const mapOf = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

// One value from both. The preview's value is the newer one, so it goes first and wins a conflict.
// `dropped` says that something of `own` is not in the result.
function mergePreview(key, own, preview) {
  const [base, scope] = key.split('.v2.')
  if (base === 'pins' || base === 'unread') return { value: [...new Set([...listOf(preview), ...listOf(own)])] }
  if (base === 'colors') return { value: { ...mapOf(own), ...mapOf(preview) } }
  if (base === 'views') {
    const names = new Set(listOf(preview).map(view => normalizeViewName(view?.name).toLowerCase()))
    const value = [...listOf(preview), ...listOf(own).filter(view => !names.has(normalizeViewName(view?.name).toLowerCase()))]
    return { value, dropped: value.length > VIEWS_MAX }
  }
  if (base === TAGS_STORAGE_BASE) {
    const tags = cleanTagsMap(preview)
    const all = mergeTagMaps(tags, cleanTagsMap(own))
    // The preview had these tags already: one that is missing there was removed by the user.
    if (previewValue(`${PREVIEW_TAGS_FLAG}.v2.${scope}`) !== true) return { value: all }
    return { value: tags, dropped: JSON.stringify(all) !== JSON.stringify(tags) }
  }
  return { value: own ?? preview }
}

function carryPreviewMarks() {
  if (typeof window === 'undefined') return
  for (const [key, preview] of previewMarks()) {
    if (preview === null) continue // damaged: nothing to carry
    if (pluginStorage.get(CARRIED_PREFIX + key, false) === true) continue
    const own = pluginStorage.get(key, null)
    const { value, dropped } = mergePreview(key, own, preview)
    try {
      if (dropped) pluginStorage.set(BEFORE_PREVIEW_PREFIX + key, own)
      pluginStorage.set(key, value)
      pluginStorage.set(CARRIED_PREFIX + key, true)
    } catch {
      pluginStorage.hold(key, value)
    }
  }
}

// Replaced by ctx.storage in register(). The in-memory default keeps helpers
// usable before registration and in tests.
let pluginStorage = withReadCache(createMemoryStorage())

// Runs one change of a stored mark from a click. False (and an error shown) when it was not stored.
function saveMark(change, title) {
  try {
    change()
    return true
  } catch (err) {
    host.notifyError?.(err, title)
    return false
  }
}

let pluginOs = null
// Routes whose legacy localStorage tags were already looked for this session.
const legacyTagsChecked = new Set()

const PINNED_ONLY_STORAGE_KEY = 'ui.pinnedOnly'
const pinnedOnlyAtom = atom(false)
// The row marks revision: pins, and since preview.8 also the unread marks and colours. Rows read
// those marks on every render and subscribe to this one atom; the storage event bumps it.
const pinsRevisionAtom = atom(0)
let pinsRevisionCounter = 0
function bumpPinsRevision() {
  pinsRevisionCounter += 1
  pinsRevisionAtom.set(pinsRevisionCounter)
}
// Optimistic active-route pin toggles (rowKey -> { pinned, at }). They end when a list read
// confirms the new value, and at the latest after PIN_OVERRIDE_MS: a later unpin in the official
// sidebar must show. All agents reads again on the toggle, so 30 s is more than one read.
const PIN_OVERRIDE_MS = 30 * 1000
const pendingPinOverrides = new Map()
// The last pin value that Desktop's own list gave for a chat of the active agent (rowKey -> boolean).
// Timeline rows of a standalone gateway carry no `pinned`; without this they would show
// Navigator's own copy for ever.
const knownServerPins = new Map()
// The pins that Desktop did not get: Desktop takes a pin only for the agent that it shows. They wait
// here until their agent is the one that shows (sendUnsentPins). No list for a route means that every
// pin there may be unsent, because the versions before 3.0.0 did not note it.
const UNSENT_PINS = 'pinsUnsent'
function clearPendingPins() {
  pendingPinOverrides.clear()
  knownServerPins.clear()
}
function hydratePinnedOnly() {
  const stored = pluginStorage.get(PINNED_ONLY_STORAGE_KEY, false)
  pinnedOnlyAtom.set(stored === true)
}
function setPinnedOnly(next) {
  const flag = Boolean(next)
  pinnedOnlyAtom.set(flag)
  try {
    if (flag) pluginStorage.set(PINNED_ONLY_STORAGE_KEY, true)
    else pluginStorage.remove(PINNED_ONLY_STORAGE_KEY)
  } catch {
    // A view choice, not a mark: it works now and is only not remembered.
  }
  return flag
}

function setPluginContext(ctx) {
  if (ctx?.storage) {
    pluginStorage = withReadCache(ctx.storage)
    legacyTagsChecked.clear()
    pendingTagCopies.clear()
    tagsMapCache.clear()
    clearPendingPins()
    carryPreviewMarks()
    hydratePinnedOnly()
  }
  pluginOs = ctx?.os ?? null
  pluginRest = typeof ctx?.rest === 'function' ? (path, opts) => ctx.rest(path, opts) : null
  resetDecisionSource() // a new load reads /health again
  agentRecent.clear()
  recentHalves.clear()
  savedChats.clear()
}

function setPluginStorage(storage) {
  pluginStorage = withReadCache(storage || createMemoryStorage())
  legacyTagsChecked.clear()
  pendingTagCopies.clear()
  tagsMapCache.clear()
  clearPendingPins()
  carryPreviewMarks()
  hydratePinnedOnly()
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

const routeMachine = route => (isLegacyRoute(route) ? windowConnectionId() : route.connectionId)

/** The machine that sent an event, or null when nobody can say. */
function eventMachine(event) {
  const tagged = text(event?.connectionId)
  if (tagged) return tagged
  // No tag: Desktop's first connection. That is the window's machine only while the window shows no other one.
  const shown = windowConnectionId()
  return shown && shown !== 'local' ? null : shown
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

function readUnsentPins(route) {
  const pins = readIdList(route, 'pins')
  const stored = pluginStorage.get(storageKey(UNSENT_PINS, route), null)
  return Array.isArray(stored) ? pins.filter(id => stored.includes(id)) : pins
}

/** The agent of `route` shows now: give Desktop, once, the pins that only Navigator has. */
function sendUnsentPins(route) {
  if (!storageKey(UNSENT_PINS, route) || !isActiveRoute(route) || typeof host?.sessions?.pin !== 'function') return
  const unsent = readUnsentPins(route)
  if (!unsent.length) return
  try {
    pluginStorage.set(storageKey(UNSENT_PINS, route), [])
  } catch {
    return // not noted, so not sent: each start would send them again. They still show as pinned.
  }
  for (const id of unsent.reverse()) { // Desktop puts a new pin last; Navigator's list has the newest first
    const pinKey = rowKey(route, id)
    if (knownServerPins.get(pinKey) === true) continue
    // Desktop stores the pin when it has loaded the row of that chat. That can take longer than
    // PIN_OVERRIDE_MS, so this one shows until a list read confirms it.
    pendingPinOverrides.set(pinKey, { pinned: true, at: Infinity })
    host.sessions.pin(id, true)
  }
  void queryClient?.invalidateQueries?.({ queryKey: ALL_RECENT_KEY })
  bumpPinsRevision()
}

function isSessionPinned(sessionId, session, route) {
  const pinKey = rowKey(route, sessionId)
  const override = pendingPinOverrides.get(pinKey)
  if (override) {
    const over = Date.now() - override.at >= PIN_OVERRIDE_MS
    if (!over && session?.pinned !== override.pinned) return override.pinned
    pendingPinOverrides.delete(pinKey)
  }
  const desktopPins = isActiveRoute(route) && typeof host?.sessions?.pin === 'function'
  if (desktopPins && typeof session?.pinned === 'boolean') knownServerPins.set(pinKey, session.pinned)
  if (session?.pinned === true) return true
  if (desktopPins && readUnsentPins(route).includes(sessionId)) return true
  if (desktopPins && session?.pinned === false) return false
  if (desktopPins && knownServerPins.has(pinKey)) return knownServerPins.get(pinKey)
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
  bumpPinsRevision() // the row marks revision: every mounted row of this chat repaints
}

async function toggleSessionPin(sessionId, currentlyPinned, route) {
  const list = readIdList(route, 'pins')
  const nextVal = !currentlyPinned
  const next = currentlyPinned
    ? list.filter(id => id !== sessionId)
    : [sessionId, ...list.filter(id => id !== sessionId)]
  // On the active agent Desktop owns the pin and sends it to the backend, so the pin
  // works also when Navigator's own copy cannot be stored.
  const desktopPins = isActiveRoute(route) && typeof host?.sessions?.pin === 'function'
  const noteUnsent = () => {
    const key = storageKey(UNSENT_PINS, route)
    const stored = key ? pluginStorage.get(key, null) : null
    if (!key || (!desktopPins && stored === null)) return // no list: every pin counts as unsent already
    const unsent = readUnsentPins(route).filter(id => id !== sessionId)
    if (nextVal && !desktopPins) unsent.unshift(sessionId)
    if (JSON.stringify(unsent) !== JSON.stringify(stored)) pluginStorage.set(key, unsent)
  }
  const storePin = () => {
    if (!writeIdList(route, 'pins', next)) throw new Error('Navigator storage is unavailable.')
  }
  for (const write of [noteUnsent, storePin]) {
    try {
      write()
    } catch (err) {
      if (!desktopPins) throw err
    }
  }
  if (desktopPins) {
    pendingPinOverrides.set(rowKey(route, sessionId), { pinned: nextVal, at: Date.now() })
    knownServerPins.set(rowKey(route, sessionId), nextVal)
    host.sessions.pin(sessionId, nextVal)
    savedChats.delete(routeKey(route)) // it holds the old pin for longer than the override
    void queryClient?.invalidateQueries?.({ queryKey: ALL_RECENT_KEY })
  }
  bumpPinsRevision()
  return nextVal
}

async function toggleSessionUnread(sessionId, currentlyUnread, route) {
  const list = readIdList(route, 'unread')
  const next = currentlyUnread
    ? list.filter(id => id !== sessionId)
    : [sessionId, ...list.filter(id => id !== sessionId)]
  if (!writeIdList(route, 'unread', next)) throw new Error('Navigator storage is unavailable.')
  bumpPinsRevision()
  return !currentlyUnread
}

// After a Delete: drop Navigator's own marks of the gone chats on that route (tags, pin, colour,
// unread), so a tag with no chat leaves the tag bar (preview.8; v1 kept them for ever). Desktop's
// own pin and colour stores are Desktop's to clean. Archive keeps them: an archived chat comes back.
function forgetSessionMarks(sessionIds, route) {
  const gone = new Set((sessionIds || []).filter(Boolean).flatMap(id => ownIds(id, route)))
  if (!gone.size || !storageKey('pins', route)) return
  // The chat is deleted at this point, so a failure here must not read as a failed Delete.
  saveMark(() => {
    for (const base of ['pins', 'unread']) {
      const list = readIdList(route, base)
      if (list.some(id => gone.has(id))) writeIdList(route, base, list.filter(id => !gone.has(id)))
    }
    const colours = readColorMap(route)
    if ([...gone].some(id => id in colours)) {
      for (const id of gone) delete colours[id]
      const key = storageKey('colors', route)
      if (Object.keys(colours).length) pluginStorage.set(key, colours)
      else pluginStorage.remove(key)
    }
    const tags = readSessionTagsMap(route)
    if ([...gone].some(id => id in tags)) {
      for (const id of gone) delete tags[id]
      writeSessionTagsMap(route, tags)
    }
  }, 'Deleted, but Navigator could not clear its tags, pin, colour or unread mark')
  bumpPinsRevision()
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

// Letters and digits of every script are kept. Accents go from Latin letters only (café = cafe):
// in other scripts the marks are part of the word. The cut counts characters, not UTF-16 halves.
function normalizeTag(input) {
  if (input == null) return ''
  const clean = String(input)
    .normalize('NFKD').replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    // A mark counts only on a letter: an emoji ends with an invisible one.
    .replace(/(?<![\p{L}\p{M}])\p{M}+|[\uFE00-\uFE0F]|[^\p{L}\p{M}\p{N}_-]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+/, '')
  return [...clean].slice(0, TAG_MAX_LEN).join('').replace(/-+$/, '')
}

const TAG_REFUSED = 'A tag needs at least one letter or digit.'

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

// Tags copied from an older place that could not be stored yet (tags key -> what to do once they
// are). The tags show, and the older copy stays, because it is the only stored one. The next
// tag write that lands contains them, so it finishes the copy; else the next start tries again.
const pendingTagCopies = new Map()

function deferTagCopy(key, finish) {
  pendingTagCopies.set(key, [...(pendingTagCopies.get(key) || []), finish])
}

function finishTagCopies(key) {
  const pending = pendingTagCopies.get(key) || []
  pendingTagCopies.delete(key)
  for (const finish of pending) {
    try {
      finish()
    } catch {
      deferTagCopy(key, finish)
    }
  }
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
  const dropOldCopy = () => window.localStorage.removeItem(legacyKey)
  try {
    if (Object.keys(migrated).length) pluginStorage.set(key, migrated)
    dropOldCopy()
  } catch {
    deferTagCopy(key, dropOldCopy)
  }
  return migrated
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
    const retryCopy = pendingTagCopies.delete(key)
    if (stored !== null) map = cleanTagsMap(stored)
    else if (legacyTagsChecked.has(key) && !retryCopy) map = {}
    else {
      legacyTagsChecked.add(key)
      map = migrateLegacyTags(route, key)
    }
    tagsMapCache.set(key, map)
  }
  return map
}

function mergeTagMaps(own, other) {
  const out = { ...own }
  for (const [id, tags] of Object.entries(other)) {
    out[id] = sanitizeTagList([...(out[id] || []), ...tags])
  }
  return cleanTagsMap(out)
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
  finishTagCopies(key)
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
  saveMark(() => {
    if (cur.includes(n)) removeSessionTag(sessionId, n, route)
    else addSessionTag(sessionId, n, route)
  }, 'Failed to change the tag')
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
  if (!q) return { tags: [], text: [], noSuchTag: false }
  const tags = []
  const text = []
  // `#` and then only characters that a tag cannot have (an emoji): no chat has that tag. A bare
  // `#` is the start of typing a tag and filters nothing yet.
  let noSuchTag = false
  const parts = q.split(/\s+/)
  for (const part of parts) {
    if (!part) continue
    if (part.startsWith('#')) {
      const t = normalizeTag(part.slice(1))
      if (!t && part.length > 1) noSuchTag = true
      if (t && !tags.includes(t)) tags.push(t)
    } else {
      text.push(part.toLowerCase())
    }
  }
  return { tags, text, noSuchTag }
}

/** `alsoIn`: more text that a search word may be in (the name of the chat's project). */
function matchesSessionFilter(session, query, tags, legacyMatch, alsoIn = '') {
  const q = String(query || '').trim()
  if (!q) return true
  const { tags: reqTags, text, noSuchTag } = parseSessionQuery(q)
  if (noSuchTag) return false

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
    const searchable = `${session?.title || ''} ${session?.preview || ''} ${session?.id || ''} ${alsoIn}`.toLowerCase()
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
    storage: NOT_STORED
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
  const mode = resolveView(useValue(viewAtom))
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
              onClick: () => {
                if (!saveMark(() => deleteView(route, view.id), 'Failed to delete the view')) return
                host.notify({ kind: 'info', message: `Deleted view “${view.name}”` })
              },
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
    // Enter and Space press the pill itself, not the × inside it.
    onKeyDown: onClick ? (e) => {
      if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== e.currentTarget) return
      e.preventDefault()
      handleClick(e)
    } : undefined,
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
    if (!n && inputVal.trim()) host.notify({ kind: 'warning', message: TAG_REFUSED })
    if (!n || !sessionId) return
    if (saveMark(() => addSessionTag(sessionId, n, route), 'Failed to add the tag')) setInputVal('')
  }

  const handleRemove = (tagToRemove) => {
    if (!sessionId) return
    saveMark(() => removeSessionTag(sessionId, tagToRemove, route), 'Failed to remove the tag')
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
    return
  }
  // The user sees the chat now, so Navigator's unread mark goes (preview.9).
  if (!readIdList(route, 'unread').includes(sessionId)) return
  try {
    await toggleSessionUnread(sessionId, true, route)
  } catch (err) {
    host.notifyError?.(err, 'Failed to mark the session as read')
  }
}

// A stored session (what the Navigator lists) has no runtime id until it is
// loaded, and the gateway's per-session calls (session.title, session.history)
// only accept runtime ids; sent a stored id they answer "session not found".
// withStoredSession resumes it for the duration of `fn` and closes it again. Resuming
// a session that is already live returns the SAME runtime id, and `session.close`
// ends it for every client. So it closes only a runtime that nobody else uses.
// The close is necessary: while Desktop is connected the gateway keeps the runtime,
// and then refuses to delete the chat ("cannot delete an active session").
//
// A standalone gateway lists the open chats of every profile that it serves, and two profiles can have a chat
// with the same id (a "double"). Hermes keeps the live YOLO, the approvals, the prompts that wait and more by that id
// only, and each close clears them for the id. So nothing is opened or closed beside the double: ownRuntime asks whose
// chat is open, and a chat of another profile is a refusal.
// `oneSetting`: for a change that Hermes keeps by the chat id only. Then a double is refused also when both are open.
async function withStoredSession(route, storedId, fn, options) {
  // Desktop can close the connection of another agent between two calls, and its open chats go with it.
  const letGo = !isLegacyRoute(route) && typeof host.retainProfile === 'function'
    ? await host.retainProfile(normalizeRoute(route), { spawnPriority: 'foreground' })
    : null
  try {
    return await borrowSession(route, storedId, fn, options)
  } finally {
    letGo?.()
  }
}

async function borrowSession(route, storedId, fn, { fresh = true, oneSetting = false, what = 'changed' } = {}) {
  const active = await requestForRoute(route, 'session.active_list', {}, host, undefined, { fresh })
  const before = active?.sessions || []
  const runtimes = before.filter(row => row?.session_key === storedId).map(row => text(row.id)).filter(Boolean)
  if (runtimes.length) {
    const own = oneSetting && runtimes.length > 1 ? null : await ownRuntime(route, storedId, runtimes)
    if (!own) throw oneSetting ? new Error(SETTING_IS_SHARED) : openInAnotherProfile(what)
    try {
      return await fn(own)
    } catch (error) {
      // On a shared (canonical) backend a chat can be live in another window although this window
      // never resumed it. The refusal changed nothing: resume the chat and ask once more.
      if (!needsResume(error)) throw error
    }
  }

  const resumed = await requestForRoute(route, 'session.resume', { session_id: storedId, lazy: true })
  const runtimeId = resumed?.session_id
  if (!runtimeId) throw new Error('Could not open the session')
  // A chat that was live before the resume belongs to another client, also when it is open under another of its ids.
  const opened = !before.some(row => row?.id === runtimeId)
  try {
    return await fn(runtimeId)
  } finally {
    try {
      if (opened && await onlyNavigatorUses(route, storedId, runtimeId)) {
        await requestForRoute(route, 'session.close', { session_id: runtimeId })
      }
    } catch {
      // Best effort: without proof that the runtime is free it stays open, and the
      // backend removes it after Desktop disconnects.
    }
  }
}

/** Which one of `runtimes`, the open chats with this stored id, belongs to the agent of the route? Null: none. */
async function ownRuntime(route, storedId, runtimes) {
  // A shared gateway lists one profile, and there the runtime id is the stored id.
  if (runtimes.includes(storedId)) return storedId
  const homes = await homesOf(route, runtimes)
  if (homes) return runtimes[homes.open.indexOf(homes.own)] ?? null
  // This Hermes does not say it. Only a resume compares the profile then. Beside a double it opens a second chat:
  // our stored YOLO is on for both until the close, and the close clears the live state of both.
  const runtimeId = (await requestForRoute(route, 'session.resume', { session_id: storedId, lazy: true }))?.session_id
  if (!runtimeId) throw new Error('Could not open the session')
  if (runtimes.includes(runtimeId)) return runtimeId
  await requestForRoute(route, 'session.close', { session_id: runtimeId }).catch(() => { throw new Error(LEFT_OPEN) })
  return null
}

/**
 * The home folder of the agent of the route, and of the profile of each open chat, as Hermes itself writes them. These
 * requests only read. Null when Hermes does not say it: up to 0.21.5, `session.status` gives the home of the gateway for
 * each chat. No answer names the version, but `session.archive` came with the same release: with no id it changes
 * nothing, and a Hermes that has it asks for the `session_id`.
 */
async function homesOf(route, runtimes) {
  const [says, own, ...open] = await Promise.all([
    requestForRoute(route, 'session.archive', {}).then(() => false, error => /session_id/.test(error?.message)),
    requestForRoute(route, 'config.get', { key: 'profile' }).then(answer => text(answer?.display)),
    ...runtimes.map(id => requestForRoute(route, 'session.status', { session_id: id }).then(answer => text(/^Path: (.*)$/m.exec(answer?.output)?.[1])))
  ]).catch(() => [])
  return says && own && open.every(Boolean) ? { own, open } : null
}

/** The open chat of the row, for a change that Hermes makes to each open chat with the id; '' when none is open. */
async function onlyOwnRuntime(route, storedId, runtimes, what) {
  if (!runtimes.length) return ''
  const own = runtimes.length === 1 && await ownRuntime(route, storedId, runtimes)
  if (!own) throw openInAnotherProfile(what)
  return own
}

const SETTING_IS_SHARED = 'A chat with this id is open in another profile of this Hermes, and Hermes keeps one setting for both. Nothing was changed. Close that chat first.'
const LEFT_OPEN = 'This was not done. A chat with this id is open in another profile of this Hermes, and Navigator could not close the chat that it opened beside it. If YOLO is on for one of them, Hermes can run commands without asking in both. Close both chats.'
const openInAnotherProfile = what => new Error(`This chat was not ${what}: a chat with the same id is open in another profile of this Hermes. Close that chat first.`)

// Did nobody else open the chat since Navigator resumed it? The gateway sets
// `last_active` on each attach and each prompt, but not on a title, history or
// archive call, so in an unused runtime it is still equal to `started_at`. A chat
// that the user has just selected in this window counts as used: its own resume can
// still be on the way.
async function onlyNavigatorUses(route, storedId, runtimeId) {
  const roster = await requestForRoute(route, 'session.active_list')
  const row = (roster?.sessions || []).find(item => item?.id === runtimeId)
  return Boolean(row) &&
    (text(row.status).toLowerCase() || 'idle') === 'idle' &&
    Number.isFinite(row.last_active) &&
    row.last_active === row.started_at &&
    !idsOfChat(storedId, route).includes(readAtom(host.state.focusedStoredSessionId))
}

// Sends an edit under the id of the row. A shared (canonical) backend takes an edit of a chat only
// under the id that it uses itself, and Desktop refuses each other one before it sends it (see
// needsResume). Then the chat is opened, and the edit goes under the id that Hermes gives.
async function sendForChat(route, sessionId, send) {
  try {
    return await send(sessionId)
  } catch (error) {
    if (!needsResume(error)) throw error
    return withStoredSession(route, sessionId, send, { fresh: false })
  }
}

// What Hermes refuses on purpose, in words. An error that is not here keeps its own text.
const REFUSALS = {
  session_busy: 'This chat is at work now. Try again when it finishes.',
  session_read_only: 'Hermes keeps this chat as read-only history, so it cannot be renamed, branched or moved. That is usual for messaging, API and scheduled chats.',
  runtime_coordination_required: 'Hermes runs this chat for another place, for example a messaging app, so this is not possible from here.',
  unknown_execution: 'Hermes does not know how the last turn of this chat ended. Open the chat and settle that turn, then try again.',
  session_has_children: 'Other stored chats belong to this one, for example those of its subagents, so Hermes does not delete it.'
}

function plainError(error) {
  const code = text(error?.data?.reason) || text(error?.message)
  return Object.hasOwn(REFUSALS, code) ? new Error(REFUSALS[code], { cause: error }) : error
}

async function renameSession(session, route, title) {
  clearRouteCatalogCache()
  const result = await withStoredSession(route, session.id, runtimeId =>
    requestForRoute(route, 'session.title', { session_id: runtimeId, title }), { what: 'renamed' }
  )
  invalidateRoute(route)
  return result
}

function fetchSessionMessages(session, route) {
  return withStoredSession(route, session.id, async runtimeId => {
    const history = await requestForRoute(route, 'session.history', { session_id: runtimeId })
    return history?.messages || []
  }, { what: 'exported' })
}

async function branchSession(session, route) {
  host.notify({ kind: 'info', message: 'Branching session…' })
  try {
    // branch_stored copies the transcript on the backend; it takes the stored id as parent_session_id.
    const result = await sendForChat(route, session.id, id => mutateForRoute(route, 'session.branch_stored', { parent_session_id: id }))
    const newId = result?.stored_session_id
    if (!newId) throw new Error('Branch did not return a session id')
    invalidateRoute(route)
    await openSessionForRoute(route, newId)
    host.notify({ kind: 'success', message: 'Branched to new session' })
    return newId
  } catch (err) {
    host.notifyError?.(plainError(err), 'Failed to branch session')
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
    host.notifyError?.(plainError(err), 'Failed to export session')
  }
}

// The one move path, for the row menu and for the bulk action. A standalone gateway also moves the open chat
// with this id, of whichever profile it is.
async function moveStoredSession(sessionId, route, cwd, { open }) {
  await onlyOwnRuntime(route, sessionId, open.get(sessionId) || [], 'moved')
  await sendForChat(route, sessionId, id => requestForRoute(route, 'session.workspace.move', { session_key: id, cwd }))
}

async function moveSessionToProject(sessionId, project, route) {
  const targetCwd = (project?.path || project?.repos?.find(r => r.path)?.path || '').trim()
  if (!targetCwd) {
    host.notify({ kind: 'error', message: 'Target project has no directory path' })
    return
  }
  try {
    clearRouteCatalogCache()
    await moveStoredSession(sessionId, route, targetCwd, await readRoster(route))
    invalidateRoute(route)
    host.notify({ kind: 'success', message: `Moved to ${project.label || project.name || project.id}` })
  } catch (err) {
    host.notifyError?.(plainError(err), 'Failed to move session to project')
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
// ended, and `hermes sessions prune` selects ended chats. It throws; callers report. The caller's
// running check already resolved the route fresh.
//
// A chat that was reset has parts. A shared gateway takes the archive under the first id and flags that part:
// this takes the chat out of its list of open chats. The other lists show the newest part, so that one needs
// the flag too. Only a shared gateway answers with a revision. `listed`: one read for a whole batch.
async function archiveStoredSession(sessionId, route, listed = listedChats(route)) {
  let sent
  const answer = await sendForChat(route, sessionId, id => {
    sent = id
    return requestForRoute(route, 'session.archive', { session_id: id, archived: true })
  })
  const shown = Number.isInteger(answer?.revision) ? await shownPart(sessionId, sent, route, await listed()) : sent
  if (shown !== sent) await archivePart(shown, route)
  // As after a Delete: a read that started before the Archive must not bring the chat back.
  noteDeleted([sessionId, shown], route)
  // The sidebar's own Archive also unpins. A failure here must not report a failed archive.
  try {
    await toggleSessionPin(sessionId, true, route)
  } catch {
    // The chat is archived; only Navigator's own pin mark stays.
  }
}

/** The list of this agent as Hermes gives it now, read when it is first asked for, and once. */
function listedChats(route) {
  let answer
  return () => (answer ??= inTime(fetchAgentWithinLimit(route, host, { rest: pluginRest, ownerNow: focusedOwner }), NOT_READ))
}

/** The id under which the list shows the chat that Hermes calls `sent`; `sent` itself when no other part shows. */
function shownPart(sessionId, sent, route, { sessions, covered, full }) {
  const row = sessions.find(session => chatIds(session).includes(sent))
  if (row) return text(row.id)
  if (covered && !full) return sent
  // The list can be cut. A row of All agents or Projects has the newest id, and a Timeline row has it last.
  return sessionId === sent ? ownIds(sessionId, route).at(-1) : sessionId
}

// Desktop knows no revision for a part, so it refuses `session.archive` for it. A wrong revision changes
// nothing, and the refusal of Hermes names the right one.
async function archivePart(partId, route) {
  const send = revision => requestForRoute(route, 'session.mutate', {
    session_id: partId,
    request_id: mutationId(),
    expected_revision: revision,
    operation: 'archive',
    payload: { archived: true }
  })
  try {
    await send(0)
  } catch (error) {
    if (!Number.isInteger(error?.data?.revision)) throw error
    await send(error.data.revision)
  }
}

async function archiveSession(sessionId, route) {
  try {
    clearRouteCatalogCache()
    // As bulk Archive: a chat with a turn in flight stays where the user can see it (preview.9).
    if (partitionBusy([sessionId], route, await rosterBusyIds(route)).skipped.length) {
      host.notify({ kind: 'warning', message: 'This chat is still at work. Archive it when it finishes.' })
      return
    }
    await archiveStoredSession(sessionId, route)
    invalidateRoute(route)
    // A gone chat must not stay ticked: a later bulk action would count and send it (preview.8).
    deselectSessions(route, idsOfChat(sessionId, route))
    host.notify({ kind: 'success', message: 'Session archived' })
  } catch (err) {
    host.notifyError?.(plainError(err), 'Failed to archive session')
  }
}

// The one delete path, for the row menu and for the bulk action; both asked the user first. The
// backend refuses to delete a chat that is open ("cannot delete an active session"), also when it
// is idle. So an idle chat is closed first, as the official sidebar does. `roster` must be a
// fresh read: a close ends a running turn. It throws; callers report.
async function deleteStoredSession(sessionId, route, roster) {
  const ids = idsOfChat(sessionId, route)
  if (ids.some(id => roster.busy.has(id))) throw new Error('This chat is at work now, so it was not deleted.')
  // Hermes deletes no chat whose id is open, in whichever profile. This comes before the window leaves the chat.
  const own = await onlyOwnRuntime(route, sessionId, roster.open.get(sessionId) || [], 'deleted')
  const others = ownIds(sessionId, route).filter(id => id !== sessionId).flatMap(id => roster.open.get(id) || [])
  const inFocus = ids.some(id => focusedOnRoute(focusedOwner(), route, focusAtom.get(), id))
  // Leave the chat before its runtime goes, or the window opens it again under the Delete.
  const left = inFocus && Boolean(own || others.length)
  if (left) host.navigate('/')
  try {
    // A failed close shows in the answer to the delete.
    if (own) await requestForRoute(route, 'session.close', { session_id: own }).catch(() => {})
    try {
      await requestForRoute(route, 'session.delete', { session_id: sessionId })
    } catch (error) {
      if (!isUnknownDelete(error)) throw error
      for (const runtimeId of others) {
        await requestForRoute(route, 'session.close', { session_id: runtimeId }).catch(() => {})
      }
      await deleteOnSharedGateway(sessionId, route)
    }
  } catch (error) {
    if (left) await openSessionForRoute(route, sessionId).catch(() => {})
    throw error
  }
  if (inFocus && !left) host.navigate('/')
}

const mutationId = () => `navigator-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

const isUnknownDelete = error =>
  error?.data?.reason === 'unknown_method' || String(error?.message ?? error ?? '').startsWith('unknown method: session.delete')

// A shared (canonical) gateway has no `session.delete`. It deletes with `session.mutate`, only at the
// revision that the resume gives, and all segments of the chat go. Hermes itself refuses it while a
// turn runs or waits (`session_busy`), also a turn that started after Navigator's own check.
async function deleteOnSharedGateway(sessionId, route) {
  const chat = await requestForRoute(route, 'session.resume', { session_id: sessionId, omit_messages: true })
  await requestForRoute(route, 'session.mutate', {
    session_id: chat?.session_id,
    request_id: mutationId(),
    expected_revision: chat?.revision,
    expected_generation: chat?.execution_generation,
    operation: 'delete',
    payload: {}
  })
}

async function deleteSession(sessionId, route) {
  try {
    clearRouteCatalogCache()
    const roster = await readRoster(route)
    if (partitionBusy([sessionId], route, roster.busy).skipped.length) {
      host.notify({ kind: 'warning', message: 'This chat is still at work. Delete it when it finishes.' })
      return
    }
    await deleteStoredSession(sessionId, route, roster)
    noteDeleted([sessionId], route)
    invalidateRoute(route)
    deselectSessions(route, idsOfChat(sessionId, route))
    forgetSessionMarks([sessionId], route)
    host.notify({ kind: 'success', message: 'Session deleted' })
  } catch (err) {
    // Possibly the chat is already gone (deleted elsewhere): read the lists again.
    invalidateRoute(route)
    host.notifyError?.(plainError(err), 'Failed to delete session')
  }
}

async function openSessionInNewWindow(sessionId, route) {
  await openSessionSafely(route, sessionId, 'window')
}

// ── YOLO for one chat (the zap on a row) ─────────────────────────────────────
// YOLO = Hermes runs the commands of that chat without an approval prompt. Same call as Desktop's
// own toggle (lib/yolo-session.ts): `config.set {key: 'yolo', session_id: <RUNTIME id>, value}`.
// SAFETY: without a session id a standalone gateway turns the prompts off for its whole process,
// and `scope: 'global'` writes the config of the agent. So yoloParams is the only place that makes
// this request: it refuses an empty id, never adds a scope, and always sends a plain on or off.
//
// The state on the row comes from two sources only: a click, and the `session.info` events that Desktop
// receives anyway. No list row carries the flag, and nothing here polls for it.
// OFF means "Hermes asks", so it needs proof: it shows only for YOLO_OFF_MS after a click read the real
// state (readYoloOff). An event can make a chat ON, never OFF: a shared gateway sends none when another
// client changes the flag, and after a restart its event does not know the stored flag. Everything that is
// not known to be ON, and was not read just now, is "not read".
const YOLO_MAX_ENTRIES = 1000
const YOLO_OFF_MS = 10 * 1000
const yoloFlags = new Map() // yoloKey -> { on, heard, readAt }; the order is the eviction order
const yoloOpenAgents = new Set() // agents with `approvals.mode: off`: no chat of them asks
const yoloUnsafeAgents = new Set() // agents on a Hermes that does not refuse a dead id
const yoloPending = new Set()
const yoloRevisionAtom = atom(0)
let yoloHeard = 0

const bumpYolo = () => yoloRevisionAtom.set(yoloRevisionAtom.get() + 1)

function resetYolo() {
  yoloFlags.clear()
  yoloOpenAgents.clear()
  yoloUnsafeAgents.clear()
  yoloPending.clear()
  bumpYolo()
}

// Refresh, or a new connection to a machine (`gateway.ready`; no tag: any machine): the state can have
// changed where this Desktop did not listen.
function forgetYolo(event) {
  const machine = text(event?.connectionId)
  for (const known of [yoloFlags, yoloOpenAgents, yoloUnsafeAgents]) {
    for (const key of [...known.keys()]) if (!machine || key.startsWith(`${machine}\u0000`)) known.delete(key)
  }
  bumpYolo()
}

/** The agent as Hermes names it: the machine, and the profile on that machine. */
function yoloAgentKey(route) {
  const normalized = normalizeRoute(route)
  if (!normalized) return ''
  return `${routeMachine(normalized)}\u0000${normalized.targetProfile}`
}

// After a compaction or a reset, a shared gateway still calls its chat by the first id (see mergeChats). Only
// that id starts with `local-`, and each view gives it, in the row or in the lineage.
function yoloChatId(session) {
  return (session && chatIds(session).find(id => id.startsWith('local-'))) || text(session?.id)
}

const yoloKey = (session, route) => `${yoloAgentKey(route)}\u0000${yoloChatId(session)}`

/** `readAt`: the time of the read that proved OFF; 0 for everything else. */
function setYoloFlag(key, on, heard, readAt = 0) {
  const changed = yoloFlags.get(key)?.on !== on || Boolean(readAt)
  yoloFlags.delete(key)
  yoloFlags.set(key, { on, heard, readAt })
  while (yoloFlags.size > YOLO_MAX_ENTRIES) yoloFlags.delete(yoloFlags.keys().next().value)
  if (changed) bumpYolo()
}

/** `session.info`: what Hermes itself says about a chat. A frame that does not name its agent is not used. */
function recordSessionYolo(event) {
  const payload = event?.payload
  const profile = text(payload?.profile_name)
  if (!profile) return
  const machine = eventMachine(event)
  if (machine === null) return
  const agent = `${machine}\u0000${profile}`
  const mode = text(payload.approval_mode)
  if (mode && (mode === 'off') !== yoloOpenAgents.has(agent)) {
    if (mode === 'off') yoloOpenAgents.add(agent)
    else yoloOpenAgents.delete(agent)
    bumpYolo()
  }
  const id = text(payload.stored_session_id) || text(event.session_id)
  // While the whole agent does not ask, a standalone gateway says `yolo: true` for every chat.
  if (!id || typeof payload.yolo !== 'boolean' || yoloOpenAgents.has(agent)) return
  const key = `${agent}\u0000${id}`
  setYoloFlag(key, payload.yolo, ++yoloHeard, payload.yolo ? 0 : yoloFlags.get(key)?.readAt)
}

/** Why the zap of this row cannot work; '' when it can. */
function yoloBlocked(session, route) {
  if (!yoloChatId(session)) return 'YOLO: this chat has no id yet.'
  const normalized = normalizeRoute(route)
  if (!normalized) return 'YOLO: Navigator cannot reach the agent of this chat.'
  if (yoloUnsafeAgents.has(yoloAgentKey(route))) return `YOLO: ${YOLO_UNSAFE}`
  const direct = isActiveRoute(normalized) && typeof host.request === 'function'
  if (!direct && (isLegacyRoute(normalized) || typeof host.requestProfile !== 'function')) {
    return 'YOLO: this Hermes Desktop can only change chats of the active agent.'
  }
  return ''
}

/** 'on' | 'off' | 'unknown' | 'agent' (approvals are off for the whole agent). */
function yoloState(session, route) {
  if (yoloOpenAgents.has(yoloAgentKey(route))) return 'agent'
  const flag = yoloFlags.get(yoloKey(session, route))
  if (flag?.on) return 'on'
  return flag?.readAt && Date.now() - flag.readAt < YOLO_OFF_MS ? 'off' : 'unknown'
}

/**
 * After an OFF that Hermes confirmed: does it ask now? `state`: 'off' only when both reads say so, else 'on',
 * 'agent' or 'unknown'. `heard`: the number of the last event before the change; in the answer, the number of the
 * last event before the flag was read, so a later ON can be seen; `readAt`: the time before the first read. It runs
 * while the chat is open.
 */
async function readYoloOff(route, runtimeId, key, heard) {
  const read = async params => text((await requestForRoute(route, 'config.get', params).catch(() => null))?.value)
  const readAt = Date.now()
  let own = await read({ key: 'yolo', session_id: runtimeId })
  if (!['0', '1'].includes(own)) {
    // A standalone gateway has no such read. For an open chat it sent an event with the state that its guard
    // uses (`--yolo` included) before its answer; for a closed chat it sends none.
    const latest = yoloFlags.get(key)
    own = latest && latest.heard !== heard ? (latest.on ? '1' : '0') : ''
  }
  const seen = yoloFlags.get(key)?.heard
  // The mode of the profile of this chat. The event can carry the mode of another profile.
  const mode = await read({ key: 'approvals.mode' })
  const state = mode === 'off' ? 'agent' : own === '1' ? 'on' : own === '0' && mode ? 'off' : 'unknown'
  return { state, heard: seen, readAt }
}

const YOLO_UNSAFE = 'this agent runs a Hermes older than 0.21.5. If the chat closes at the wrong moment, that version turns the approval prompts off for its whole process. Update Hermes to use the zap.'

/**
 * Hermes 0.21.1 to 0.21.4 (standalone) does not refuse the id of a chat that has just closed: the request then
 * reaches the whole process. No answer names the version on every route, so ask for the guard itself: a request
 * that only reads (`fast`, `status`), with an id that no chat has. A guarded Hermes answers "session not found".
 */
async function refuseUnsafeHermes(route) {
  const nobody = `navigator-no-chat-${Date.now()}`
  try {
    await requestForRoute(route, 'config.set', { key: 'fast', session_id: nobody, value: 'status' })
  } catch (error) {
    if (/not.?found/i.test(error?.message || '')) return
    throw error
  }
  yoloUnsafeAgents.add(yoloAgentKey(route))
  throw new Error(YOLO_UNSAFE)
}

function yoloParams(runtimeId, enabled) {
  if (typeof runtimeId !== 'string' || !runtimeId.trim()) throw new Error('Hermes gave no id for the open chat, so nothing was changed.')
  if (typeof enabled !== 'boolean') throw new Error('YOLO needs a plain on or off, so nothing was changed.')
  return { key: 'yolo', session_id: runtimeId, value: enabled ? '1' : '0' }
}

/** Sets YOLO for one chat on its own agent and returns the state that holds then (see yoloState). It throws; callers report. */
async function setSessionYolo(session, route, enabled) {
  const blocked = yoloBlocked(session, route)
  if (blocked) throw new Error(blocked)
  const key = yoloKey(session, route)
  const heard = yoloFlags.get(key)?.heard
  let sent = false
  try {
    clearRouteCatalogCache()
    // By the id of the row: a shared gateway answers with the first id, and a standalone one with this part.
    const read = await withStoredSession(route, text(session.id), async runtimeId => {
      const params = yoloParams(runtimeId, enabled)
      // On a shared gateway the runtime id is the stored id, and no request reaches the whole process.
      if (runtimeId !== yoloChatId(session)) await refuseUnsafeHermes(route)
      sent = true
      const answer = await requestForRoute(route, 'config.set', params)
      if (!['0', '1'].includes(answer?.value) || answer.scope === 'global') throw new Error('Hermes did not confirm the change')
      return answer.value === '1' ? { state: 'on' } : readYoloOff(route, runtimeId, key, heard)
    }, { oneSetting: true })
    // Hermes can say ON between the read and this line. That is newer than the read.
    const latest = yoloFlags.get(key)
    const state = ['off', 'unknown'].includes(read.state) && latest?.on && latest.heard !== read.heard ? 'on' : read.state
    if (state === 'agent') yoloOpenAgents.add(yoloAgentKey(route))
    setYoloFlag(key, state === 'on', latest?.heard, state === 'off' ? read.readAt : 0)
    // Draws the row again when the read is old.
    if (state === 'off') setTimeout(bumpYolo, Math.max(0, read.readAt + YOLO_OFF_MS - Date.now()) + 50)
    return state
  } catch (error) {
    // Hermes may have made the change before the failure, so the old state is no longer known.
    if (sent && yoloFlags.delete(key)) bumpYolo()
    throw error
  }
}

const YOLO_NOTES = {
  kept: 'Hermes kept YOLO off for this chat.',
  on: 'Hermes still runs commands without asking in this chat: another window turned YOLO on, or Hermes itself runs with --yolo.',
  agent: 'YOLO is off for this chat, but Hermes still runs commands without asking: approval prompts are off for this whole agent (approvals.mode: off).',
  unknown: 'YOLO is off for this chat. Navigator cannot read here if Hermes asks again, so the zap shows "not read".'
}

/** The click. Anything that is not known to be ON is turned on, so a zap that is not lit always lights. */
async function toggleSessionYolo(session, route) {
  const key = yoloKey(session, route)
  if (yoloPending.has(key)) return
  const enabled = yoloState(session, route) !== 'on'
  yoloPending.add(key)
  bumpYolo()
  try {
    const state = await setSessionYolo(session, route, enabled)
    const message = state === (enabled ? 'on' : 'off') ? '' : YOLO_NOTES[enabled ? 'kept' : state]
    if (message) host.notify({ kind: state === 'unknown' ? 'info' : 'warning', message })
  } catch (err) {
    host.notifyError?.(err, 'YOLO was not changed for this chat')
  } finally {
    yoloPending.delete(key)
    bumpYolo()
  }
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
  const state = selectionAtom.get()
  // Ticks of another profile are not touched (removeFromSelection would re-key them away).
  if (state?.routeKey && state.routeKey !== routeKey(route)) return
  selectionAtom.set(removeFromSelection(state, route, sessionIds))
}

// The chats whose row is in the list now, counted per route and id (one chat can show in two
// project cards). A filter, a saved view, "Show more" or a folded card unmounts a row but keeps
// its tick, so the bulk bar says how many ticked chats the user cannot see (preview.9).
const shownRowCounts = new Map()
const shownRowsAtom = atom(0)
let shownRowsRevision = 0

function noteRowShown(key) {
  const change = step => {
    const next = (shownRowCounts.get(key) || 0) + step
    if (next > 0) shownRowCounts.set(key, next)
    else shownRowCounts.delete(key)
    shownRowsAtom.set(++shownRowsRevision)
  }
  change(1)
  return () => change(-1)
}

function hiddenSelected(ids, route) {
  return ids.filter(id => !shownRowCounts.has(rowKey(route, id)))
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
// from under the agent. Two sources: the Desktop busy map (window's machine only;
// keyed by runtime id on a current Desktop, so it rarely matches a stored id) and,
// since preview.8, the route's own roster read once per batch (`rosterBusy`).
function partitionBusy(ids, route, rosterBusy = null) {
  const busy = isLocalRoute(route) ? readAtom(host?.state?.busyBySession) || {} : {}
  const runnable = []
  const skipped = []
  for (const id of ids) (idsOfChat(id, route).some(key => busy[key] || rosterBusy?.has(key)) ? skipped : runnable).push(id)
  return { runnable, skipped }
}

// One fresh roster read of a route. `busy`: the stored ids whose turn runs. Every status except
// `idle` counts (working, starting, waiting for an answer, and any status that a later Hermes
// adds). `open`: the runtime ids of each open chat, by stored id. It throws when the backend
// cannot list them: the caller then changes nothing.
async function readRoster(route) {
  try {
    const active = await requestForRoute(route, 'session.active_list', {}, host, undefined, { fresh: true })
    if (!Array.isArray(active?.sessions)) throw new Error('the answer has no session list')
    const busy = new Set()
    const open = new Map()
    for (const row of active.sessions) {
      const key = text(row?.session_key) || text(row?.id)
      if (!key) continue
      if (text(row.id)) open.set(key, [...(open.get(key) || []), text(row.id)])
      if ((text(row.status).toLowerCase() || 'idle') !== 'idle') busy.add(key)
    }
    return { busy, open }
  } catch (error) {
    throw new Error(`Navigator could not read which chats are running, so nothing was changed: ${text(error?.message ?? error)}`)
  }
}

async function rosterBusyIds(route) {
  return (await readRoster(route)).busy
}

// v1 sent `session.set_hidden` for a bulk archive: the chats were hidden, not archived.
// preview.7 runs the row menu's own archive path for each chat (see archiveStoredSession).
const BULK_ACTIONS = {
  archive: {
    verb: 'Archived',
    run: (id, route, { listed }) => archiveStoredSession(id, route, listed)
  },
  delete: {
    verb: 'Deleted',
    // The batch takes time, so an open chat is looked up again just before it is closed.
    run: async (id, route, { roster }) => deleteStoredSession(id, route, ownIds(id, route).some(key => roster.open.has(key)) ? await readRoster(route) : roster)
  },
  move: {
    verb: 'Moved',
    run: (id, route, { cwd, roster }) => moveStoredSession(id, route, cwd, roster)
  }
}

function summarizeBulk(verb, { done = [], failed = [], skipped = [] } = {}) {
  const parts = []
  if (done.length) parts.push(`${verb} ${done.length} session${done.length === 1 ? '' : 's'}`)
  if (failed.length) {
    const error = failed[0]?.error
    const plain = plainError(error)
    const reason = plain === error ? String(error?.message || '').slice(0, 80) : plain.message
    parts.push(`${failed.length} failed${reason ? ` (${reason})` : ''}`)
  }
  if (skipped.length) parts.push(`${skipped.length} skipped (running)`)
  if (!parts.length) parts.push('No sessions selected')
  return { kind: failed.length ? 'error' : done.length ? 'success' : 'info', message: parts.join(' · ') }
}

// A batch reads the running chats again when its last read is older than this.
const ROSTER_FRESH_MS = 1000

async function bulkMutate(action, ids, route, options = {}) {
  const spec = BULK_ACTIONS[action]
  if (!spec) throw new Error(`Unknown bulk action: ${action}`)

  // The running check resolves the route fresh; the rest of the batch reuses the cached catalog.
  clearRouteCatalogCache()
  let roster = await readRoster(route)
  let readAt = Date.now()
  // One chat can be ticked under two ids, in two views.
  const chats = ids.filter((id, index) => !ids.slice(0, index).some(prior => sameChat(prior, id, route)))
  const { runnable, skipped } = partitionBusy(chats, route, roster.busy)
  const listed = listedChats(route)
  const late = []
  const result = await runBulk(runnable, async id => {
    // The batch takes time, and a chat can start a turn in it.
    if (Date.now() - readAt > ROSTER_FRESH_MS) {
      roster = await readRoster(route)
      readAt = Date.now()
    }
    if (partitionBusy([id], route, roster.busy).skipped.length) {
      late.push(id)
      throw new Error(REFUSALS.session_busy)
    }
    return spec.run(id, route, { ...options, roster, listed })
  })
  result.failed = result.failed.filter(({ id }) => !late.includes(id))
  skipped.push(...late)

  // A chat that was ticked under two ids counts under both.
  const done = [...new Set([...result.done, ...ids.filter(id => result.done.some(one => sameChat(one, id, route)))])]
  if (action === 'delete') noteDeleted(done, route)
  invalidateRoute(route)
  deselectSessions(route, done)
  if (action === 'delete') forgetSessionMarks(done, route)
  const outcome = { action, ...result, skipped }
  host.notify(summarizeBulk(spec.verb, outcome))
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
    if (!tag && inputVal.trim()) host.notify({ kind: 'warning', message: TAG_REFUSED })
    if (!tag) return
    if (!saveMark(() => host.notify(summarizeTag(tag, mode, bulkTag(ids, route, tag, mode))), 'Failed to change the tags')) return
    setInputVal('')
    onOpenChange(false)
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
  useValue(shownRowsAtom)
  const hidden = hiddenSelected(ids, route).length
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
        children: count ? `${count} selected${hidden ? ` · ${hidden} not shown` : ''}` : 'Select sessions'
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
        description: `Delete the ${count} selected session${count === 1 ? '' : 's'}? ${hidden ? `${hidden} of them ${hidden === 1 ? 'is' : 'are'} not shown in the list now. ` : ''}Sessions that are currently running are skipped. This action cannot be undone.`,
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

// What runs beside the state of the chat. The state itself is the sprite (chatState).
function SessionStatusIcons({ liveStatus }) {
  if (!liveStatus) return null
  const badges = []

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

  if (liveStatus.flame) badges.push(jsx(CacheFlame, { size: liveStatus.flame, minutes: liveStatus.hotCacheMinutes }, 'hot-cache'))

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

// The four looks of the zap. Inline and from theme variables only (see segActiveStyle).
const YOLO_LOOKS = {
  on: {
    color: 'var(--ui-status-warning, var(--ui-yellow))',
    backgroundColor: 'color-mix(in srgb, var(--ui-status-warning, var(--ui-yellow)) 24%, transparent)',
    boxShadow: 'inset 0 0 0 1px var(--ui-status-warning, var(--ui-yellow))'
  },
  off: { color: 'var(--ui-text-tertiary)' },
  unknown: { color: 'var(--ui-text-quaternary)', outline: '1px dashed var(--ui-stroke-secondary)', outlineOffset: '-1px' }
}
const YOLO_TITLES = {
  on: 'YOLO is on for this chat: Hermes runs its commands without asking you. Click to turn it off.',
  off: 'YOLO is off for this chat: Navigator read it just now. Click to let Hermes run the commands of this chat without asking you.',
  unknown: 'YOLO: not read. It can be on or off. Click to turn it on: Hermes then runs the commands of this chat without asking you.',
  agent: 'Approval prompts are off for this whole agent (approvals.mode: off), so a chat has nothing to turn off. Change it in the settings of Hermes.'
}

// A span, as SelectBox and TagPill: the row itself is a button, and a click here must not reach it.
function YoloButton({ session, route }) {
  useValue(yoloRevisionAtom)
  const state = yoloState(session, route)
  const blocked = yoloBlocked(session, route)
  const disabled = Boolean(blocked) || state === 'agent'
  const pending = yoloPending.has(yoloKey(session, route))
  const press = (e) => {
    e.stopPropagation()
    if (disabled) return
    haptic?.('selection')
    void toggleSessionYolo(session, route)
  }
  return jsx('span', {
    role: 'button',
    tabIndex: 0,
    'data-yolo': state,
    'aria-label': 'YOLO for this chat',
    'aria-pressed': state === 'unknown' ? 'mixed' : state !== 'off',
    'aria-disabled': disabled || undefined,
    'aria-busy': pending || undefined,
    title: blocked || YOLO_TITLES[state],
    className: 'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors',
    style: {
      ...(YOLO_LOOKS[state] || YOLO_LOOKS.on),
      cursor: disabled ? 'not-allowed' : 'pointer',
      ...(disabled || pending ? { opacity: 0.5 } : {})
    },
    onClick: press,
    onKeyDown: (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      e.preventDefault()
      press(e)
    },
    children: jsx(Codicon, { name: 'zap', size: '0.75rem' })
  })
}

// ── The state of a chat as one sprite ───────────────────────────────────────
// The approved pixel art (set 2, not redrawn): 16 lines, one or four pictures of 22
// columns side by side; `ms` is the time of each picture (0: one picture, still). A dot is transparent.
// Fixed colours, on purpose: a colour has the same meaning in every theme. This and FLAMES are the only
// exceptions to the rule "theme variables only". To change the colour of a figure, change it here.
const SPRITE_COLOURS = {
  b: '#3b9eff', // the main agent
  p: '#b07cff', // everything of a subagent
  a: '#ffb020', // needs you
  y: '#ffd21f', // needs you, the flash
  r: '#ff5c5c', // failed
  g: '#35c46a', // done
  x: '#6f757e' // dim: stopped, asleep, and the ground
}
const STATE_SPRITES = {
  asking: { ms: 320, art: [
    '..........aa..........|..........aa..........|..........aa..........|..........yy..........',
    '..........aa..........|..........aa..........|..........aa..........|..........yy..........',
    '.........aaaa.........|.........aaaa.........|.........aaaa.........|.........yyyy.........',
    '........aaaaaa........|........aaaaaa........|........aaaaaa........|........yyyyyy........',
    '........aaaaaa........|........aaaaaa........|........aaaaaa........|........yyyyyy........',
    '.......aaaaaaaa.......|.......aaaaaaaa.......|.......aaaaaaaa.......|.......yyyyyyyy.......',
    '......aaa....aaa......|......aaa....aaa......|......aaa....aaa......|......yyy....yyy......',
    '.....aaa..aa..aaa.....|.....aaa..aa..aaa.....|.....aaa..aa..aaa.....|.....yyy..yy..yyy.....',
    '.....aaaaaaa..aaa.....|.....aaaaaaa..aaa.....|.....aaaaaaa..aaa.....|.....yyyyyyy..yyy.....',
    '....aaaaaaa..aaaaa....|....aaaaaaa..aaaaa....|....aaaaaaa..aaaaa....|....yyyyyyy..yyyyy....',
    '...aaaaaaa..aaaaaaa...|...aaaaaaa..aaaaaaa...|...aaaaaaa..aaaaaaa...|...yyyyyyy..yyyyyyy...',
    '...aaaaaaa..aaaaaaa...|...aaaaaaa..aaaaaaa...|...aaaaaaa..aaaaaaa...|...yyyyyyy..yyyyyyy...',
    '..aaaaaaaaaaaaaaaaaa..|..aaaaaaaaaaaaaaaaaa..|..aaaaaaaaaaaaaaaaaa..|..yyyyyyyyyyyyyyyyyy..',
    '.aaaaaaaaa..aaaaaaaaa.|.aaaaaaaaa..aaaaaaaaa.|.aaaaaaaaa..aaaaaaaaa.|.yyyyyyyyy..yyyyyyyyy.',
    '.aaaaaaaaaaaaaaaaaaaa.|.aaaaaaaaaaaaaaaaaaaa.|.aaaaaaaaaaaaaaaaaaaa.|.yyyyyyyyyyyyyyyyyyyy.',
    '.aaaaaaaaaaaaaaaaaaaa.|.aaaaaaaaaaaaaaaaaaaa.|.aaaaaaaaaaaaaaaaaaaa.|.yyyyyyyyyyyyyyyyyyyy.'
  ] },
  crew: { ms: 480, art: [
    '......................|......................|......................|......................',
    '......................|......................|......................|......................',
    '......................|......................|......................|......................',
    '....bb..........pp....|....bb..........pp....|....bb..........pp....|....bb..........pp....',
    '...bbbb........pppp...|...bbbb........pppp...|...bbbb........pppp...|...bbbb........pppp...',
    '....bb..........pp....|....bb..........pp....|....bb..........pp....|....bb..........pp....',
    '........bbb...........|...........ppp........|........bbb...........|...........ppp........',
    '...bbb..bbb.....ppp...|...bbb.....ppp..ppp...|...bbb..bbb.....ppp...|...bbb.....ppp..ppp...',
    '..bbbb.bb.......pppp..|..bbbb.......pp.pppp..|..bbbb.bb.......pppp..|..bbbb.......pp.pppp..',
    '..bbb.b........p.ppp..|..bbb.b........p.ppp..|..bbb.b........p.ppp..|..bbb.b........p.ppp..',
    '.bbb..........p...ppp.|.bbb...b..........ppp.|.bbb..........p...ppp.|.bbb...b..........ppp.',
    '..b.b........p...p.p..|..b.b...b........p.p..|..b.b........p...p.p..|..b.b...b........p.p..',
    '.b...b.......p..p...p.|.b...b..b.......p...p.|.b...b.......p..p...p.|.b...b..b.......p...p.',
    '.b...b....xxpp..p...p.|.b...b..bbxx....p...p.|.b...b....xxpp..p...p.|.b...b..bbxx....p...p.',
    'b...b....xxxxp...p...p|b...b...bxxxx....p...p|b...b....xxxxp...p...p|b...b...bxxxx....p...p',
    'b...b...xxxxxx...p...p|b...b...xxxxxx...p...p|b...b...xxxxxx...p...p|b...b...xxxxxx...p...p'
  ] },
  helpers: { ms: 480, art: [
    '......................|......................|......................|......................',
    '..bbbb................|..bbbb................|..bbbb................|..bbbb................',
    '.bbbbbb......pppppppp.|.bbbbbb...............|.bbbbbb......pppppppp.|.bbbbbb...............',
    '..bbbb.......pppppppp.|..bbbb................|..bbbb.......pppppppp.|..bbbb................',
    '...bb...........pp....|...bb........pppppppp.|...bb...........pp....|...bb........pppppppp.',
    '...............pppp...|.............pppppppp.|...............pppp...|.............pppppppp.',
    '.bbbbbb........pppp...|.bbbbbb.........pp....|.bbbbbb........pppp...|.bbbbbb.........pp....',
    '.bbbbbb........pppp...|.bbbbbb........pppp...|.bbbbbb........pppp...|.bbbbbb........pppp...',
    '.b.bb.b........pppp...|.b.bb.b........pppp...|.b.bb.b........pppp...|.b.bb.b........pppp...',
    '.b.bb.b.........pp....|.b.bb.b........pppp...|.b.bb.b.........pp....|.b.bb.b........pppp...',
    '..bbbb..........pp....|..bbbb.........pppp...|..bbbb..........pp....|..bbbb.........pppp...',
    '..b..b..........pp...p|..b..b..........pp....|..b..b..........pp...p|..b..b..........pp....',
    '..b..b.....p..........|..b..b......p...pp....|..b..b.....p..........|..b..b......p...pp....',
    '..b..b................|..b..b..........pp...p|..b..b................|..b..b..........pp...p',
    '..b..b...............p|..b..b.....p..........|..b..b...............p|..b..b.....p..........',
    '.bb.bb.....ppppppppppp|.bb.bb.....ppppppppppp|.bb.bb.....ppppppppppp|.bb.bb.....ppppppppppp'
  ] },
  quiet: { ms: 0, art: [
    '......................',
    '.............xxxxx....',
    '................x.....',
    '...............x......',
    '..............x.......',
    '.............xxxxx....',
    '...xxxxxxx............',
    '.......xx.............',
    '......xx..............',
    '.....xx...............',
    '....xx................',
    '...xxxxxxx............',
    '......................',
    '......................',
    '......................',
    '......................'
  ] },
  working: { ms: 260, art: [
    '.............bbb......|.............bbb......|.............bbb......|.............bbb......',
    '.............bbb......|.............bbb......|.............bbb......|............bbb.......',
    '............bbb.......|............bbb.......|............bbb.......|...........bbbb.......',
    '..........bbbbb.......|...........bbbb.......|..........bbbbb.......|..........bbbb........',
    '.........bbbbb........|..........bbbb........|.........bbbbb........|..........bbbbb.......',
    '........bb.bbb.bb.....|..........bbbbb.......|........bb.bbb.bb.....|.........bbbbb.bb.....',
    '.......bb.bbbbbbb.....|.........bbbbb.bb.....|.......bb.bbbbbbb.....|.........bb.bbbb......',
    '.xxxx..b..bbb..b......|.........bb.bbbb......|.xxxx..b..bbb..b......|...........bbb........',
    '..........bbb.........|...........bbb........|..........bbb.........|...........bbbb.......',
    '.........bbbbb........|...........bbbb.......|.........bbbbb........|...........bb.bb......',
    '.........bb.bbb.......|...........bb.bb......|.........bb.bbb.......|.........bbbb.bb......',
    '..xxx...bb...bbb......|.........bbbb.bb......|..xxx...bbbbbbbb......|........bbb..bb.......',
    '.......bbb....bb......|........bbb..bb.......|.........bb...bbb.....|.............bb.......',
    '.......bb.....bb......|.............bb.......|........bb.....bb.....|.............bb.......',
    '..............bb......|.............bb.......|.......bb......bb.....|.............bbb......',
    '..............bbb.....|.............bbb......|.......bb......bb.....|......................'
  ] },
  stopped: { ms: 0, art: [
    '.........xx...........',
    '......xx.xx.xx........',
    '......xx.xx.xx........',
    '......xx.xx.xx........',
    '......xx.xx.xx........',
    '......xx.xx.xx........',
    '......xxxxxxxx........',
    '......xxxxxxxx........',
    '.....xxxxxxxxx........',
    '.....xxxxxxxxxx.......',
    '.....xxxxxxxxxxx......',
    '......xxxxxxxxx.......',
    '.......xxxxxxxx.......',
    '........xxxxxx........',
    '........xxxxxx........',
    '......................'
  ] },
  failed: { ms: 320, art: [
    '.......rrrrrrrr.......|.......rrrrrrrr.......|.......rrrrrrrr.......|......................',
    '......rrrrrrrrrr......|......rrrrrrrrrr......|......rrrrrrrrrr......|......................',
    '.....rrrrrrrrrrrr.....|.....rrrrrrrrrrrr.....|.....rrrrrrrrrrrr.....|......................',
    '....rrrrrrrrrrrrrr....|....rrrrrrrrrrrrrr....|....rrrrrrrrrrrrrr....|......................',
    '...rrrr..rrrrr..rrr...|...rrrr..rrrrr..rrr...|...rrrr..rrrrr..rrr...|......................',
    '...rrrrr..rrr..rrrr...|...rrrrr..rrr..rrrr...|...rrrrr..rrr..rrrr...|......................',
    '...rrrrrr..r..rrrrr...|...rrrrrr..r..rrrrr...|...rrrrrr..r..rrrrr...|......................',
    '...rrrrrrr...rrrrrr...|...rrrrrrr...rrrrrr...|...rrrrrrr...rrrrrr...|......................',
    '...rrrrrrr...rrrrrr...|...rrrrrrr...rrrrrr...|...rrrrrrr...rrrrrr...|......................',
    '...rrrrrr..r..rrrrr...|...rrrrrr..r..rrrrr...|...rrrrrr..r..rrrrr...|......................',
    '...rrrrr..rrr..rrrr...|...rrrrr..rrr..rrrr...|...rrrrr..rrr..rrrr...|......................',
    '...rrrr..rrrrr..rrr...|...rrrr..rrrrr..rrr...|...rrrr..rrrrr..rrr...|......................',
    '....rrrrrrrrrrrrrr....|....rrrrrrrrrrrrrr....|....rrrrrrrrrrrrrr....|......................',
    '.....rrrrrrrrrrrr.....|.....rrrrrrrrrrrr.....|.....rrrrrrrrrrrr.....|......................',
    '......rrrrrrrrrr......|......rrrrrrrrrr......|......rrrrrrrrrr......|......................',
    '.......rrrrrrrr.......|.......rrrrrrrr.......|.......rrrrrrrr.......|......................'
  ] },
  done: { ms: 200, art: [
    '........gg............|..........gg..........|............gg........|..........gg..........',
    '.......gggg...........|.........gggg.........|...........gggg.......|.........gggg.........',
    '.......gggg..g........|......g..gggg.........|...........gggg..g....|......g..gggg.........',
    '........gg...g........|......g...gg..........|............gg...g....|......g...gg..........',
    '.....g.gggg.gg........|......gg.gggg.g.......|.........g.gggg.gg....|......gg.gggg.g.......',
    '....gggggggggg........|......gggggggggg......|........gggggggggg....|......gggggggggg......',
    '....g..gggg...........|.........gggg..g......|........g..gggg.......|.........gggg..g......',
    '....g..gggg...........|.........gggg..g......|........g..gggg.......|.........gggg..g......',
    '....g.gggggg..........|........gggggg.g......|........g.gggggg......|........gggggg.g......',
    '.....gggggggg.........|.......gggggggg.......|.........gggggggg.....|.......gggggggg.......',
    '.....ggg..ggg.........|.......ggg..ggg.......|.........ggg..ggg.....|.......ggg..ggg.......',
    '.....gg....gg.........|.......gg....gg.......|.........gg....gg.....|.......gg....gg.......',
    '......g....g..........|........g....g........|..........g....g......|........g....g........',
    '......g....g..........|........g....g........|..........g....g......|........g....g........',
    '.....gg....gg.........|.......gg....gg.......|.........gg....gg.....|.......gg....gg.......',
    '......................|......................|......................|......................'
  ] }
}
// The hot-cache flame (approved 2026-12-24, redrawn larger the same day): 16 lines, two pictures of 14 columns. The less
// time is left, the smaller and the slower it is.
const FLAME_COLOURS = { r: '#ff5a2b', o: '#ff9a1f', y: '#ffe14d' }
const FLAMES = {
  tall: { ms: 220, words: 'Much time: answer at any time.', art: [
    '......r.......|......r.......',
    '.....rr.......|......rr......',
    '.....rr....r..|.r....rr......',
    '..r..rrr..rr..|.rr..rrr..r...',
    '..r.rrorr.r...|..r.rrorr.r...',
    '..rrrroorrr...|..rrroorrrr...',
    '.rrroooooorr..|.rrroooooorr..',
    '.rroooooooorr.|.rroooooooorr.',
    'rrooooyyooorr.|rrooooyyooorr.',
    'rrooyyyyyoorr.|rrooyyyyyoorr.',
    'rooyyyyyyyoor.|rooyyyyyyyoor.',
    'rooyyyyyyyoor.|rooyyyyyyyoor.',
    'rooyyyyyyyoor.|rooyyyyyyyoor.',
    '.rooyyyyyoor..|.rooyyyyyoor..',
    '..rrooooorr...|..rrooooorr...',
    '...rrrrrrr....|...rrrrrrr....'
  ] },
  medium: { ms: 320, words: 'Less time: answer soon.', art: [
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '......r.......|......r.......',
    '.....rr..r....|...r..rr......',
    '....rrr.rr....|...rr.rrr.....',
    '...rrorrrr....|...rrrrorr....',
    '..rrooorrrr...|..rrrrooorr...',
    '..rooooooorr..|..rooooooorr..',
    '.rrooyyyoorr..|.rrooyyyoorr..',
    '.rooyyyyyoor..|.rooyyyyyoor..',
    '.rooyyyyyoor..|.rooyyyyyoor..',
    '.rrooyyyoorr..|.rrooyyyoorr..',
    '..rroooooorr..|..rroooooorr..',
    '...rrrrrrr....|...rrrrrrr....'
  ] },
  ember: { ms: 520, words: 'Almost cold: last chance.', art: [
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '..............|..............',
    '......r.......|......r.......',
    '.....rr.......|......rr......',
    '....rrrr......|.....rrrr.....',
    '...rrorrr.....|...rrorrr.....',
    '..rrooooorr...|..rrooooorr...',
    '..rooyyyoor...|..rooyyyoor...',
    '..rooyyyoor...|..rooyyyoor...',
    '..rroooorr....|..rroooorr....',
    '...rrrrrr.....|...rrrrrr.....'
  ] }
}
const FLAME_WIDTH = 14
const SPRITE_WIDTH = 22
const SPRITE_HEIGHT = 16
// The pictures move past a window of one picture. One rule for all rows, in the Navigator itself:
// a @keyframes rule that comes and goes with a row would cost style work for every moving element.
const SPRITE_CSS =
  '@keyframes ha-nav-sprite { to { transform: translateX(-100%) } } ' +
  '.ha-nav-sprite { animation: ha-nav-sprite 1s steps(4) infinite } ' +
  '.ha-nav-flame { animation: ha-nav-sprite 1s steps(2) infinite } ' +
  '@media (prefers-reduced-motion: reduce) { .ha-nav-sprite, .ha-nav-flame { animation: none } }'

const pixelStrips = new Map() // drawing -> element: it is the same in every row

function pixelStrip(drawing, pictureWidth, colours, className) {
  if (!pixelStrips.has(drawing)) {
    const { ms, art } = drawing
    const pictures = art[0].split('|').length
    const rects = []
    art.forEach((line, y) => line.split('|').forEach((picture, frame) => {
      for (const run of picture.matchAll(/([a-z])\1*/g)) {
        const x = frame * pictureWidth + run.index
        rects.push(jsx('rect', { x, y, width: run[0].length, height: 1, fill: colours[run[1]] }, `${x}-${y}`))
      }
    }))
    pixelStrips.set(drawing, jsx('svg', {
      'aria-hidden': 'true',
      className: ms ? className : undefined,
      viewBox: `0 0 ${pictures * pictureWidth} ${art.length}`,
      width: pictures * pictureWidth,
      height: art.length,
      shapeRendering: 'crispEdges',
      style: { display: 'block', maxWidth: 'none', animationDuration: ms ? `${pictures * ms}ms` : undefined },
      children: rects
    }))
  }
  return pixelStrips.get(drawing)
}

/** How long the prompt cache of a chat stays hot. It gets smaller with the live poll; it has no timer. */
function CacheFlame({ size, minutes }) {
  const title = `Hot prompt cache: ~${minutes}m left. ${FLAMES[size].words}`
  return jsx('span', {
    'data-status-icon': 'hot-cache',
    'data-flame': size,
    role: 'img',
    'aria-label': title,
    title,
    className: 'shrink-0',
    style: { display: 'block', width: FLAME_WIDTH, height: FLAMES[size].art.length, overflow: 'hidden' },
    children: pixelStrip(FLAMES[size], FLAME_WIDTH, FLAME_COLOURS, 'ha-nav-flame')
  })
}

/**
 * What the row shows for a chat, the most urgent state first: { state, count, title }, or null for no sprite.
 * `asked`: open questions in the Decisions tab. `busy`: Desktop itself says that the turn of this chat runs.
 * Without a live status nothing is guessed.
 */
function chatState(liveStatus, asked = 0, busy = false) {
  const subagents = liveStatus?.subagents || 0
  const goals = (liveStatus?.tasks || []).map(t => text(t?.goal)).filter(Boolean)
  const helpers = `${subagents} subagent${subagents === 1 ? '' : 's'} running${goals.length ? ` (${goals.slice(0, 4).join(', ')}${goals.length > 4 ? `, +${goals.length - 4}` : ''})` : ''}`
  if (asked > 0 || liveStatus?.waiting) {
    const what = asked > 0
      ? `${asked} question${asked === 1 ? '' : 's'} in this chat wait${asked === 1 ? 's' : ''} on you (Decisions tab).`
      : 'the chat waits for your decision or answer.'
    return { state: 'asking', count: asked, title: `Needs you: ${what}${subagents ? ` ${helpers}.` : ''}` }
  }
  const working = Boolean(liveStatus?.working || busy)
  const silent = liveStatus?.quiet ? `silent for ${liveStatus.quietMinutes || 5} min` : ''
  if (subagents && working) return { state: 'crew', count: subagents, title: `Working, with ${helpers}.${silent ? ` The main chat is ${silent}.` : ''}` }
  // "Only subagents" says that the main chat waits, so that must have been read.
  if (subagents && liveStatus.mainRead) return { state: 'helpers', count: subagents, title: `Only subagents work: ${helpers}. The main chat waits.` }
  if (silent) return { state: 'quiet', count: 0, title: `Quiet: a turn is in progress, but ${silent}.` }
  if (working) return { state: 'working', count: 0, title: 'Working.' }
  // Nothing happens now: how did the last turn end?
  if (liveStatus?.lastTurn === 'stopped') return { state: 'stopped', count: 0, title: 'Stopped: the last turn was stopped before it ended.' }
  if (liveStatus?.lastTurn === 'failed') return { state: 'failed', count: 0, title: 'Failed: the last turn ended with an error.' }
  if (liveStatus?.lastTurn === 'done' && liveStatus.flame === 'tall') {
    return { state: 'done', count: 0, title: `Done: the last turn is complete, and the prompt cache is hot (~${liveStatus.hotCacheMinutes}m left).` }
  }
  return null
}

function StateSprite({ state, count = 0, title }) {
  return jsxs('span', {
    'data-sprite': state,
    role: 'img',
    'aria-label': title,
    title,
    className: 'inline-flex shrink-0 items-center gap-1',
    children: [
      jsx('span', { style: { display: 'block', width: SPRITE_WIDTH, height: SPRITE_HEIGHT, overflow: 'hidden' }, children: pixelStrip(STATE_SPRITES[state], SPRITE_WIDTH, SPRITE_COLOURS, 'ha-nav-sprite') }),
      count > 1 ? jsx('span', {
        className: 'text-[0.6875rem] font-medium leading-none tabular-nums',
        style: { color: 'var(--ui-text-secondary)' },
        children: String(count)
      }) : null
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

function SessionRow({ session, focused, project, allProjects, route, liveStatus = null, asked = 0 }) {
  noteChatIds(session, route)
  const owner = focusedOwner()
  const isCurrent = focused && focusedOnRoute(owner, route, focusAtom.get(), session.id)
  const tokenStr = formatTokens((session.input_tokens || 0) + (session.output_tokens || 0))
  const ageStr = timeAgo(sessionRecency(session))
  const meta = [tokenStr !== '0' ? tokenStr : null, ageStr].filter(Boolean).join(' · ')

  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(session.title || '')
  const [renaming, setRenaming] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)

  useValue(pinsRevisionAtom)
  const pinned = isSessionPinned(session.id, session, route)
  const serverPinnedElsewhere = Boolean(session?.pinned === true && !isActiveRoute(route))
  // Read on every render under the marks revision (bumped by a change here, in another row of
  // the same chat, or by another window's storage event). A useState copy went stale (preview.8).
  // No backend row carries `unread`; the mark is Navigator's own.
  const unread = readIdList(route, 'unread').includes(session.id)
  const colorOverride = getSessionColorOverride(session.id, route)

  // v2: the all-agents list passes no project list, so the row reads its own agent's
  // projects, and only when you open "Move to project" (no read just to show the list).
  const [moveMenuOpen, setMoveMenuOpen] = useState(false)
  const hasCallerProjects = Boolean(allProjects && allProjects.length)
  const ownProjectsQuery = useQuery({
    queryKey: queryKey('projects-list', route),
    queryFn: () => fetchProjectList(route),
    enabled: Boolean(route && moveMenuOpen && !hasCallerProjects),
    staleTime: 60000
  })
  const moveProjects = hasCallerProjects ? allProjects : (ownProjectsQuery.data?.projects || [])
  const moveProjectsLoading = !hasCallerProjects && moveMenuOpen && ownProjectsQuery.status === 'pending'

  // Find target projects for "Move to project"
  const currentProjectId = project?.id
  const currentCwd = session.cwd || (project?.path || project?.repos?.find(r => r.path)?.path || '').trim()
  const targetProjects = (moveProjects || []).filter((p) => {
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
      host.notifyError?.(plainError(err), 'Failed to rename session')
    } finally {
      setRenaming(false)
    }
  }

  const onWindowMachine = isWindowMachineRoute(route)
  const busyMap = useValue(host?.state?.busyBySession || noBusyMapAtom) || {}
  // Hooks must run on every render: read the focused busy flag unconditionally.
  const focusedBusy = useValue(host?.state?.busy || idleBusyAtom)
  // Desktop keys busyBySession by RUNTIME id and a row holds the STORED id, so on a
  // current Desktop only the focused chat gets host.state.busy; the active-agent live
  // poll fills in unfocused running / subagent / background rows (dropping the arc when
  // waiting on user input so the amber needs-you cue stands out cleanly).
  const hasLiveArc = Boolean(
    liveStatus && !liveStatus.waiting && (liveStatus.working || liveStatus.subagents > 0 || liveStatus.background > 0)
  )
  const busyHere = Boolean(onWindowMachine && session.id && (chatIds(session).some(id => busyMap[id]) || (isCurrent && focusedBusy)))
  const isBusy = hasLiveArc || busyHere

  // One mark for the state: with a sprite, the dot and the moving border go.
  const shownState = chatState(liveStatus, asked, busyHere)

  const selection = useValue(selectionAtom)
  const selectMode = Boolean(selection?.active)
  const selected = selectMode && selectionFor(selection, route).includes(session.id)

  const sessionProfile = resolveSessionProfile(session, route)
  const [tagDialogOpen, setTagDialogOpen] = useState(false)
  useValue(tagsRevisionAtom)
  const sessionTags = session.id ? getSessionTags(session.id, route) : []

  const shownKey = selectMode ? rowKey(route, session.id) : ''
  useEffect(() => (shownKey ? noteRowShown(shownKey) : undefined), [shownKey])

  const rowButton = jsxs('button', {
    type: 'button',
    className: (isCurrent ? rowBtnActive : rowBtn) + (selected ? ' bg-(--ui-accent)/10' : ''),
    'aria-pressed': selectMode ? selected : undefined,
    onClick: () => {
      if (selectMode) toggleSessionSelected(route, session.id)
      else void openSessionSafely(route, session.id)
    },
    title: unread ? `Unread · ${session.title || session.preview || session.id}` : (session.title || session.preview || session.id),
    children: [
      isBusy && !shownState ? jsx('span', { 'aria-hidden': 'true', className: 'arc-border arc-row' }) : null,
      selectMode ? jsx(SelectBox, {
        checked: selected,
        label: `Select ${session.title || session.preview || session.id}`,
        onToggle: () => toggleSessionSelected(route, session.id)
      }) : null,
      shownState ? jsx(StateSprite, shownState) : jsx(SessionStatusIndicator, { session, route, colorOverride }),
      // The official dot paints only Desktop's own colour store, and only for an idle chat; this
      // bar shows Navigator's colour on every row of the window's machine (preview.8). A row on
      // another machine shows it in its own dot instead.
      colorOverride && (shownState || isWindowMachineRoute(route)) ? jsx('span', {
        'data-session-color': colorOverride,
        'aria-hidden': 'true',
        className: 'shrink-0',
        style: { display: 'inline-block', width: 3, height: 12, borderRadius: 2, backgroundColor: colorOverride }
      }) : null,
      shouldShowProfileBadge(sessionProfile) ? jsx(ProfileGlyph, { name: sessionProfile }) : null,
      pinned ? jsx('span', {
        'data-pinned-indicator': 'true',
        className: 'shrink-0 text-(--ui-text-quaternary)',
        title: 'Pinned chat',
        'aria-label': 'Pinned',
        children: jsx(Codicon, { name: 'pin', size: '0.75rem' })
      }) : null,
      jsx('span', {
        className: 'min-w-0 flex-1 truncate text-left',
        // Navigator's unread mark: a bold title, as a mail list shows it (preview.8; v1 stored the
        // mark and showed nothing).
        ...(unread ? { 'data-unread': 'true', 'aria-label': `Unread: ${session.title || session.preview || session.id}`, style: { fontWeight: 600 } } : {}),
        children: session.title || session.preview || session.id
      }),
      jsx(SessionStatusIcons, { liveStatus }),
      jsx(YoloButton, { session, route }),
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
              // The full v1 row menu, restored in preview.7.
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
              // 2. Rename…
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
              jsxs(ContextMenuItem, {
                disabled: serverPinnedElsewhere,
                title: serverPinnedElsewhere
                  ? `Pinned on ${sessionProfile}; switch to that agent to unpin it`
                  : undefined,
                onSelect: () => {
                  if (serverPinnedElsewhere) return
                  haptic?.('selection')
                  void toggleSessionPin(session.id, pinned, route).then(
                    (next) => {
                      host.notify({
                        kind: 'info',
                        message: next ? 'Pinned chat' : 'Unpinned chat'
                      })
                    },
                    (err) => {
                      host.notifyError?.(err, 'Failed to update pin')
                    }
                  )
                },
                children: [
                  jsx(Codicon, { name: 'pin', size: '0.875rem' }),
                  jsx('span', {
                    children: serverPinnedElsewhere
                      ? `Unpin (switch to ${sessionProfile})`
                      : pinned ? 'Unpin' : 'Pin'
                  })
                ]
              }),
              // 4. Mark as unread / Mark as read
              jsxs(ContextMenuItem, {
                onSelect: async () => {
                  haptic?.('selection')
                  try {
                    const next = await toggleSessionUnread(session.id, unread, route)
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
                        saveMark(() => setSessionColorOverride(session.id, color, route), 'Failed to change the colour')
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
              // Chooser-path: New session (choose location)… (always available, on the row's own agent)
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
              // 9. Move to project (v2: reads the row's own agent's projects only when the submenu opens)
              jsxs(ContextMenuSub, {
                onOpenChange: setMoveMenuOpen,
                children: [
                  jsxs(ContextMenuSubTrigger, {
                    children: [
                      jsx(Codicon, { name: 'folder', size: '0.875rem' }),
                      jsx('span', { children: 'Move to project' })
                    ]
                  }),
                  jsx(ContextMenuSubContent, {
                    children: moveProjectsLoading
                      ? jsx(ContextMenuItem, { disabled: true, children: 'Loading projects…' })
                      : ownProjectsQuery.status === 'error' && !hasCallerProjects
                        ? jsx(ContextMenuItem, { disabled: true, children: 'Couldn’t load projects' })
                        : targetProjects.length === 0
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

function SessionBrowser({ route, liveActivity = null, askedSessions = null, askedAgent = restAgent() }) {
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
  const chats = rawSessions.filter(hasMessages)
  const complete = listQuery.data?.complete ?? rawSessions.length < SESSIONS_LIMIT
  const filtered = orderByRecency(
    chats
      .filter((s) => {
        const sTags = tagsMap[s.id] || []
        return matchesSessionFilter(s, q, sTags)
      })
  )
  const selectedIds = new Set(selectionFor(selection, route))
  // Select-all acts on the rows that show. Rows behind "Show more" are not ticked: a bulk
  // Delete must never reach a chat the user did not see (preview.8; v1 ticked every row).
  const shownRows = filtered.slice(0, shown)
  const visibleSelectedCount = shownRows.filter(s => selectedIds.has(s.id)).length
  const allShownSelected = shownRows.length > 0 && visibleSelectedCount === shownRows.length

  return jsxs('div', {
    className: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    children: [
      jsx(TagFilterBar, { route, className: 'px-2 pb-1 border-b border-(--ui-stroke-secondary)' }),
      jsxs('div', {
        className: `${hintStyle} flex items-center gap-2 px-3 py-1`,
        children: [
          selection?.active && shownRows.length ? jsx(SelectBox, {
            checked: allShownSelected,
            indeterminate: visibleSelectedCount > 0 && !allShownSelected,
            label: 'Select all shown sessions',
            onToggle: () => (allShownSelected ? deselectSessions : selectSessions)(route, shownRows.map(s => s.id))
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
      // The reads have a limit; say so when a chat can be missing, as All agents does (preview.8).
      listQuery.status === 'success' && !complete
        ? jsx('div', {
            className: `${hintStyle} px-3 pb-1`,
            role: 'status',
            'data-cap-note': 'true',
            children: chats.length >= SESSIONS_LIMIT
              ? `Reads the ${SESSIONS_LIMIT} most recent chats of this profile; older chats are not listed here.`
              : 'Reads a limited number of sessions of this profile, and empty ones count too, so an older chat can be missing here.'
          })
        : null,
      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-1.5 pb-3',
        children: [
          ...shownRows.map((s) =>
            jsx(SessionRow, {
              session: s,
              focused: s.id === currentId,
              allProjects,
              route,
              asked: askedCount(askedSessions, askedAgent, route, s),
              liveStatus: liveStatusForRow(liveActivity, route, s)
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

let allRecentTimer = null
let allRecentReadAt = 0

// One read shortly after a chat turn, at most one each gap; a turn inside the gap gets the trailing read.
function refreshAllRecentSoon() {
  if (allRecentTimer) return
  const wait = Math.max(1000, allRecentReadAt + ALL_RECENT_EVENT_GAP_MS - Date.now())
  allRecentTimer = setTimeout(() => {
    allRecentTimer = null
    allRecentReadAt = Date.now()
    void queryClient.invalidateQueries({ queryKey: ALL_RECENT_KEY })
  }, wait)
}

function refreshAllRecent() {
  agentRecent.clear()
  queryClient.invalidateQueries({ queryKey: ALL_RECENT_KEY })
  queryClient.invalidateQueries({ queryKey: LIVE_ACTIVITY_PREFIX })
}

function describeAllRecentNotes({ errors = [], capped = [], uncovered = [], trimmed = false, unroutable = 0 } = {}) {
  const notes = []
  for (const failure of errors) notes.push(`Couldn’t read ${failure.connectionId}: ${failure.message}`)
  if (capped.length) {
    notes.push('Reads the 500 newest-created chats per machine; a chat created earlier and resumed today may be missing.')
  }
  if (uncovered.length) {
    const names = uncovered.length > 5 ? `${uncovered.slice(0, 5).join(', ')} and ${uncovered.length - 5} more agents` : uncovered.join(', ')
    notes.push(`A chat created long ago and resumed today may be missing for: ${names}.`)
  }
  if (trimmed) notes.push('Shows the 500 most recently active chats of an agent; older ones are not listed.')
  if (unroutable) notes.push(`${unroutable} chat${unroutable === 1 ? '' : 's'} from an agent Navigator cannot reach ${unroutable === 1 ? 'is' : 'are'} not shown.`)
  return notes
}

/** `catalog`: { status, error } of the machine list that `routes` come from. */
function AllRecentBrowser({ routes, catalog = null, liveActivity = null, askedSessions = null, askedAgent = restAgent(), askedOnly = false, pinnedOnly = false }) {
  const [shown, setShown] = useState(ROW_PAGE_SIZE)
  useValue(tagsRevisionAtom)
  useValue(pinsRevisionAtom)
  const q = useValue(queryAtom).trim()
  const currentId = useValue(focusAtom)
  const catalogKey = normalizeRoutes(routes).map(routeKey).sort().join('|')

  const recentQuery = useQuery({
    queryKey: [...ALL_RECENT_KEY, catalogKey],
    queryFn: () => fetchAllRecent(routes),
    enabled: Boolean(catalogKey),
    staleTime: ALL_RECENT_STALE_MS,
    refetchInterval: ALL_RECENT_POLL_MS,
    refetchOnWindowFocus: true
  })

  const tagMaps = new Map()
  const tagsFor = (route, id) => {
    const mapKey = routeKey(route)
    if (!tagMaps.has(mapKey)) tagMaps.set(mapKey, tagsMapFor(route))
    return tagMaps.get(mapKey)[id] || []
  }
  const rows = (recentQuery.data?.rows ?? []).filter(({ session, route }) =>
    (!pinnedOnly || isSessionPinned(session.id, session, route)) &&
    matchesSessionFilter(session, q, tagsFor(route, session.id)) &&
    (!askedOnly || askedCount(askedSessions, askedAgent, route, session) > 0)
  )
  const notes = recentQuery.data ? describeAllRecentNotes(recentQuery.data) : []
  const catalogError = catalog?.status === 'error' ? text(catalog.error) || 'the read failed' : ''
  if (catalogKey && catalogError) notes.unshift(`Couldn’t read the list of machines again: ${catalogError}`)
  const countLabel = pinnedOnly
    ? `${rows.length} pinned chat${rows.length === 1 ? '' : 's'} · all agents`
    : `${rows.length} recent chat${rows.length === 1 ? '' : 's'} · all agents`
  const pinnedEmpty = pinnedOnly && recentQuery.status === 'success' && rows.length === 0
  const pinnedEmptyText = (q || askedOnly)
    ? 'No pinned chats match this filter.'
    : 'No pinned chats yet. Pin a chat from the sidebar or row menu, or turn off Pinned to show all chats.'

  return jsxs('div', {
    className: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    children: [
      jsx('div', {
        className: `${hintStyle} px-3 py-1`,
        children: !catalogKey
          ? (catalogError ? `Couldn’t load the agents: ${catalogError.replace(/\.$/, '')}. Try refresh.` : 'Loading agents…')
          : recentQuery.status === 'pending'
            ? 'Loading recent chats…'
            : recentQuery.status === 'error'
              ? text(recentQuery.error?.message) || 'Couldn’t load recent chats. Try refresh.'
              : countLabel
      }),
      notes.length
        ? jsx('div', { className: `${hintStyle} px-3 pb-1`, role: 'status', children: notes.join(' ') })
        : null,
      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-1.5 pb-3',
        children: pinnedEmpty
          ? jsx('div', { className: `${hintStyle} px-2 py-4`, children: pinnedEmptyText })
          : [
              ...rows.slice(0, shown).map(({ session, route }) =>
                jsx(SessionRow, {
                  session,
                  focused: session.id === currentId,
                  allProjects: [],
                  route,
                  asked: askedCount(askedSessions, askedAgent, route, session),
                  liveStatus: liveStatusForRow(liveActivity, route, session)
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

const FULL_PROJECT_POLL_MS = 60 * 1000

function ProjectCard({ project, allProjects, currentId, filterQuery, route, liveActivity = null, askedSessions = null, askedAgent = restAgent() }) {
  const [expanded, setExpanded] = useState(true)
  const [loadAll, setLoadAll] = useState(false)
  const [shown, setShown] = useState(ROW_PAGE_SIZE)

  const preview = project.previewSessions ?? []
  const totalCount = Number(project.sessionCount ?? preview.length)
  const projectLabel = project.isNoProject ? 'Home' : (project.label || project.name || project.id)

  // Full session fetch when requested or if totalCount > preview.length. It reads again while the
  // card is open; one read can hold 2,000 chats, so less often than the project list.
  const fullKey = queryKey('project-sessions', route, [project.id])
  const fullQuery = useQuery({
    queryKey: fullKey,
    queryFn: () => requestForRoute(route, 'projects.project_sessions', {
      project_id: project.id,
      session_limit: PROJECT_SESSION_LIMIT
    }),
    enabled: Boolean(route) && loadAll && expanded,
    refetchInterval: FULL_PROJECT_POLL_MS,
    staleTime: 10000
  })
  const fullFailed = loadAll && fullQuery.status === 'error'

  // The full list comes grouped by branch. Without it (a failed read), the first chats stay.
  let sessions = loadAll && fullQuery.data
    ? orderByRecency(extractSessionsFromProjectTree(fullQuery.data.project))
    : preview

  const tagsMap = tagsMapFor(route)

  if (filterQuery) {
    sessions = sessions.filter((s) => {
      const sTags = tagsMap[s.id] || []
      return matchesSessionFilter(s, filterQuery, sTags, undefined, projectLabel)
    })
  }

  const hasTruncated = !loadAll && totalCount > preview.length

  const onWindowMachine = isWindowMachineRoute(route)
  const busyMap = useValue(host?.state?.busyBySession || noBusyMapAtom) || {}
  const activeCount = (sessions || []).filter(s => {
    if (!s?.id) return false
    const live = liveStatusForRow(liveActivity, route, s)
    if (live && (live.working || live.waiting || live.subagents > 0 || live.background > 0)) return true
    return Boolean(onWindowMachine && chatIds(s).some(id => busyMap[id]))
  }).length

  const projectCwd = resolveProjectCwd(project)

  const selection = useValue(selectionAtom)
  const selectedIds = new Set(selectionFor(selection, route))
  // Select-all acts on the rows that show (see SessionBrowser): not the rows behind "Show more",
  // and not the chats that "Show all" has not loaded yet. A folded card shows no rows, so none.
  const shownRows = expanded ? (sessions || []).slice(0, shown).filter(s => s?.id) : []
  const visibleSelectedCount = shownRows.filter(s => selectedIds.has(s.id)).length
  const allShownSelected = shownRows.length > 0 && visibleSelectedCount === shownRows.length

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
      selection?.active && shownRows.length ? jsx(SelectBox, {
        checked: allShownSelected,
        indeterminate: visibleSelectedCount > 0 && !allShownSelected,
        label: `Select the shown sessions in ${projectLabel}`,
        onToggle: () => (allShownSelected ? deselectSessions : selectSessions)(route, shownRows.map(s => s.id))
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
          fullFailed ? jsxs('div', {
            className: `${hintStyle} flex items-center gap-2 px-2 py-1`,
            role: 'alert',
            children: [
              jsx('span', { children: describeBrowseError(fullQuery.error, route, `all sessions of ${projectLabel}`) }),
              jsx('button', {
                type: 'button',
                className: 'shrink-0 underline hover:text-foreground',
                onClick: () => void queryClient.invalidateQueries({ queryKey: fullKey }),
                children: 'Try again'
              })
            ]
          }) : null,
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
                        asked: askedCount(askedSessions, askedAgent, route, s),
                        liveStatus: liveStatusForRow(liveActivity, route, s)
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

function ProjectBrowser({ route, liveActivity = null, askedSessions = null, askedAgent = restAgent() }) {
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

  const failure = treeQuery.status === 'error'
    ? jsx('div', { className: `${hintStyle} p-3`, role: 'alert', children: describeBrowseError(treeQuery.error, route, 'projects') })
    : null
  // A later read that fails keeps the projects that are already here.
  if (failure && !treeQuery.data) return failure

  const projects = [...(treeQuery.data?.projects ?? [])]
    .sort((a, b) => {
      // Keep Home / unassigned at the top like stock sidebar, then most active
      if (a.isNoProject) return -1
      if (b.isNoProject) return 1
      return (b.lastActive ?? 0) - (a.lastActive ?? 0)
    })

  if (projects.length === 0 && !failure) {
    return jsx('div', { className: `${hintStyle} p-3`, children: 'No projects registered on this profile.' })
  }

  return jsxs('div', {
    className: 'flex min-h-0 flex-1 flex-col overflow-hidden',
    children: [
      jsx(TagFilterBar, { route, className: 'px-2 pb-1 border-b border-(--ui-stroke-secondary)' }),
      failure,
      jsx('div', {
        className: 'min-h-0 flex-1 overflow-y-auto px-2 py-1.5',
        children: projects.map((p) =>
          jsx(ProjectCard, { project: p, allProjects: projects, currentId, filterQuery: q, route, liveActivity, askedSessions, askedAgent }, `${routeKey(route)}/${p.id}`)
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
  const lastRoutes = useRef(routes)
  lastRoutes.current = routes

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
      // The read failed, so nothing is known about the machines: keep the last list and say so.
      // Each request still resolves its own route before it is sent.
      setStatus('error')
      setError(reason?.message || 'Profile routes are unavailable.')
      browseStateAtom.set(reconcileBrowseState(browseStateAtom.get(), lastRoutes.current, connectionId, profile))
      return lastRoutes.current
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
            children: `The selected profile (${routeLabel(browse.unavailable, duplicates)}) is not available now. Press refresh when its machine is back, or choose another profile.`
          })
        : catalog.status === 'legacy' || (catalog.status === 'error' && catalog.routes.length)
          ? jsx('div', { className: `${hintStyle} mt-1`, role: 'status', children: catalog.error })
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

// ── Decisions (Pad today, Navigator's own engine after the switch) ───────────
//
// Two sources, picked once per load (and on Refresh) from the answer of ctx.rest('/health'):
// - `engine_active: true`: Navigator's own engine runs. Read /engine/decisions and
//   draft `... from Navigator [ID]` markers.
// - any other answer: Pad (`ha-pad`) runs the engine. Read /decisions (Pad's files,
//   read-only) and draft `... from Scratchpad [ID]`, the only form Pad's hook records.
//   This is the preview.4 path, unchanged.
// A /health that fails is no answer: that one read uses the Pad path, and the next poll asks again.
// A button only puts a message in that chat's message box; the user reads it and
// sends it. Nothing is sent for them.

const DECISIONS_KEY = [ID, 'decisions']
const ENGINE_HEALTH_KEY = [ID, 'engine-health']
const NOTES_KEY = [ID, 'engine-notes']
const SETTINGS_KEY = [ID, 'engine-settings']
const DECISIONS_POLL_MS = 30 * 1000
const PAD_CHANGED_EVENT = 'plugin.ha-pad.changed'
const ENGINE_CHANGED_EVENT = `plugin.${ID}.decisions-changed`
const DECISION_MARKS = ['❓', '⏳']
const navTabAtom = atom('chats')
const askedOnlyAtom = atom(false)
let pluginRest = null

// `ctx.rest` goes to the agent of the chat in focus (Desktop: store/focused-agent.ts), and Desktop
// picks it at the moment of the call. So everything that the server half answers belongs to one
// agent: each cache key names it, and each call checks it again just before it is sent. Without
// that, the tabs could show the notes of one agent and change those of another.
const noStateAtom = atom(null)

/** The agent that ctx.rest reaches now. `resolved: false`: Desktop cannot tell whose chat is in focus and uses the window's agent. */
function restAgent() {
  const focused = focusedOwner()
  const owner = focused || activeOwner()
  return { connectionId: text(owner?.connectionId), profile: text(owner?.profile), resolved: Boolean(focused) }
}
/** restAgent for a component: it renders again when the focus moves to a chat of another agent. */
function useRestAgent() {
  for (const state of [host.state.focusedSessionOwner, host.state.connectionId, host.state.profile]) useValue(state || noStateAtom)
  return restAgent()
}
const agentKey = agent => [agent.connectionId, agent.profile, agent.resolved ? 'chat' : 'window']
const sameAgent = (a, b) => agentKey(a).join('\u0000') === agentKey(b).join('\u0000')

/** Is `route` that agent? A legacy route is the window's own agent and names no connection. */
function agentOwnsRoute(agent, route) {
  const normalized = normalizeRoute(route)
  if (!normalized || normalized.profile !== agent?.profile) return false
  return isLegacyRoute(normalized) || normalized.connectionId === (agent.connectionId || windowConnectionId())
}

/** How many questions of that chat wait on the user. The list is of one agent; the same chat id can exist on another. */
function askedCount(askedSessions, agent, route, session) {
  if (!askedSessions || !agentOwnsRoute(agent, route)) return 0
  return [...new Set(chatIds(session))].reduce((total, id) => total + (askedSessions[id] || 0), 0)
}

const AGENT_MOVED = 'The chat in focus belongs to another agent now, so nothing was sent. Look at the tab again, then repeat the action.'

/** The only door to ctx.rest for what belongs to one agent. Nothing may wait between the check and the call. */
function agentRest(agent, path, opts) {
  if (!pluginRest) throw new Error('Navigator’s server half is not reachable')
  if (!sameAgent(agent, restAgent())) throw new Error(AGENT_MOVED)
  return pluginRest(path, opts)
}

// agent -> { promise, source, blockedBy }. `source` is set once /health has answered.
const decisionSources = new Map()
const knownSource = agent => decisionSources.get(agentKey(agent).join('\u0000'))?.source ?? null

/** 'engine' only when /health says the own engine runs; a failure is 'pad' until the next call. Never throws. */
function decisionSource(agent = restAgent()) {
  const key = agentKey(agent).join('\u0000')
  const known = decisionSources.get(key)
  if (known) return known.promise
  const entry = { promise: null, source: null }
  decisionSources.set(key, entry)
  entry.promise = (async () => {
    try {
      const health = await agentRest(agent, '/health')
      if (health && typeof health === 'object') {
        entry.blockedBy = health.blocked_by
        return (entry.source = health.engine_active === true ? 'engine' : 'pad')
      }
    } catch {
      // no answer
    }
    if (decisionSources.get(key) === entry) decisionSources.delete(key)
    return 'pad'
  })()
  return entry.promise
}
/** The 2.0.0 preview has an engine of its own on the same store. While it is enabled, this one stays off and shows only Pad's files. */
const previewBlocks = agent => decisionSources.get(agentKey(agent).join('\u0000'))?.blockedBy === PREVIEW_ID
const PREVIEW_ON_TEXT =
  'The 2.0.0 preview of Navigator is still on, so your questions and notes do not show here. They are not lost. ' +
  `Disable the preview: open Capabilities, Plugins, and switch “${PREVIEW_ID}” off. Then restart Hermes and press Refresh here.`
function resetDecisionSource() {
  decisionSources.clear()
}
/** The engine payload says so (`source: "engine"`); Pad's payload has no source. */
const sourceOf = data => (data?.source === 'engine' ? 'engine' : 'pad')
const markerName = source => (source === 'engine' ? 'Navigator' : 'Scratchpad')

/** The question without Pad's ❓ / ⏳ prefix. */
function decisionText(text) {
  let out = text || ''
  for (const mark of DECISION_MARKS) if (out.startsWith(mark)) out = out.slice(mark.length).trimStart()
  return out
}
// The marker names the source that will record the click: Pad's hook reads only
// "from Scratchpad"; the own engine reads "from Navigator" (and the old form too).
function decisionAnswerMessage(item, choice, source) {
  return `Answer from ${markerName(source)} [${item.id}]: ${choice} (re: ${decisionText(item.text)})`
}
function decisionOtherDraft(item, source) {
  return `Answer from ${markerName(source)} [${item.id}]: `
}
function decisionApprovalMessage(item, source) {
  return `Approved from ${markerName(source)} [${item.id}]: go ahead with the step that timed out: ${decisionText(item.text)}`
}
function decisionContinueMessage(item, source) {
  return (
    `Continue from ${markerName(source)} [${item.id}]: remind me why this matters and what it holds up, ` +
    `give me the options with your pick, then carry on once I answer. (re: ${decisionText(item.text)})`
  )
}
/** The agent's pick first, then the other choices. */
function decisionChoices(item) {
  const choices = Array.isArray(item?.choices) ? item.choices.filter(c => typeof c === 'string' && c) : []
  return item?.pick && choices.includes(item.pick) ? [item.pick, ...choices.filter(c => c !== item.pick)] : choices
}

const OUTCOME_LABELS = {
  answered: 'You answered',
  approved: 'You approved',
  replied: 'You replied in the chat',
  settled: 'Closed by the agent',
  dismissed: 'You closed it',
  timed_out: 'Timer ran out',
  pushed_out: 'Pushed out (pad full)',
  replaced: 'Replaced by a newer question',
  unknown: 'Closed'
}
/**
 * What the user wrote, in full: the answer (the reply that the agent marked, or else the click), or only the
 * next message in that chat. '' when there is nothing to show.
 */
function decisionWords(entry) {
  const reply = entry?.reply && (entry.reply.text || '(the words are not kept)')
  if (entry?.outcome === 'answered') {
    const said = entry.answered ? reply : (entry.clicks || []).filter(c => c.kind === 'Answer' && c.choice).pop()?.choice
    return said ? `${OUTCOME_LABELS.answered}: ${said}` : ''
  }
  return reply && entry.outcome !== 'approved' ? `Your next message: ${reply}` : ''
}
/** One honest line per closed item: only a click, or a reply that the agent marked, is called an answer. */
function decisionOutcomeLabel(entry) {
  return (entry?.outcome === 'answered' && decisionWords(entry)) || OUTCOME_LABELS[entry?.outcome] || OUTCOME_LABELS.unknown
}

async function fetchDecisions(agent = restAgent()) {
  if (!pluginRest) throw new Error('decisions_unavailable')
  const source = await decisionSource(agent)
  const data = await agentRest(agent, source === 'engine' ? '/engine/decisions?limit=200' : '/decisions?limit=200')
  if (!data || data.api_version !== 1) throw new Error('decisions_unavailable')
  return data
}

function engineHealthQuery(agent = restAgent()) {
  return {
    queryKey: [...ENGINE_HEALTH_KEY, ...agentKey(agent)],
    queryFn: () => decisionSource(agent),
    enabled: Boolean(pluginRest),
    retry: false,
    staleTime: Infinity,
    // Only until /health has answered once.
    refetchInterval: () => (knownSource(agent) ? false : DECISIONS_POLL_MS)
  }
}

function decisionsQuery(agent) {
  return {
    queryKey: [...DECISIONS_KEY, ...agentKey(agent)],
    queryFn: () => fetchDecisions(agent),
    enabled: Boolean(pluginRest),
    retry: false,
    staleTime: 10 * 1000,
    refetchInterval: DECISIONS_POLL_MS
  }
}

function refreshDecisions() {
  queryClient.invalidateQueries({ queryKey: DECISIONS_KEY })
}
function refreshNotes() {
  queryClient.invalidateQueries({ queryKey: NOTES_KEY })
}
/** Refresh: read /health again (the source may have switched), then everything it feeds. */
function refreshEngineSource() {
  resetDecisionSource()
  for (const queryKey of [ENGINE_HEALTH_KEY, DECISIONS_KEY, NOTES_KEY, SETTINGS_KEY]) queryClient.invalidateQueries({ queryKey })
}

/** The titles of that agent's chats, from the all-agents list already in the cache (no extra read). */
function knownChatTitles(agent) {
  const titles = new Map()
  try {
    for (const [, data] of queryClient.getQueriesData?.({ queryKey: ALL_RECENT_KEY }) || []) {
      for (const { session, route } of data?.rows || []) {
        if (session?.id && agentOwnsRoute(agent, route)) titles.set(session.id, session.title || session.preview || '')
      }
    }
  } catch {
    // titles are a nicety
  }
  return titles
}

// The last text that a button put in each message box (chat id -> { item, text }). While the box
// still holds exactly that text, another answer to the same question may replace it.
const placedDrafts = new Map()

/** Does the message box hold something that `setDraft` would delete? An unreadable box counts as yes. */
async function holdsOtherDraft(composer, item) {
  if (typeof composer.getDraft !== 'function') return false
  const now = text(await composer.getDraft(item.session))
  if (!now) return false
  const placed = placedDrafts.get(item.session)
  return !(placed && placed.item === item.id && text(placed.text) === now)
}

/**
 * Open the item's chat and put `message` in its message box, but never over a draft of the user.
 * `how`: 'drafted'; 'kept' (the box holds a draft, so the message is only copied); 'copied'; 'none'.
 * `kept` and `error` (the chat did not open) say why it is not in the box.
 */
async function placeDecision(item, message, hostApi = host) {
  let kept = false
  let opened = false
  let error = null
  if (item?.session && typeof hostApi.openSession === 'function') {
    try {
      await hostApi.openSession(item.session, { awaitHydration: true })
      opened = true
      if (hostApi.composer) {
        kept = true // until the box is known to be free
        kept = await holdsOtherDraft(hostApi.composer, item)
        if (!kept && (await hostApi.composer.setDraft(item.session, message))) {
          placedDrafts.set(item.session, { item: item.id, text: message })
          return { how: 'drafted', kept, error }
        }
      }
    } catch (reason) {
      if (!opened) error = reason // the clipboard is left
    }
  }
  try {
    if (pluginOs?.writeClipboard && (await pluginOs.writeClipboard(message)) !== false) return { how: kept ? 'kept' : 'copied', kept, error }
  } catch {
    // nothing else to try
  }
  return { how: 'none', kept, error }
}

/** As placeDecision, but only the outcome: 'drafted', 'kept', 'copied' or 'none'. */
async function draftDecision(item, message, hostApi = host) {
  return (await placeDecision(item, message, hostApi)).how
}

async function sendDecision(item, message) {
  const { how, kept, error } = await placeDecision(item, message)
  if (how === 'drafted') host.notify?.({ kind: 'success', message: 'In the chat’s message box. Read it, then press Enter to send.' })
  else if (how === 'kept') host.notify?.({ kind: 'warning', message: 'That chat has a message you have not sent, so it stays as it is. This text is copied: send your message first, then paste this one.' })
  else if (how === 'copied' && error) host.notify?.({ kind: 'warning', message: `Could not open that chat: ${text(error?.message ?? error)}. The text is copied.` })
  else if (how === 'copied') host.notify?.({ kind: 'info', message: 'Copied. Paste it in the chat and send it.' })
  else if (error) host.notifyError?.(error, OPEN_CHAT_FAILED)
  else if (kept) host.notify?.({ kind: 'error', message: 'That chat has a message you have not sent, so nothing was put in its message box. Send or clear it, then try again.' })
  else host.notify?.({ kind: 'error', message: 'Could not open that chat.' })
}

const OPEN_CHAT_FAILED = 'Could not open that chat'

/** Open the chat of a question. A chat that is gone (deleted, for example) shows its error. */
async function openDecisionChat(sessionId) {
  try {
    if (typeof host.openSession !== 'function') throw new Error('This Hermes Desktop cannot open a chat from here.')
    await host.openSession(sessionId, { awaitHydration: true })
  } catch (err) {
    host.notifyError?.(err, OPEN_CHAT_FAILED)
  }
}

const decisionBtn =
  'rounded-md border border-(--ui-stroke-secondary) px-2 py-0.5 text-[0.75rem] text-(--ui-text-secondary) ' +
  'transition-colors hover:bg-(--chrome-action-hover) hover:text-foreground'
const pickStyle = { borderColor: 'var(--ui-accent)', color: 'var(--ui-text-primary)', fontWeight: 600 }

// Only the screen is shortened. Every message that a button drafts holds the full text, or the
// server could not match it, and the agent would get half an instruction.
const QUESTION_SHOWN_CHARS = 400
// A choice is never shortened: its end can turn its meaning around. It wraps instead (inline: see segActiveStyle).
const choiceStyle = { maxWidth: '100%', textAlign: 'left', whiteSpace: 'normal', overflowWrap: 'anywhere' }

function shortForScreen(value, max = QUESTION_SHOWN_CHARS) {
  const chars = [...value]
  return chars.length > max ? `${chars.slice(0, max).join('').trimEnd()}…` : value
}

/** Done: the user closes an open question. The trail keeps it, with what the user wrote after it. */
const closeDecision = (item, agent = restAgent()) =>
  engineCall(agent, noteUrl(item.id), { method: 'DELETE' }, 'Could not close the question', refreshDecisions)

function DecisionCard({ item, title, source, agent = restAgent() }) {
  const [showAll, setShowAll] = useState(false)
  const question = decisionText(item.text)
  const short = shortForScreen(question)
  const isApproval = item.kind === 'approval'
  const choices = decisionChoices(item)
  const clicked = (item.clicks || []).filter(c => c.kind !== 'Continue').pop()
  const buttons = isApproval
    ? [jsx('button', { type: 'button', className: decisionBtn, style: pickStyle, onClick: () => void sendDecision(item, decisionApprovalMessage(item, source)), children: 'Approve' }, 'approve')]
    : [
        ...choices.map(choice =>
          jsx('button', {
            type: 'button',
            className: decisionBtn,
            style: choice === item.pick ? { ...choiceStyle, ...pickStyle } : choiceStyle,
            title: choice === item.pick ? 'Agent’s pick' : undefined,
            onClick: () => void sendDecision(item, decisionAnswerMessage(item, choice, source)),
            children: choice === item.pick ? `★ ${choice}` : choice
          }, `c-${choice}`)
        ),
        jsx('button', { type: 'button', className: decisionBtn, onClick: () => void sendDecision(item, decisionOtherDraft(item, source)), children: 'Something else…' }, 'other')
      ]
  return jsxs('div', {
    className: 'mx-1.5 mb-1.5 rounded-md border border-(--ui-stroke-secondary) px-2.5 py-2',
    children: [
      jsxs('div', {
        className: 'flex items-start gap-1.5 text-[0.8125rem] leading-snug text-(--ui-text-primary)',
        children: [
          jsx('span', { 'aria-hidden': 'true', children: isApproval ? '⏳' : '❓' }),
          jsx('span', { className: 'min-w-0 flex-1 break-words', 'data-question': item.id, children: showAll ? question : short })
        ]
      }),
      short === question ? null : jsx('button', {
        type: 'button',
        className: `${hintStyle} mt-1 underline hover:text-foreground`,
        'aria-expanded': showAll,
        onClick: () => setShowAll(!showAll),
        children: showAll ? 'Show less' : 'Show all'
      }),
      item.why ? jsx('div', { className: `${hintStyle} mt-1`, children: `Holds up: ${item.why}` }) : null,
      clicked ? jsx('div', { className: `${hintStyle} mt-1`, children: clicked.kind === 'Answer' ? `You clicked: ${clicked.choice || 'your own answer'} (waiting for the agent)` : 'You approved (waiting for the agent)' }) : null,
      item.replied_at && source === 'engine' ? jsxs('div', {
        className: `${hintStyle} mt-1 flex items-center gap-2`,
        children: [
          jsx('span', { children: 'Your next message came after this' }),
          jsx('button', { type: 'button', className: decisionBtn, onClick: () => void closeDecision(item, agent), title: 'Close this question. The trail keeps it.', children: 'Done' })
        ]
      }) : null,
      jsx('div', { className: 'mt-1.5 flex flex-wrap gap-1', children: buttons }),
      jsxs('div', {
        className: `${hintStyle} mt-1.5 flex items-center gap-2`,
        children: [
          jsx('span', { className: 'min-w-0 flex-1 truncate', children: [title || (item.session ? 'Chat' : 'No chat'), timeAgo(item.created)].filter(Boolean).join(' · ') }),
          item.session ? jsx('button', { type: 'button', className: 'underline hover:text-foreground', onClick: () => void sendDecision(item, decisionContinueMessage(item, source)), title: 'Ask the agent to recap it in that chat', children: 'Recap' }) : null,
          item.session ? jsx('button', { type: 'button', className: 'underline hover:text-foreground', onClick: () => void openDecisionChat(item.session), children: 'Open chat' }) : null
        ]
      })
    ]
  })
}

const isAnswered = entry => entry.outcome === 'answered' || entry.outcome === 'approved'
const WORDS_SHOWN_CHARS = 160

function TrailRow({ entry, title }) {
  const [showAll, setShowAll] = useState(false)
  const answered = isAnswered(entry)
  const words = decisionWords(entry)
  const short = shortForScreen(words, WORDS_SHOWN_CHARS)
  const label = decisionOutcomeLabel(entry)
  const color = answered ? 'var(--ui-accent)' : 'var(--ui-text-quaternary)'
  return jsxs('div', {
    children: [
      jsxs('button', {
        type: 'button',
        className: `${rowBtn} items-start`,
        disabled: !entry.session,
        onClick: () => entry.session && void openDecisionChat(entry.session),
        title: entry.session ? 'Open the chat' : undefined,
        children: [
          jsx('span', { 'aria-hidden': 'true', className: 'pt-0.5', children: answered ? '✓' : '·' }),
          jsxs('span', {
            className: 'min-w-0 flex-1',
            children: [
              jsx('span', { className: 'block truncate', children: decisionText(entry.text) }),
              jsx('span', {
                className: 'block text-[0.6875rem]',
                style: { color },
                children: [label === words ? null : label, title, timeAgo(entry.closed)].filter(Boolean).join(' · ')
              })
            ]
          })
        ]
      }),
      // Outside the button, so that the text can be selected.
      words ? jsxs('div', {
        className: `${hintStyle} pb-1.5 pl-7 pr-2.5`,
        children: [
          jsx('span', { className: 'whitespace-pre-wrap break-words', style: { color }, 'data-trail-words': entry.id, children: showAll ? words : short }),
          short === words ? null : jsx('button', {
            type: 'button',
            className: 'ml-1 underline hover:text-foreground',
            'aria-expanded': showAll,
            onClick: () => setShowAll(!showAll),
            children: showAll ? 'Show less' : 'Show all'
          })
        ]
      }) : null
    ]
  })
}

const CATCH_LABEL = 'Catch questions from chats'
const CATCH_ON_TEXT =
  'On: Navigator reads each reply, each message you send, and tool calls with their results. It keeps open questions and ' +
  'requests that timed out. With each of them it notes your later messages in that chat (the first one and the newest two), ' +
  'and the trail shows one of them when the question closes. It keeps the words only of a message that this desktop ' +
  'app sent. Of a message from a terminal it notes only that it came. Messages of messaging apps are not stored. ' +
  'A message that looks like it holds a secret, or that names a password, PIN, one-time code, token or key, is not kept. ' +
  'This check is not complete: a secret can still be kept. ' +
  'All this stays on the machine of this agent, with one exception: when you write in a chat, its agent is told which of ' +
  'its questions are still open or were just cleared, and that goes to the model provider with your message.'
const CATCH_OFF_TEXT =
  'Off: Navigator reads no chat text. Turn it on to collect here what an agent left waiting on you: a question at the ' +
  'end of its reply that gets no answer for two hours, a permission request that timed out, and a question left blank ' +
  'in a form. An agent can still put a question here itself.'

/** The one switch for the server hooks that read chat text (also: the settings command of the server half). */
function CatchSwitch({ settings, agent = restAgent() }) {
  const ready = Boolean(settings.data)
  const on = settings.data?.catch_questions === true
  return jsxs('div', {
    className: `${hintStyle} px-3 pb-2`,
    'data-catch-switch': 'true',
    children: [
      jsx('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': on,
        className: linkBtn,
        disabled: !ready,
        onClick: () => void setCatching(!on, agent),
        children: `${CATCH_LABEL}: ${on ? 'On' : 'Off'}`
      }),
      ready ? jsx('p', { className: 'mt-1', children: on ? CATCH_ON_TEXT : CATCH_OFF_TEXT }) : null
    ]
  })
}

const DECISIONS_EMPTY_TEXT =
  'Nothing waits on you. This tab collects what an agent left waiting on you: a question at the end of its reply ' +
  'that gets no answer for two hours, a permission request that timed out, and a question left blank in a form. ' +
  'It is here so these do not get lost in old chats. When you answer from here, the answer goes into that ' +
  'chat’s message box for you to read and send.'

/** A poll that failed after a good one: the last answer stays on the screen, with this line. */
function staleNote(query) {
  if (query.status !== 'error') return null
  const reason = text(query.error?.message)
  return jsx('div', { className: `${hintStyle} px-3 pb-1`, role: 'status', 'data-stale-note': 'true', children: `Could not read again${reason ? `: ${reason}` : ''}. This is the last answer.` })
}

function DecisionsPanel() {
  const agent = useRestAgent()
  const query = useQuery(decisionsQuery(agent))
  const ownEngine = Boolean(query.data) && sourceOf(query.data) === 'engine'
  const settings = useQuery(settingsQuery(ownEngine, agent))
  const titles = knownChatTitles(agent)
  if (query.status === 'pending') return jsx('div', { className: `${hintStyle} p-3`, children: 'Loading decisions…' })
  const name = agent.profile || 'default'
  if (!query.data) return jsx('div', { className: `${hintStyle} p-3`, children: `Could not read the decisions of the agent “${name}”. Refresh to try again.` })
  const { open = [], trail = [], quiet = 0 } = query.data
  const source = sourceOf(query.data)
  const answered = trail.filter(isAnswered).length
  const header = jsx('div', { className: `${hintStyle} px-3 py-1`, children: `Waiting on you: ${open.length}${quiet ? ` (+${quiet} still in the 2-hour quiet time)` : ''} · agent “${name}”` })
  const catchSwitch = ownEngine ? jsx(CatchSwitch, { settings, agent }) : null
  const catchOff = ownEngine && Boolean(settings.data) && settings.data.catch_questions !== true
  const stale = staleNote(query)
  const blocked = previewBlocks(agent) ? jsx('p', { className: `${hintStyle} px-3 py-1`, role: 'status', 'data-preview-on': 'true', children: PREVIEW_ON_TEXT }) : null
  if (open.length === 0 && trail.length === 0) {
    return jsxs('div', {
      className: 'min-h-0 flex-1 overflow-y-auto pb-3',
      children: [header, stale, blocked, catchSwitch, catchOff || blocked ? null : jsx('p', { className: `${hintStyle} px-3 py-1`, 'data-empty-state': 'decisions', children: DECISIONS_EMPTY_TEXT })]
    })
  }
  return jsxs('div', {
    className: 'min-h-0 flex-1 overflow-y-auto pb-3',
    children: [
      header,
      stale,
      blocked,
      catchSwitch,
      ...open.map(item => jsx(DecisionCard, { item, title: titles.get(item.session), source, agent }, `o-${item.id}-${item.created}`)),
      open.length === 0 ? jsx('div', { className: `${hintStyle} px-3 pb-2`, children: 'Nothing waits on you.' }) : null,
      jsx('div', { className: `${hintStyle} border-t border-(--ui-stroke-secondary) px-3 pt-2 pb-1`, children: `Trail: ${trail.length} closed · ${answered} answered` }),
      ...trail.map(entry => jsx(TrailRow, { entry, title: titles.get(entry.session) }, `t-${entry.id}-${entry.created}-${entry.closed}`)),
      trail.length === 0
        ? jsx('div', { className: `${hintStyle} px-3`, children: source === 'engine' ? 'No closed questions yet.' : 'No closed questions yet. Pad records them from v0.9.0 on.' })
        : null
    ]
  })
}

// ── Notes (the own engine's notes; shown only once the engine runs) ─────────

const TTL_CHOICES = [['1h', '1h'], ['1d', '1d'], ['7d', '7d'], ['keep', 'Keep']]
const NOTES_OFF_TEXT = 'Notes arrive when Navigator switches to its own decision engine. Until then this tab reads and saves nothing.'
const NOTES_EMPTY_TEXT =
  'No notes yet. Write a short note for yourself and pick how long it stays: 1 hour, 1 day, 7 days, or Keep. ' +
  'A note goes away by itself when its timer runs out. Notes that belong to no chat are private. Tie a note to one chat, ' +
  'and the agent of that chat sees it when you let the agent see items of its own chat; no other chat sees it, unless ' +
  'you let every chat see every item (see the two switches below).'
const CONSENT_TITLE = 'Let the agent see items of its own chat?'
const CONSENT_TEXT =
  'When this is on, the agent sees the open questions and the notes that are tied to the chat it is in. A note you tie ' +
  'to one chat is sent only to that chat, never to another one. Notes you leave with no chat belong to no chat, so they ' +
  'stay private. The text of the newest of those items is sent to the model provider ' +
  'with every turn of that chat, up to 40 lines and 4,000 characters. You can turn it off here at any time. It takes ' +
  'effect from your next message; the short hint that tells the agent comes after Hermes restarts.'
const SCOPE_CONSENT_TITLE = 'Show items of every chat to every chat?'
const SCOPE_CONSENT_TEXT =
  'This is the setting that made unrelated chats bring up other chats’ questions. When it is on, the newest notes and ' +
  'open questions of every chat, including the notes you write here, are sent to the model provider with every turn ' +
  'of every chat. You can go back to this chat only here at any time. It takes effect from your next message.'
const notesViewAtom = atom('pages')
const notesPageAtom = atom(0) // 0 = the newest note (New when there is none); -1 = New
const notesDraftAtom = atom('')
const notesTtlAtom = atom('7d')
const notesEditAtom = atom(null) // { id, text } while a note is edited
const notesChatAtom = atom('') // the chat a new note is tied to; '' = no chat (private)
const NOTE_CHAT_NONE_LABEL = 'No chat (private)'
const NOTE_CHAT_UNLISTED_LABEL = 'a chat not in the recent list'
const NOTE_CHAT_LIMIT = 100
const navMenuAtom = atom(false)
const navDialogAtom = atom(null) // 'consent' | 'scope-consent' | 'clear-trail' | 'delete-note' | null
// The agent whose data the open dialog, and the note in the edit box, belong to. The focus can
// move while they are open.
let navDialogAgent = null
let navDialogNote = null // the note that 'delete-note' asks about
let notesEditAgent = null
function openNavDialog(kind, agent, note = null) {
  navDialogAgent = agent
  navDialogNote = note
  navDialogAtom.set(kind)
}

function noteTimeLeft(item, nowSec) {
  if (item.expires === null || item.expires === undefined) return 'kept'
  const s = Math.floor(item.expires - nowSec)
  if (s <= 0) return 'expiring'
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m left`
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h left`
  return `${Math.floor(s / 86400)}d left`
}
/** ← / → turn pages, never while typing (the arrows move the caret there). */
function navKeyDelta(event) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return 0
  const tag = event.target?.tagName
  if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return 0
  return event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
}
/** -1 is the New page, 0 the newest note. */
function pagePosition(page, count) {
  return count === 0 ? -1 : Math.max(-1, Math.min(count - 1, page ?? 0))
}
const stepPage = (position, delta, count) => Math.max(-1, Math.min(count - 1, position + delta))

// The note that the Pages view shows. A page is a position in the list, and a new or an expired
// note moves the list. So the view follows the id, and the position is only the way back when that
// note is gone. `page` is the notesPageAtom value it belongs to: a page that is set from outside
// wins. `id: null` is the New page. `awaited`: just added, and not in the list that was read last.
let openNote = null // { agent, page, id, position, awaited }

function openNotePosition(page, items, agent, writing) {
  if (!openNote || openNote.page !== page || !sameAgent(openNote.agent, agent)) return pagePosition(page, items.length)
  // The first note of another writer must not replace the form that the user types in.
  if (openNote.id === null) return writing ? -1 : pagePosition(page, items.length)
  const at = items.findIndex(item => item.id === openNote.id)
  return at >= 0 ? at : pagePosition(openNote.position, items.length)
}
function openNotePage(position, items, agent) {
  openNote = { agent, page: position, id: items[position]?.id ?? null, position }
  notesPageAtom.set(position)
}
/** After each render: remember the shown note, and give the page the position it has now. */
function keepOpenNote(page, position, items, agent) {
  const same = openNote && openNote.page === page && sameAgent(openNote.agent, agent)
  if (same && openNote.awaited && !items.some(item => item.id === openNote.id)) return
  if (items.length) openNotePage(position, items, agent)
  else openNote = { agent, page, id: null, position }
}

async function fetchNotes(agent = restAgent()) {
  if (!pluginRest) throw new Error('notes_unavailable')
  const data = await agentRest(agent, '/engine/items')
  const items = (Array.isArray(data?.items) ? data.items : [])
    .filter(it => it?.kind === 'note' && typeof it.id === 'string' && typeof it.text === 'string' &&
      Number.isFinite(it.created) && (it.expires === null || Number.isFinite(it.expires)))
    .sort((a, b) => b.created - a.created)
  return { items, skew: Number.isFinite(data?.now) ? data.now - Date.now() / 1000 : 0 }
}
async function fetchEngineSettings(agent = restAgent()) {
  if (!pluginRest) throw new Error('settings_unavailable')
  const data = await agentRest(agent, '/engine/settings')
  return { catch_questions: data?.settings?.catch_questions === true, inject_notes: data?.settings?.inject_notes === true, agent_scope: data?.settings?.agent_scope === 'all' ? 'all' : 'session' }
}
const notesQuery = (on, agent) => ({ queryKey: [...NOTES_KEY, ...agentKey(agent)], queryFn: () => fetchNotes(agent), enabled: Boolean(on && pluginRest), retry: false, refetchInterval: DECISIONS_POLL_MS })
const settingsQuery = (on, agent) => ({ queryKey: [...SETTINGS_KEY, ...agentKey(agent)], queryFn: () => fetchEngineSettings(agent), enabled: Boolean(on && pluginRest), retry: false })

/** One change on the server half. `agent` is the agent that the user sees on the screen. */
async function engineCall(agent, path, opts, failTitle, after = refreshNotes) {
  try {
    const out = await agentRest(agent, path, opts)
    after()
    return out ?? {}
  } catch (err) {
    host.notifyError?.(err, failTitle)
    return null
  }
}
const noteUrl = id => `/engine/items/${encodeURIComponent(id)}`
const refreshSettings = () => queryClient.invalidateQueries({ queryKey: SETTINGS_KEY })
const addNote = (text, ttl, chat = '', agent = restAgent()) =>
  engineCall(agent, '/engine/items', { method: 'POST', body: chat ? { text, ttl, session: chat } : { text, ttl } }, 'Could not add the note')
/** Tie a note to one chat, or (null) to no chat: private again. */
const linkNote = (id, chat, agent = restAgent()) => engineCall(agent, noteUrl(id), { method: 'PATCH', body: { session: chat || null } }, 'Could not change the note’s chat')
const saveNote = (id, text, agent = restAgent()) => engineCall(agent, noteUrl(id), { method: 'PATCH', body: { text } }, 'Could not save the note')
const retimeNote = (id, ttl, agent = restAgent()) => engineCall(agent, noteUrl(id), { method: 'PATCH', body: { ttl } }, 'Could not change the timer')
const deleteNote = (id, agent = restAgent()) => engineCall(agent, noteUrl(id), { method: 'DELETE' }, 'Could not delete the note')
const setCatching = (on, agent = restAgent()) =>
  engineCall(agent, '/engine/settings', { method: 'POST', body: { catch_questions: on } },
    'Could not change question catching', refreshSettings)
/** Only the dialog's confirm sends consent: true. Turning off needs no dialog. */
const setNoteSharing = (on, agent = restAgent()) =>
  engineCall(agent, '/engine/settings', { method: 'POST', body: on ? { inject_notes: true, consent: true } : { inject_notes: false } },
    'Could not change note sharing', refreshSettings)
/** Only the scope dialog's confirm sends scope_consent: true. Going back to this chat only needs no dialog. */
const setNoteScope = (scope, agent = restAgent()) =>
  engineCall(agent, '/engine/settings', { method: 'POST', body: scope === 'all' ? { agent_scope: 'all', scope_consent: true } : { agent_scope: 'session' } },
    'Could not change who sees the items', refreshSettings)
const clearTrail = (agent = restAgent()) => engineCall(agent, '/engine/history', { method: 'DELETE' }, 'Could not clear the trail', refreshDecisions)

/** Download the notes as JSON; without a document (or if that fails), copy the JSON. */
async function exportNotes(doc = typeof document === 'undefined' ? null : document, agent = restAgent()) {
  let json
  try {
    const { items } = await fetchNotes(agent)
    json = JSON.stringify({ exported_at: new Date().toISOString(), notes: items.map(({ id, text, created, expires }) => ({ id, text, created, expires })) }, null, 2)
  } catch (err) {
    host.notifyError?.(err, 'Could not read the notes')
    return 'none'
  }
  try {
    if (doc?.createElement && typeof URL?.createObjectURL === 'function') {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      const anchor = doc.createElement('a')
      anchor.href = url
      anchor.download = `navigator-notes-${new Date().toISOString().slice(0, 10)}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      host.notify?.({ kind: 'success', message: 'Notes exported.' })
      return 'downloaded'
    }
  } catch {
    // fall back to the clipboard
  }
  if (await copyText(json)) {
    host.notify?.({ kind: 'info', message: 'Notes copied as JSON.' })
    return 'copied'
  }
  host.notify?.({ kind: 'error', message: 'Could not export the notes.' })
  return 'none'
}

const noteBox =
  'w-full rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-subtle) px-2 py-1 text-[0.8125rem] ' +
  'text-(--ui-text-primary) outline-none placeholder:text-(--ui-text-quaternary) focus:border-(--ui-accent)'
const linkBtn = 'underline hover:text-foreground disabled:opacity-40'

function TtlSelect({ value, onChange, label }) {
  return jsx('select', {
    className: 'rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-subtle) px-1 py-0.5 text-[0.75rem] text-(--ui-text-secondary)',
    value,
    'aria-label': label,
    onChange: e => onChange(e.target.value),
    children: [
      value === '' ? jsx('option', { value: '', disabled: true, children: 'Timer…' }, 'none') : null,
      ...TTL_CHOICES.map(([v, l]) => jsx('option', { value: v, children: l }, v))
    ]
  })
}

/**
 * The chats a note can be tied to: the chats of the agent whose engine serves the Notes tab (the same machine
 * and profile), from the all-agents list, newest first. A chat of another agent never sees this engine's notes.
 */
function noteChatChoices(rows, engineRoute) {
  const wanted = engineRoute ? routeKey(engineRoute) : ''
  if (!wanted || !Array.isArray(rows)) return []
  const out = []
  for (const row of rows) {
    const id = text(row?.session?.id)
    if (!id || routeKey(row.route) !== wanted || out.some(c => c.id === id)) continue
    out.push({ id, label: text(row.session.title) || text(row.session.preview) || 'Untitled chat' })
    if (out.length >= NOTE_CHAT_LIMIT) break
  }
  return out
}

function noteChatLabel(chat, chats) {
  if (!chat) return 'Private: no chat'
  return `Chat: ${chats.find(c => c.id === chat)?.label || NOTE_CHAT_UNLISTED_LABEL}`
}

function ChatSelect({ value, chats, onChange, label }) {
  const listed = !value || chats.some(c => c.id === value)
  return jsx('select', {
    className: 'max-w-48 truncate rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-subtle) px-1 py-0.5 text-[0.75rem] text-(--ui-text-secondary)',
    value: value || '',
    'aria-label': label,
    onChange: e => onChange(e.target.value),
    children: [
      jsx('option', { value: '', children: NOTE_CHAT_NONE_LABEL }, 'none'),
      listed ? null : jsx('option', { value, children: NOTE_CHAT_UNLISTED_LABEL }, 'unlisted'),
      ...chats.map(c => jsx('option', { value: c.id, children: c.label }, c.id))
    ]
  })
}

function NewNote({ draft, ttl, chat = '', chats = [], agent = restAgent(), after }) {
  return jsxs('div', {
    className: 'px-3 py-2',
    children: [
      jsx('textarea', { className: noteBox, rows: 3, placeholder: 'A new note…', value: draft, 'aria-label': 'New note', onChange: e => notesDraftAtom.set(e.target.value) }),
      jsxs('div', {
        className: `${hintStyle} mt-1 flex items-center gap-2`,
        children: [
          jsx(TtlSelect, { value: ttl, onChange: v => notesTtlAtom.set(v), label: 'Self-destruct timer' }),
          jsx(ChatSelect, { value: chat, chats, onChange: v => notesChatAtom.set(v), label: 'Tie the new note to a chat' }),
          jsx('button', {
            type: 'button',
            className: decisionBtn,
            disabled: !draft.trim(),
            onClick: async () => {
              const added = await addNote(draft.trim(), ttl, chat, agent)
              if (added) {
                notesDraftAtom.set('')
                notesChatAtom.set('')
                after?.(added.item?.id)
              }
            },
            children: 'Add note'
          })
        ]
      })
    ]
  })
}

function NoteBody({ item, now, edit, chats = [], agent = restAgent() }) {
  // Two agents can each have a note with the same id.
  if (edit?.id === item.id && (!notesEditAgent || sameAgent(notesEditAgent, agent))) {
    return jsxs('div', {
      children: [
        jsx('textarea', { className: noteBox, rows: 4, value: edit.text, 'aria-label': 'Edit note', onChange: e => notesEditAtom.set({ id: item.id, text: e.target.value }) }),
        jsxs('div', {
          className: `${hintStyle} mt-1 flex gap-2`,
          children: [
            jsx('button', { type: 'button', className: decisionBtn, disabled: !edit.text.trim(), onClick: async () => { if (await saveNote(item.id, edit.text.trim(), agent)) notesEditAtom.set(null) }, children: 'Save' }),
            jsx('button', { type: 'button', className: linkBtn, onClick: () => notesEditAtom.set(null), children: 'Cancel' })
          ]
        })
      ]
    })
  }
  return jsxs('div', {
    children: [
      jsx('div', { className: 'whitespace-pre-wrap break-words text-[0.8125rem] leading-snug text-(--ui-text-primary)', children: item.text }),
      jsxs('div', {
        className: `${hintStyle} mt-1 flex flex-wrap items-center gap-2`,
        children: [
          jsx('span', { className: 'tabular-nums', 'data-note-timer': item.id, children: noteTimeLeft(item, now) }),
          jsx(TtlSelect, { value: '', onChange: v => void retimeNote(item.id, v, agent), label: 'Change the timer' }),
          jsx('span', { 'data-note-chat': item.id, children: noteChatLabel(text(item.ref?.session), chats) }),
          jsx(ChatSelect, { value: text(item.ref?.session), chats, onChange: v => void linkNote(item.id, v, agent), label: 'Tie this note to a chat' }),
          jsx('button', { type: 'button', className: linkBtn, onClick: () => { notesEditAgent = agent; notesEditAtom.set({ id: item.id, text: item.text }) }, children: 'Edit' }),
          jsx('button', { type: 'button', className: linkBtn, onClick: () => openNavDialog('delete-note', agent, item), children: 'Delete' })
        ]
      })
    ]
  })
}

function NotesPanel({ engineActive, routes = [], engineRoute = null }) {
  const agent = useRestAgent()
  const notes = useQuery(notesQuery(engineActive, agent))
  const settings = useQuery(settingsQuery(engineActive, agent))
  // The same list (and query key) as the All agents tab: no extra read once that tab has loaded it.
  const catalogKey = normalizeRoutes(routes).map(routeKey).sort().join('|')
  const recent = useQuery({
    queryKey: [...ALL_RECENT_KEY, catalogKey],
    queryFn: () => fetchAllRecent(routes),
    enabled: Boolean(engineActive && catalogKey),
    staleTime: ALL_RECENT_STALE_MS
  })
  const chat = useValue(notesChatAtom)
  const view = useValue(notesViewAtom)
  const page = useValue(notesPageAtom)
  const draft = useValue(notesDraftAtom)
  const ttl = useValue(notesTtlAtom)
  const edit = useValue(notesEditAtom)
  const items = notes.data?.items ?? []
  const pos = openNotePosition(page, items, agent, Boolean(draft.trim()))
  useEffect(() => {
    if (engineActive && notes.data && view === 'pages') keepOpenNote(page, pos, items, agent)
  })
  if (!engineActive) return jsx('p', { className: `${hintStyle} p-3`, 'data-empty-state': 'notes-off', children: previewBlocks(agent) ? PREVIEW_ON_TEXT : NOTES_OFF_TEXT })
  if (notes.status === 'pending') return jsx('div', { className: `${hintStyle} p-3`, children: 'Loading notes…' })
  if (!notes.data) return jsx('div', { className: `${hintStyle} p-3`, children: 'Could not load the notes. Refresh to try again.' })
  const now = Date.now() / 1000 + (notes.data.skew || 0)
  const sharing = settings.data?.inject_notes === true
  const everyChat = sharing && settings.data?.agent_scope === 'all'
  const chats = noteChatChoices(recent.data?.rows, engineRoute)
  const empty = items.length === 0 ? jsx('p', { className: `${hintStyle} px-3 py-1`, 'data-empty-state': 'notes', children: NOTES_EMPTY_TEXT }) : null
  const body = view === 'list'
    ? [
        jsx(NewNote, { draft, ttl, chat, chats, agent }, 'new'),
        empty,
        ...items.map(item => jsx('div', { className: 'mx-1.5 mb-1.5 rounded-md border border-(--ui-stroke-secondary) px-2.5 py-2', 'data-note': item.id, children: jsx(NoteBody, { item, now, edit, chats, agent }) }, item.id))
      ]
    : pos < 0
      ? [empty, jsx(NewNote, { draft, ttl, chat, chats, agent, after: id => {
          openNote = id ? { agent, page: 0, id, position: 0, awaited: true } : null
          notesPageAtom.set(0)
        } }, 'new')]
      : [jsx('div', { className: 'px-3 py-2', 'data-note': items[pos].id, children: jsx(NoteBody, { item: items[pos], now, edit, chats, agent }) }, items[pos].id)]
  return jsxs('div', {
    className: 'min-h-0 flex-1 overflow-y-auto pb-3 outline-none',
    tabIndex: 0,
    'aria-label': 'Notes',
    onKeyDown: e => {
      const delta = view === 'pages' ? navKeyDelta(e) : 0
      if (!delta) return
      e.preventDefault?.()
      openNotePage(stepPage(pos, delta, items.length), items, agent)
    },
    children: [
      jsxs('div', {
        className: 'flex items-center gap-1 px-2.5 py-1.5',
        children: [
          jsx('button', { type: 'button', ...segmentProps(view === 'pages'), 'aria-pressed': view === 'pages', onClick: () => notesViewAtom.set('pages'), children: 'Pages' }),
          jsx('button', { type: 'button', ...segmentProps(view === 'list'), 'aria-pressed': view === 'list', onClick: () => notesViewAtom.set('list'), children: 'List' }),
          view === 'pages' ? jsxs('div', {
            className: `${hintStyle} ml-auto flex items-center gap-1`,
            children: [
              jsx('button', { type: 'button', className: chipBtn, 'aria-label': 'Newer note', title: 'Newer (←)', disabled: pos <= -1, onClick: () => openNotePage(stepPage(pos, -1, items.length), items, agent), children: '‹' }),
              jsx('span', { className: 'tabular-nums', 'data-page-label': 'true', children: pos < 0 ? 'New' : `${pos + 1} / ${items.length}` }),
              jsx('button', { type: 'button', className: chipBtn, 'aria-label': 'Older note', title: 'Older (→)', disabled: pos >= items.length - 1, onClick: () => openNotePage(stepPage(pos, 1, items.length), items, agent), children: '›' })
            ]
          }) : null
        ]
      }),
      staleNote(notes),
      ...body,
      jsxs('div', {
        className: `${hintStyle} border-t border-(--ui-stroke-secondary) mt-2 flex flex-col items-start gap-1 px-3 pt-2`,
        children: [
          jsx('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': sharing,
            className: linkBtn,
            disabled: !settings.data,
            onClick: () => (sharing ? void setNoteSharing(false, agent) : openNavDialog('consent', agent)),
            children: `Let the agent see items of its own chat each turn: ${sharing ? 'On' : 'Off'}`
          }),
          sharing ? jsx('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': everyChat,
            'data-scope-switch': 'true',
            className: linkBtn,
            onClick: () => (everyChat ? void setNoteScope('session', agent) : openNavDialog('scope-consent', agent)),
            children: `Let every chat see every item: ${everyChat ? 'On' : 'Off'}`
          }) : null
        ]
      })
    ]
  })
}

/** The small ⋯ menu: Export notes, Clear trail. Only with the own engine (Pad's trail is Pad's). */
function NavMenu({ push, agent = restAgent() }) {
  const open = useValue(navMenuAtom)
  const item = (label, onClick) => jsx('button', { type: 'button', role: 'menuitem', className: `${rowBtn} py-1 text-[0.75rem]`, onClick: () => { navMenuAtom.set(false); onClick() }, children: label }, label)
  return jsxs('div', {
    className: `relative${push ? ' ml-auto' : ''}`,
    children: [
      jsx('button', { type: 'button', className: chipBtn, 'aria-label': 'More', 'aria-haspopup': 'menu', 'aria-expanded': open, title: 'More', onClick: () => navMenuAtom.set(!open), children: '⋯' }),
      open ? jsxs('div', {
        role: 'menu',
        className: 'absolute right-0 top-7 z-10 min-w-36 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-primary) p-1 shadow',
        children: [item('Export notes', () => void exportNotes(undefined, agent)), item('Clear trail…', () => openNavDialog('clear-trail', agent))]
      }) : null
    ]
  })
}

function NavDialogs() {
  const dialog = useValue(navDialogAtom)
  const agent = navDialogAgent || restAgent()
  const close = () => openNavDialog(null, null)
  if (dialog === 'consent') {
    return jsx(ConfirmDialog, {
      open: true,
      onClose: close,
      title: CONSENT_TITLE,
      description: CONSENT_TEXT,
      confirmLabel: 'Share my notes',
      onConfirm: async () => {
        await setNoteSharing(true, agent)
        close()
      }
    })
  }
  if (dialog === 'scope-consent') {
    return jsx(ConfirmDialog, {
      open: true,
      onClose: close,
      title: SCOPE_CONSENT_TITLE,
      description: SCOPE_CONSENT_TEXT,
      confirmLabel: 'Show every item to every chat',
      onConfirm: async () => {
        await setNoteScope('all', agent)
        close()
      }
    })
  }
  if (dialog === 'delete-note' && navDialogNote) {
    const note = navDialogNote
    return jsx(ConfirmDialog, {
      open: true,
      onClose: close,
      title: 'Delete this note?',
      description: `“${shortForScreen(note.text, 200)}” This cannot be undone.`,
      confirmLabel: 'Delete note',
      destructive: true,
      onConfirm: async () => {
        await deleteNote(note.id, agent)
        close()
      }
    })
  }
  if (dialog === 'clear-trail') {
    return jsx(ConfirmDialog, {
      open: true,
      onClose: close,
      title: 'Clear the trail',
      description: 'Remove every closed question, with your answers, clicks and messages, from the trail? Open questions stay, but the messages kept with them go too, and so does each damaged store file that was set aside. This cannot be undone.',
      confirmLabel: 'Clear trail',
      destructive: true,
      onConfirm: async () => {
        await clearTrail(agent)
        close()
      }
    })
  }
  return null
}

function NavigatorShell({ onClose } = {}) {
  // preview.7: v1's three views come
  // back inside the Chats tab: All agents (v2's default), Projects and Timeline, with the
  // profile selector, saved views, bulk select, the Where chooser and the background menu.
  // v2's own parts stay: the Decisions and Notes tabs, Asked me and Pinned (All agents).
  const view = resolveView(useValue(viewAtom))
  const q = useValue(queryAtom)
  const profile = useValue(host.state.profile)
  const connectionId = host.state.connectionId ? useValue(host.state.connectionId) : ''
  const browse = useValue(browseStateAtom)
  const catalog = useRouteCatalog(connectionId, profile)
  const activeRoute = activeRouteFrom(catalog.routes, connectionId, profile)
  const selectedRoute = browse.selected || (!browse.manual ? activeRoute : null)
  const liveRoute = activeRoute || (catalog.status === 'legacy' ? legacyActiveRoute(profile) : null)
  const liveQuery = useQuery(liveActivityQuery(liveRoute))
  const liveReadAt = liveQuery.data?.fetchedAt || 0
  const liveActivity = Date.now() - liveReadAt <= LIVE_STALE_MS ? liveQuery.data : null
  // One timer for the whole Navigator: a poll that hangs draws nothing again by itself.
  const [, drawAgain] = useState(0)
  useEffect(() => {
    if (!liveReadAt) return undefined
    const timer = setTimeout(() => drawAgain(n => n + 1), Math.max(0, liveReadAt + LIVE_STALE_MS - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [liveReadAt])
  const hasAll = typeof host?.listPersistedSessions === 'function'
  const isAll = view === 'all'
  const showLiveScope = Boolean(
    liveActivity?.route && (isAll || (selectedRoute && routeKey(selectedRoute) !== routeKey(liveActivity.route)))
  )
  const liveRouteKey = routeKey(liveRoute)
  useEffect(() => {
    sendUnsentPins(liveRoute)
  }, [liveRouteKey])
  const whereState = useValue(whereStateAtom)
  const whereOpen = Boolean(whereState?.open)
  // The chooser lists the projects of the agent it creates the chat on (a row's own agent,
  // or the chosen profile). v1 read the chosen profile's projects for every row.
  const whereRoute = whereState?.route || selectedRoute
  const selection = useValue(selectionAtom)
  const selectMode = Boolean(selection?.active)

  const tab = useValue(navTabAtom)
  const askedOnly = useValue(askedOnlyAtom)
  const pinnedOnly = useValue(pinnedOnlyAtom)
  // The agent of the Decisions and Notes tabs. It can be another one than the window's own agent.
  const agent = useRestAgent()
  const engineRoute = normalizeRoutes(catalog.routes).find(route => agentOwnsRoute(agent, route)) || null
  const decisions = useQuery(decisionsQuery(agent))
  const health = useQuery(engineHealthQuery(agent))
  const engineActive = health.data === 'engine'
  // The last good answer counts: one failed poll must not close a tab while the user writes in it.
  const hasDecisions = Boolean(decisions.data)
  const openCount = hasDecisions ? (decisions.data.open || []).length : 0
  const askedSessions = hasDecisions ? decisions.data.sessions || {} : null
  const showDecisions = hasDecisions && tab === 'decisions'
  const showNotes = hasDecisions && tab === 'notes'
  const showChats = !showDecisions && !showNotes
  // Asked me and Pinned filter the All agents list; Projects and Timeline do not read them.
  const showAsked = showChats && isAll && Boolean(openCount)

  // Warm the Timeline as soon as a profile is chosen in Projects, so the switch is instant.
  // Not in All agents: v2 opens there and must not spend a session.list it may never show.
  const selectedRouteKey = routeKey(selectedRoute)
  useEffect(() => {
    if (!isAll) prefetchTimeline(selectedRoute)
  }, [selectedRouteKey, isAll])

  // The project list for the Where chooser, read only while it is open.
  const projectsQuery = useQuery({
    queryKey: queryKey('projects-list', whereRoute),
    queryFn: () => fetchProjectList(whereRoute),
    enabled: Boolean(whereRoute && whereOpen),
    staleTime: ROUTE_CACHE_TTL_MS
  })
  const availableProjects = projectsQuery.data?.projects || []

  const refreshChats = () => {
    forgetYolo()
    if (isAll) {
      // A machine that was offline comes back only with a new read of the machine list.
      void catalog.refresh()
      refreshAllRecent()
    } else if (selectedRoute) invalidateRoute(selectedRoute)
    refreshEngineSource()
  }
  const refreshTitle = isAll
    ? 'Refresh chats from all agents, and decisions'
    : selectedRoute ? `Refresh ${routeLabel(selectedRoute)}, and decisions` : 'Choose a profile first'

  const browser = isAll
    ? (hasAll
        ? jsx(AllRecentBrowser, { routes: catalog.routes, catalog: { status: catalog.status, error: catalog.error }, liveActivity, askedSessions, askedAgent: agent, askedOnly: askedOnly && Boolean(openCount), pinnedOnly }, 'all-recent')
        : jsx('div', { className: `${hintStyle} p-3`, children: 'This Desktop is too old for the all-agents list (it needs Hermes Desktop v1.0.0 or later). Choose Projects or Timeline.' }))
    : selectedRoute
      ? (view === 'projects'
          ? jsx(ProjectBrowser, { route: selectedRoute, liveActivity, askedSessions, askedAgent: agent }, routeKey(selectedRoute))
          : jsx(SessionBrowser, { route: selectedRoute, liveActivity, askedSessions, askedAgent: agent }, routeKey(selectedRoute)))
      : jsx('div', { className: `${hintStyle} p-3`, children: catalog.error || 'Choose a profile to browse.' })

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col bg-(--ui-bg-primary) text-(--ui-text-primary)',
    children: [
      jsx('style', { children: SPRITE_CSS }),
      jsxs('div', {
        className: 'flex items-center justify-between gap-2 border-b border-(--ui-stroke-secondary) px-2.5 py-1.5',
        children: [
          jsxs('div', {
            className: 'flex items-center gap-1.5',
            children: [
              jsx('span', { className: 'text-[0.8125rem] font-semibold text-(--ui-text-primary)', children: 'Navigator' })
            ]
          }),
          jsxs('div', {
            className: 'flex items-center gap-1',
            children: [
              jsx('button', {
                type: 'button',
                className: chipBtn,
                disabled: showChats && (isAll ? !hasAll : !selectedRoute),
                title: showChats ? refreshTitle : 'Refresh decisions and notes',
                onClick: () => (showChats ? refreshChats() : refreshEngineSource()),
                children: jsx(IconOr, { icon: 'RefreshCw', glyph: '↻' })
              }),
              onClose ? jsx('button', {
                type: 'button',
                className: chipBtn,
                'aria-label': 'Close Navigator',
                title: 'Close Navigator',
                onClick: onClose,
                children: jsx(Codicon, { name: 'close', size: '0.875rem' })
              }) : null
            ]
          })
        ]
      }),
      hasDecisions ? jsxs('div', {
        className: 'flex items-center gap-1 border-b border-(--ui-stroke-secondary) px-2.5 py-1.5',
        role: 'tablist',
        children: [
          jsx('button', { type: 'button', role: 'tab', 'aria-selected': showChats, ...segmentProps(showChats), onClick: () => navTabAtom.set('chats'), children: 'Chats' }),
          jsx('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': showDecisions,
            ...segmentProps(showDecisions),
            title: engineActive ? 'Questions that wait on you, and what happened to the rest' : 'Questions that wait on you, and what happened to the rest (from Pad)',
            onClick: () => navTabAtom.set('decisions'),
            children: openCount ? `Decisions ❓${openCount}` : 'Decisions'
          }),
          jsx('button', { type: 'button', role: 'tab', 'aria-selected': showNotes, ...segmentProps(showNotes), title: 'Your own notes, with self-destruct timers', onClick: () => navTabAtom.set('notes'), children: 'Notes' }),
          showAsked ? jsx('button', {
            type: 'button',
            className: 'ml-auto ' + (askedOnly ? segActive : segIdle),
            style: askedOnly ? segActiveStyle : undefined,
            'aria-pressed': askedOnly,
            title: 'Show only chats with a question that waits on you',
            onClick: () => askedOnlyAtom.set(!askedOnly),
            children: 'Asked me'
          }) : null,
          engineActive && !showChats ? jsx(NavMenu, { push: !showAsked, agent }) : null
        ]
      }) : null,
      showChats && !isAll ? jsx(ProfileSelector, { catalog, activeRoute }) : null,
      showChats ? jsxs('div', {
        className: 'flex flex-col gap-2 border-b border-(--ui-stroke-secondary) p-2.5',
        children: [
          jsxs('div', {
            className: 'flex items-center justify-between gap-1',
            children: [
              jsxs('div', {
                className: 'flex items-center gap-1 rounded-md bg-(--ui-bg-subtle) p-0.5',
                role: 'group',
                'aria-label': 'Chats view',
                children: [
                  jsx('button', {
                    type: 'button',
                    ...segmentProps(isAll),
                    'aria-pressed': isAll,
                    title: 'The newest chats from every agent, one list',
                    onClick: () => setView('all'),
                    children: 'All agents'
                  }),
                  jsx('button', {
                    type: 'button',
                    ...segmentProps(view === 'projects'),
                    'aria-pressed': view === 'projects',
                    title: 'The projects of the profile chosen below, each with its chats',
                    onClick: () => setView('projects'),
                    children: 'Projects'
                  }),
                  jsx('button', {
                    type: 'button',
                    ...segmentProps(view === 'sessions'),
                    'aria-pressed': view === 'sessions',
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
                    // Off in All agents, as in v1: that view shows no profile, so + would open on a
                    // profile picked earlier in Projects or Timeline (preview.8).
                    disabled: !selectedRoute || isAll,
                    title: isAll
                      ? 'New session: pick Projects or Timeline to choose the profile'
                      : selectedRoute ? `New session (choose location) on ${routeLabel(selectedRoute)}` : 'Choose a profile first',
                    onClick: () => !isAll && openWhereDialog(selectedRoute),
                    children: jsx(Codicon, { name: 'add', size: '0.875rem' })
                  })
                ]
              })
            ]
          }),
          jsxs('div', {
            className: 'flex items-center gap-1.5',
            children: [
              jsx('input', {
                type: 'search',
                placeholder: isAll ? 'Filter chats, or #tag…' : 'Filter sessions or projects, or #tag…',
                value: q,
                onChange: (e) => queryAtom.set(e.target.value),
                className: 'min-w-0 flex-1 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-subtle) px-2.5 py-1 text-xs text-(--ui-text-primary) outline-none placeholder:text-(--ui-text-quaternary) focus:border-(--ui-accent)'
              }),
              isAll ? jsxs('button', {
                type: 'button',
                ...segmentProps(pinnedOnly),
                className: 'inline-flex shrink-0 items-center gap-1 ' + (pinnedOnly ? segActive : segIdle),
                'aria-pressed': pinnedOnly,
                title: pinnedOnly
                  ? 'Showing pinned chats only (click to show all chats)'
                  : 'Show only pinned chats across all agents',
                onClick: () => setPinnedOnly(!pinnedOnly),
                children: [
                  jsx(Codicon, { name: 'pin', size: '0.75rem' }),
                  jsx('span', { children: 'Pinned' })
                ]
              }) : null
            ]
          }),
          isAll ? null : jsx(SavedViewsBar, { route: selectedRoute }, routeKey(selectedRoute) || 'no-route')
        ]
      }) : null,
      showChats && selectMode && selectedRoute && !isAll ? jsx(BulkBar, { route: selectedRoute }, routeKey(selectedRoute)) : null,
      jsx(LiveActivityBar, { liveActivity, showScope: showLiveScope }),
      jsx(WhereDialog, {
        open: whereOpen,
        onOpenChange: (val) => {
          if (!val) closeWhereDialog()
          else openWhereDialog(whereRoute)
        },
        projects: availableProjects,
        route: whereRoute
      }),
      showChats
        ? jsxs(ContextMenu, {
            children: [
              jsx(ContextMenuTrigger, {
                asChild: true,
                children: jsx('div', { className: 'min-h-0 flex flex-1 flex-col overflow-hidden', children: browser })
              }),
              jsxs(ContextMenuContent, {
                className: 'w-48',
                children: [
                  jsxs(ContextMenuItem, {
                    // Off in All agents for the same reason as + (a row's own menu names its agent).
                    disabled: !selectedRoute || isAll,
                    onSelect: () => selectedRoute && !isAll && openWhereDialog(selectedRoute),
                    children: [
                      jsx(Codicon, { name: 'add', size: '0.875rem' }),
                      jsx('span', { children: 'New session (choose location)…' })
                    ]
                  }),
                  jsx(ContextMenuSeparator, {}),
                  jsxs(ContextMenuItem, {
                    disabled: isAll ? !hasAll : !selectedRoute,
                    onSelect: refreshChats,
                    children: [
                      jsx(Codicon, { name: 'refresh', size: '0.875rem' }),
                      jsx('span', { children: 'Refresh' })
                    ]
                  })
                ]
              })
            ]
          })
        : jsx('div', {
            className: 'min-h-0 flex flex-1 flex-col overflow-hidden',
            children: showDecisions
              ? jsx(DecisionsPanel, {}, 'decisions')
              : jsx(NotesPanel, { engineActive, routes: catalog.routes, engineRoute }, 'notes')
          }),
      engineActive ? jsx(NavDialogs, {}) : null
    ]
  })
}

// ── Plugin Registration ──────────────────────────────────────────────────────

export default {
  id: ID,
  name: 'Sidebar Navigator',
  description: 'Every chat from every agent in one list, projects and a timeline, what waits on you, notes, and your tags.',
  defaultEnabled: true,

  register(ctx) {
    setPluginContext(ctx)

    // Another Desktop window may change this plugin's stored state; drop the
    // parsed-tags cache and repaint. (ctx.storage keys carry this prefix.)
    if (typeof window !== 'undefined') {
      ctx.addEventListener?.(window, 'storage', (event) => {
        if (!event?.key || String(event.key).includes(`hermes.plugin.${ID}.`)) {
          pluginStorage.clear?.()
          invalidateTagsCache()
          hydratePinnedOnly()
          bumpTagsRevision()
          bumpPinsRevision()
          bumpViewsRevision()
        }
      })
    }

    // Hot prompt-cache flags come from the usage events the Desktop already receives: no RPC, no account refresh.
    for (const type of CACHE_WARM_EVENT_TYPES) ctx.onEvent?.(type, recordCacheWarmth)
    for (const type of TURN_EVENT_TYPES) ctx.onEvent?.(type, recordLastTurn)
    for (const type of ALL_RECENT_EVENT_TYPES) ctx.onEvent?.(type, refreshAllRecentSoon)

    // The YOLO state of a chat comes with the session events that the Desktop already receives.
    ctx.onEvent?.('session.info', recordSessionYolo)
    ctx.onEvent?.('gateway.ready', forgetYolo)

    // Decisions: Pad (or, after the switch, the own engine) announces each change; refetch
    // then, and on window focus.
    ctx.onEvent?.(PAD_CHANGED_EVENT, () => refreshDecisions())
    ctx.onEvent?.(ENGINE_CHANGED_EVENT, () => {
      refreshDecisions()
      refreshNotes()
    })
    if (typeof window !== 'undefined') ctx.addEventListener?.(window, 'focus', () => refreshDecisions())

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
          // The list lives in the Chats tab; from Decisions or Notes it would stay hidden (preview.8).
          navTabAtom.set('chats')
          setView('all')
          host.navigate('/navigator')
        }
      }
    })
    ctx.register({
      id: 'palette-open-pinned',
      area: PALETTE_AREA,
      data: {
        id: 'navigator.pinned',
        label: 'Sidebar Navigator: Pinned Chats From All Agents',
        keywords: ['pinned', 'pin', 'focus', 'agents', 'orchestrate', 'navigator'],
        action: 'navigator.pinned',
        run: () => {
          navTabAtom.set('chats')
          // Pinned filters the All agents view; Projects and Timeline do not read it (preview.7).
          setView('all')
          setPinnedOnly(true)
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
