# PROJECT.md — Hermes Sidebar Navigator

## Overview
- **Name:** HA-Plugins-sidebar-navigator
- **Plugin ID:** `ha-sidebar-navigator`
- **Maintainer:** the agent (for the owner)
- **Primary Lane:** `badiyee85`
- **Target Surface:** Hermes Desktop App (`desktop-plugins/ha-sidebar-navigator/plugin.js`)

## Status
**Maintenance mode (2026-12-03).** No new features. Unique value: tags, saved views, Timeline. Fix only breakage from Desktop updates. Retire if the owner does not use tags or saved views (open question on the Shared Pad).

## Features (v0.9.3)
- Complete project session lists in one inner-scrolling card (up to 2,000 sessions per project). Official Desktop also lifts its 3-item preview now, so this is no longer a differentiator.
- Search across all projects and sessions (title, preview, ID).
- Projects view and chronological Timeline view.
- Profile/connection browsing via the *Browse profile* selector, with legacy single-profile fallback and surfaced backend error reasons.
- Direct navigation to any session; expandable / collapsible project blocks.
- Live session status dots and profile identity badges (v0.4–0.5).
- Session tagging with colour-coded pills and a tag filter bar (v0.6).
- Context menus on sessions, projects, and the Navigator root; Where chooser for starting a session in Home or a chosen project (v0.7).
- Bulk select mode (v0.8): multi-select across a project or the Timeline, then tag / move / archive / delete in one action. Per-profile scope, running sessions skipped, partial failures stay selected.
- Saved views (v0.9): named filter + Projects/Timeline mode, per profile in `ctx.storage` (`views` key), max 20, update-in-place on same name. Logic (`saveView`, `deleteView`, `sanitizeViews`, `applyView`) is plain exported functions; `SavedViewsBar` / `SaveViewDialog` are thin UI.
- Session actions: rename, pin, unread, colour, copy ID, branch, export, move to project, archive, delete, open in new window.

## Backend contract (verified against the real gateway)
- Stored session ids (what the Navigator lists) are rejected with `4001 session not found` by calls that act on a *live* session: `session.title`, `session.history`, `session.branch`. The plugin therefore goes through `withStoredSession`: borrow the live handle from `session.active_list` if the session is already open, otherwise `session.resume` (lazy) it, do the work, and `session.close` it. It never closes a handle it did not open, because resuming an already-open session returns the user's own runtime id.
- Branch uses `session.branch_stored` with `parent_session_id`. Archive, delete, move and create accept stored ids directly.
- `session.list` (the Timeline) is answered on two wires. The standalone gateway takes `{limit}` and returns stored sessions. The canonical gateway (hosted and shared backends, `gateway/session_controls.py`) returns only OPEN sessions unless `scope: 'stored'` is sent, refuses a `limit` above 200 (`invalid_params`) and pages with `cursor` / `next_cursor`; `picker: true` adds `preview`, `cwd` and `pinned`, which the rows show. `fetchSessionList` therefore asks in three rungs: `{scope:'stored', picker:true}` paged by 200 up to 500 rows, then the same without `picker`, then the plain `{limit: 500}`.
  - It moves down only on a refusal of the FIRST request: `invalid params for session.list: scope:` from a standalone gateway (it names the first unknown key, so `scope` stays the first key), or the bare canonical `invalid_params`, which on the first request can only mean `picker`. A gateway from before Hermes checked request fields (before 2026-09-14) ignores `scope` and answers a plain list without a `scope`: that is treated as the standalone wire too. A refusal on a later page is shown, never retried.
  - The rung that worked is remembered per route for 5 minutes, counted from its first success, so a standalone gateway is not refused on every 15 s refresh. A remembered plain request that a canonical gateway refuses (a legacy route follows whichever gateway is active) is asked again the canonical way at once.
  - A paged answer that is not `scope: 'stored'` is refused, rows are de-duplicated by id across pages, and paging stops after 10 pages. Cursors are offsets, so a session archived between two pages can hide one row until the next refresh; a canonical refresh costs up to 3 sequential requests.
  - `tests/live-backend.test.mjs` replays every parameter set sent to a canonical gateway through the real canonical contract and the real `list_sessions` handler (`tests/live/canonical_contract.py`). Not covered: the canonical stored reader itself (stubbed there) and whether the plugin's row actions (`session.resume` and the rest) accept canonical row ids.
- Starting a session in a project (`createSessionInProject`) sends `cwd` together with `cwd_explicit: true`. Without the flag the backend treats the folder as an inherited default, and a named profile that sets its own `terminal.cwd` (reached when a shared gateway serves that profile and Desktop adds `profile` to the call) starts the session in that workspace instead of the project. A backend older than the flag rejects the whole create at admission (`invalid params for session.create: cwd_explicit: ...`, handler never ran), so the plugin resends once without it; those backends always honoured `cwd`. A project with no folder or repository path shows an error and starts nothing, instead of opening a session in the default place under a success notice.
- `tests/live-backend.test.mjs` exercises every one of these against the real gateway handlers in a throwaway `HERMES_HOME` (`tests/live/`). It skips, with a reason, when no Hermes checkout with a working Python is found; set `HERMES_AGENT_DIR` / `HERMES_AGENT_PYTHON` to point at one. Mocked tests cannot catch this class of bug; keep adding a live test for any new backend call.

## Persistence & host boundaries (v0.8.1)
- Navigator state (tags, pins, colours, unread) is stored only in `ctx.storage`, keyed per profile route. No raw `localStorage` writes and no synthetic `StorageEvent`s. The single remaining `localStorage` access is a one-time read-and-delete that imports tags saved by pre-0.8.1 builds.
- Real sidebar pin/colour changes go through `host.sessions.pin` / `host.sessions.setColor`, only when the route is the profile Desktop is showing. Unread has no public verb, so it stays Navigator-only.
- Clipboard goes through `ctx.os.writeClipboard`, with `navigator.clipboard` as the fallback. Never `window.hermesDesktop.*`.

## Performance notes (v0.8.2)
- Rows ask for pins, colours, unread marks and tags on every render. `ctx.storage` parses JSON on every `get`, so reads go through a read-through cache (`withReadCache`) and parsed tag maps are cached per route (`tagsMapFor`, treat as read-only; `readSessionTagsMap` returns a private copy). Writes update the cache; a `storage` event from another window drops it. This took a 500-row Timeline with 400 tagged sessions from about 6 s of render work to about 15 ms.
- Rename / delete / tag dialogs mount only while open. The Timeline and expanded projects mount `ROW_PAGE_SIZE` (100) rows with a *Show more* button.
- The Timeline's project list (Move menu) uses `projects.tree` with `preview_limit: 1` under its own query key (`projects-list`), never the Projects view's `projects-tree` entry.
- The full-page route has its own Close button (history back, else home). The docked pane relies on the app's pane chrome.

## Performance notes (v0.9.1): remote Desktop
- On a Desktop connected to a remote Hermes (VDS, home server), the slow part was not the backend or the rows: `host.profileRoutes()` refetches `/api/profiles` and makes Electron enumerate every saved connection (slowest one wins), and `requestForRoute` re-ran it before any read once its route cache was older than 5 s. The Timeline is usually opened later than that, so it paid the whole lookup before `session.list`, as did every 15 s refetch.
- Reads use the cached route catalog at once and never wait for a roster lookup. The catalog is re-checked in the background at most every `ROUTE_CACHE_TTL_MS` (5 s), one lookup at a time, which keeps the old freshness without the wait. If the re-check finds the route removed or replaced (same connection, different backend profile), the route's Navigator queries are invalidated and the next read fails with "no longer available" instead of showing another backend's sessions. `ROUTE_CATALOG_TTL_MS` (5 min) is only a hard ceiling after which a read blocks on a fresh lookup.
- Navigator open, the Refresh button and every action (`mutateForRoute`, `withStoredSession`, bulk, open) still resolve the route fresh before acting.
- A failed read is never re-sent (a write cannot run twice). It waits for the lookup already in flight, or uses the catalog (at most 5 s old), and reports "no longer available" only if the route is really gone; otherwise its own error stands. Concurrent failures and React Query retries share one lookup, so an outage does not set off a lookup storm.
- The Navigator prefetches the Timeline's session list (`prefetchTimeline`, same definition as the Timeline via `sessionListQuery`) when a profile is selected, so switching to Timeline shows rows at once. The prefetch is one fetch and adds no poll.
- Measured backend cost on a real store: `session.list` 8-43 ms, `projects.tree` 17-112 ms, `profiles.list` 18-546 ms. The plugin-side harness (fake host, 400 ms roster stand-in) went from 461 ms to 60 ms for a Timeline click, with the roster lookup moved off the critical path. Not yet timed in the live app.

## Theme and styling
- The app's stylesheet is built from the app's own source, so a utility class that only this plugin uses may produce no CSS. Colours that matter are set inline from theme variables. The active segment of the Projects / Timeline tabs and the profile chips (`segmentProps`) uses `--ui-control-active-background` (fallback `--chrome-action-hover`) with `--ui-text-primary`, like the sidebar's active row. The old accent fill with the inherited text colour gave about 3:1 contrast on the default light theme and 2.5:1 on a dark one; the new pair is about 12:1 (computed from Desktop's token formulas, not measured on screen). A ticked `SelectBox` wears the same tint with an accent tick. Surfaces that name `--ui-bg-subtle` (the tab track, the bulk toolbar, the WebUI-style project card, the search input) have no fill in this Desktop, which defines no such token; they are left as they are.

## Registration surfaces
- Left-rail pane (`navigator-pane`), full page route `/navigator`, sidebar nav item, and command-palette action *Sidebar Navigator: Open All Projects & Sessions*.

## Tests
- Run from repo root: `node --loader ./tests/loader.mjs --test tests/*.test.mjs` (165 tests: 152 against stubbed Desktop objects, 13 against the real Hermes gateway). The stubs record every hook call (`tests/hook-counter.mjs`), so a component that calls a hook conditionally (`SessionRow` once did) fails `tests/session-row-hooks.test.mjs`.

## Catalog pin
- Authoritative pin lives upstream in `NousResearch/hermes-agent/plugin-catalog/ha-sidebar-navigator.yaml`. `plugin-catalog/ha-sidebar-navigator.yaml` here is a local reference copy and may lag the upstream pin.
