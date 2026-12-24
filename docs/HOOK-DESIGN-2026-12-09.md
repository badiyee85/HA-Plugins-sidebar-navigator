# DESIGN: `sessionList.filter` contribution (Desktop plugin SDK)

Status: PREPARED, awaiting plan-gate review. No code written. Base: NousResearch/hermes-agent `origin/main` (checkout at ~/projects/hermes-agent-upstream). Tracking issue (posted): #166455. Lane: badiyee85. Nothing is pushed, and the PR is held until a maintainer reacts on #166455 (see Push policy).

## Goal
Let a Desktop plugin narrow the OFFICIAL sidebar session list, in both shells, without core keeping any plugin state. Same registry pattern as `sessionRow.*` (PR #120916).

## Public contract (new file `apps/desktop/src/lib/session-list-filter.ts`, mirrors `lib/session-row-slots.ts`)
```ts
export const SESSION_LIST_AREAS = { filter: 'sessionList.filter' } as const
export interface SessionListFilterProps { sessionId: string }          // durable id = sessionPinId(row)
export interface SessionListFilterContribution { matches: (props: SessionListFilterProps) => boolean }
```
Re-export both from `apps/desktop/src/sdk/index.ts` next to `SESSION_ROW_AREAS` (line ~1855).

## Core logic (new file `apps/desktop/src/store/session-list-filter.ts`)
- `$sessionListPluginFilters`: nanostores atom of the current `matches` functions, kept in step with `registry.getArea(SESSION_LIST_AREAS.filter)` via `registry.subscribeArea` (lazy: subscribe in `onMount`). Empty array = feature off.
- `sessionPassesPluginFilters(row, ctx, matchers)`, a PURE function:
  - returns `true` when `matchers` is empty (zero cost path);
  - returns `true` (EXEMPT, never hidden) when ANY of: `row.provisional`; `ctx.activeId` equals the row's `sessionPinId` or live id; `hasLiveTurn(ctx.dot)` (working, background, delegating, stalled, needs-input); `ctx.pinned`;
  - otherwise AND over all matchers. Each call is wrapped in try/catch: a throw counts as a match. Only an explicit `false` hides a row (a non-boolean result is a match).
- Plugin filter is NOT folded into `$sidebarFiltersActive` / `hasPortalSessionFilter` / `statusOrArchivedFiltering`. Those drive the "filters on" UI and the Clear control, which cannot clear a plugin filter. A plugin that wants UI draws its own.

## Wiring (two shells, one helper)
Classic, `app/chat/sidebar/index.tsx`:
- read `useStore($sessionListPluginFilters)`;
- `filtersNarrow = ... || pluginFilters.length > 0`;
- `sessionMatchesFilters` ends with `&& sessionPassesPluginFilters(session, { activeId: activeSidebarSessionId, dot: dotStates[session.id], pinned: pinnedSessionIds.has(sessionPinId(session)) }, pluginFilters)`; add to the `useCallback` deps.
Redesign:
- `portal/portal-session-filter.ts`: `filterPortalSessions(rows, statusFilter, dotStates, hideMessaging, plugin?)` gets an optional 5th argument `{ matchers, activeId }`. When absent, behaviour is byte-identical to today.
- `use-agent-sidebar.ts` line ~287 (resting list `rows`): pass `{ matchers, activeId }` from the hook (`activeSessionId` = `$focusedStoredSessionId`, already in scope).
- `use-agent-sidebar.ts` line ~322 (Pinned list `pinnedBase`): pass NOTHING. Pins stay visible by construction.
- `portal-sidebar.tsx` line ~226 (`projectSessionFilter`, per-project rows): pass the same argument.
Not covered on purpose: cron list, messaging list, search ranking, the Archived view's own set (parity with how the status filter behaves; to be confirmed in tests).

## Tests (vitest `--project ui`)
1. Pure helper: empty matchers; one false; two matchers AND; throw => shown; non-boolean => shown; each exemption (provisional, active by pin id and by live id, live turn for each live state, pinned); durable id is what the matcher receives (row with `_lineage_root_id`).
2. Registry: register => atom non-empty; disposer => empty; two plugins both applied; area change does not re-render another area (existing registry tests are the model).
3. Classic integration (`chat-sidebar.integration.test.tsx` pattern): hide one row => absent; dispose => back; pinned and active and working rows stay.
4. Redesign integration (portal sidebar test pattern): same assertions; Pinned list unchanged by a filter.
5. Differential proof: revert `index.tsx` wiring only => test 3 fails; revert portal wiring only => test 4 fails; revert the helper's exemption block => the exemption tests fail. Record the three outcomes.
6. End-to-end trace: a real `ctx.register` call (SDK path, not a direct registry call) to a hidden row, in the real built app on both shells if the harness allows; otherwise state exactly what was not run.

## Docs
`website/docs/developer-guide/desktop-plugin-sdk.md`: one row in the contribution-area table and one short subsection beside "Session rows", including the exemption rules and the AND rule. No i18n strings (no user-facing text).

## Size
About 3 new files (2 source, 1 test group) and 5 edited files plus docs; target under 300 lines of source diff and about 300 of tests.

## Push policy (the owner, 2026-12-09)
Pre-build to a push-ready local branch. Push as badiyee85 only on a trigger (a maintainer reaction on #166455, or a rival PR appearing); hold if a maintainer says no or asks for another shape. The owner confirms the trigger wording before the first push.

## My own doubts (attack these)
D1. Exempting `pinned` inside the classic helper and passing nothing for the portal pinned list: is that really the same behaviour in both shells (classic pins come from `visibleSessions`, portal pins from `pinnedBase`)?
D2. `hasLiveTurn(dot)` for the classic helper uses `dotStates[session.id]` (live id). Is the live id always the key, or can a compressed lineage hide a working chat?
D3. Durable ids can collide across gateways/connections (`sessionRowKey` is composite, `sessionPinId` is not). The row slots have the same limit. Accept and document, or pass a composite id?
D4. Matchers run per row on every recompute. Is an O(rows x plugins) pass on each store tick acceptable on a 2,000-row list?
D5. Registry identity: does `registry.getArea` return a stable array reference when nothing changed? If not, `$sessionListPluginFilters` would re-emit and thrash `useMemo`.
D6. A plugin that hides a chat the user is searching for: parity with the status filter says "applies in search". Is that the right call for a plugin filter?
D7. Suppression gate: this adds a hide on a UI list path. Is there any way a plugin silences something the user needs (needs-input on a non-live id, an error row, a draft)?
D8. Is the redesign's `filterPortalSessions` 5th-argument change a source-compatible edit for every caller and test?

---

# v2 (reopened after plan-gate review 1: verdict FAIL, 4 HIGH, 7 MEDIUM, 1 LOW; Opus 5.5 fresh context, 2026-12-09)

Plan-freeze applied: STOP, record evidence, reopen the plan, adversarial re-review, then resume. v1 above is kept for history. Where v1 and v2 differ, v2 wins.

## Evidence I verified myself in the source (not taken on trust)
- Code-health ratchet is BLOCKING (`scripts/code_health/config.py`: ENFORCEMENT "blocking", CC 20, FUNC_LINES 300, FILE_LINES 2000). `app/chat/sidebar/index.tsx` is 1984/2000 lines and `sdk/index.ts` is 1992/2000. `ChatSidebar` is already over its caps (reviewer: cc 104, 867 lines), and a unit over its cap may only get smaller.
- The sidebar already reads contributions with `useContributions(SIDEBAR_NAV_PREFS_AREA)` (index.tsx line 376) and merges them in a pure function: this is the precedent for v2.
- Root `AGENTS.md` line 43: "Rejected even when well-built: hooks with no concrete consumer". `apps/desktop/AGENTS.md` line 106: design a shared contract only once more than one real consumer proves it.
- `.test.ts` files run in the `ui-node` vitest project; `.test.tsx` in the jsdom project. Run both (`pnpm test:ui`).

## Changes (finding -> fix)
F2 (HIGH, stale list): the contract becomes DECLARATIVE data, not a function. `SessionListFilterContribution = { include?: readonly string[]; exclude?: readonly string[] }` (durable ids). Row hidden when some contribution has `include` and the row is not in it, or the row is in any `exclude`. A plugin changes its filter by registering again (same as `sidebarNav.prefs`). No plugin code runs in the hot path, so no try/catch and no throw case. Cost: a Set lookup per row.
F9 (MEDIUM, no atom): drop `$sessionListPluginFilters` and the `onMount` subscription. Each shell calls `useContributions(SESSION_LIST_AREAS.filter)` and a pure `compileSessionListFilter(contributions)` returns `undefined` when there are none. `registry.getArea` returns the same reference until a mutation (reviewer D5, to re-verify).
F1 (HIGH, caps): the new read lives in a NEW hook file; `ChatSidebar` gains one call line and LOSES more: the existing `sessionMatchesFilters` `useCallback` (about 30 lines, several branches) moves into that hook file. Net effect on `ChatSidebar` is negative, as the ratchet requires. `sdk/index.ts` gets one re-export line and at most 6 lines in total (1992 -> under 2000).
F3 (HIGH, scope): ONE scope table, same in both shells. The plugin filter applies ONLY to the resting, non-search, non-archived main chat list and the per-project and per-agent lanes built from it. It does NOT apply to: search results, the Archived view, the Pinned list, cron rows, messaging rows (classic messaging lists and portal messaging-source rows are exempt, so both shells match).
F4 (HIGH, portal guards): `projectSessionFilter` (portal-sidebar.tsx lines 222-224) and `filterPortalSessions` (lines 50-52) return early when there is no status or messaging filter, which would make the plugin argument a no-op. Change both guards to include the plugin argument. Project and agent counts: when a plugin filter is active, counts use the filtered rows (read `portal-projects.ts` lines 1266-1278 and decide in the plan; test it).
F5 (MEDIUM, pins): exempt a row when `row.pinned` is true OR the pinned-id collection contains its `sessionPinId` or live id. `$pinnedSessionIds` is not a Set; do not call `.has` on it (build a Set once, memoized).
F7 (MEDIUM, one exemption helper): `sessionExemptFromPluginFilter(row, { focusedId, dot })` used by BOTH shells. It uses `sessionMatchesStoredId(row, focusedId)` (covers `_lineage_ids`), the portal's `effectiveDotState` logic (the `is_active` fallback, exported and reused), and a guard for an undefined dot. Classic's `activeSidebarSessionId` is null outside the chat view: accepted and documented.
F10 (MEDIUM, attention): exempt buckets are working, needs-input, unread and draft. There is no error dot state, so a failed turn cannot be singled out. Documented.
F6 (MEDIUM, empty state): a separate `pluginFilterActive` gate (NOT `filtersNarrow`). When a plugin hides every row, show the existing `noFilterMatches` copy. No new i18n strings.
F8 (MEDIUM, zero cost): callers receive `plugin = compiled ? { compiled, focusedId } : undefined`, memoized so that with no plugin the value is a stable `undefined` and `focusedId` never becomes a dependency of the list memos.
F11 (MEDIUM, consumer): the PR body must name and link a CONCRETE consumer plugin. THIS IS AN OPEN DECISION FOR THE OWNER (see below). Without one the PR meets the repo's stated rejection rule.
F12 (LOW): add one row to the two-shells table in `desktop-plugin-sdk.md` (lines about 98-112) plus the subsection. Drop the registry re-render test (a change-detector test). Pure helper tests are `.test.ts` (ui-node); sidebar integration tests are `.test.tsx` (jsdom).

## Doubt answers adopted
D3: accept and document: durable id only; `connectionId` and `profile` can be added to the props later without a breaking change. D5: `getArea` is referentially stable between mutations; no atom. D6: not applied in search, in either shell. D4: negligible with Sets.

## Revised size
About 150 to 220 source lines (including the extraction that pays for the ratchet) and 350 to 450 test lines. Files: new `lib/session-list-filter.ts`, new `app/chat/sidebar/use-session-list-filter.ts` (hook, compile, exemption helper), edits to `index.tsx`, `use-agent-sidebar.ts`, `portal/portal-session-filter.ts`, `portal/portal-sidebar.tsx`, `sdk/index.ts`, docs, plus tests.

## Consequence for the posted issue #166455
The issue describes a `matches` FUNCTION. v2 changes the contract to declarative `include`/`exclude`. Post a short follow-up comment on #166455 stating the change and why (staleness, no plugin code in the hot path), so the issue and the PR agree. Needs the owner's approval.

## OPEN DECISION: a concrete consumer (AGENTS.md line 43)
DECIDED (the owner, 2026-12-09): "We redesign. Ask Nous first." = v2 (declarative include/exclude) is the design, and option (b): ask the maintainers on #166455 before building a consumer plugin or opening a PR. Follow-up comment drafted at ~/.hermes/cache/scratch/hook-followup-draft.md (NOT posted; the owner approves the text first; adjust it if plan-gate review 2, deleg_2fc8de3f, changes the contract). No PR and no consumer plugin until a maintainer answers. Options were: (a) build a small tags-only plugin as the consumer; (b) ask first; (c) drop.

---

# Plan-gate review 2 (Opus 5.5 fresh context, 2026-12-09): FAIL, 4 HIGH, 6 MEDIUM, 2 LOW. Contract held; COST and SCOPE failed.

PLAN IS FROZEN AT v2 + THESE NOTES. A v3 plan, a third review and any code happen ONLY if Nous answers "go" on #166455. Reason: the findings show the real cost is far above the first estimate, and the area is the most churned in the repo; do not spend more on a plan Nous may decline.

What survived: the declarative `include`/`exclude` contract; AND (intersection) across plugins is sound and monotone; `registry.getArea` is referentially stable (no atom needed); exporting `effectiveDotState` is safe.

What failed, and the v3 requirements if we go:
1. (HIGH) Ratchet: moving `sessionMatchesFilters` out of ChatSidebar gives about -19 own lines and 0 CC credit (it is already its own unit, cc 9). ChatSidebar is cc 104, so every new operator fails. Also move `filtersNarrow` (about -4 CC) and the `visibleSessions` decision into the hook, and count operators per unit before and after. `PortalSidebar.sections` is cc 20 with no room; `PortalSidebar.sections.<anon>#4` is cc 19 (room for one). Run `scripts/check` on the branch. (The reviewer ran `ts_units.mjs` with the cached TypeScript; I have not re-run it.)
2. (HIGH) Scope: v2 wiring points would apply the filter in search and in the Archived view (classic `visibleSessions` feeds Archived, search merge, pins and lanes; the portal `rows` memo is shared by search, archived and resting). Apply at the resting-list stage only: classic at `unpinnedAgentSessions` and `isHiddenFromProjects`, gated on `!showArchived && !trimmedQuery` (then no pin exemption is needed in classic); portal gated on `!isSearching && !showArchived` in `rows` and `projectSessionFilter`.
3. (HIGH) Counts: more places than planned: `portal-projects.ts` (about lines 1266-1278 and 1396-1421), `portal-agent-groups.tsx` (`chatCountOf` about line 602, `projectCount`, `machineKeys`), classic "Show all N". Add a SEPARATE `narrowed` flag (folding into `filtering` makes a "Reset filters" button that cannot clear a plugin filter). Count only loaded matches when a plugin filter is active.
4. (HIGH) Consumer: `apps/desktop/AGENTS.md` lines 104-107 want MORE THAN ONE real consumer. Acceptable evidence per precedent 585e296db5 (cited wishlist #116305 and named the catalogue plugins it unblocks): two catalogue plugins with public adopting branches, or a written maintainer approval on #166455.
5. (MEDIUM) Empty state: classic `hasSessionArea({loading: ... || filtersActive})` (about line 1427) removes the whole session area when every row is hidden, so the `noFilterMatches` copy never shows, and that copy names a filter the user cannot see. Fold the plugin flag into `hasSessionArea`; accept the copy or add one string to all locales and types.ts.
6. (MEDIUM) Conventions: add `contract-probe.integration.test.tsx` + `__fixtures__/contract-probe/plugin.js` entry (inert `exclude`), the "Area constants" table row in the SDK doc (about line 2649), `sdk/index.test.ts`, and export through `sdk/areas.ts` (adds 0 lines to `sdk/index.ts`).
7. (MEDIUM) Contract rules to document: `registry.put()` replaces by id and the old disposer removes by id, so "register again, then dispose the old one" deletes the NEW filter (keep one id; re-register; never call the old disposer); define `include: []` (hides everything except exempt rows); clean ids like `cleanIds`; the filter narrows LOADED rows only.
8. (MEDIUM) Exemptions: use `$focusedStoredSessionId` in both shells; put the helper outside `portal/`. Every bucket except idle is exempt, so many unread rows can make an `include` view leak, and portal messaging-source rows always show. Document, or drop the unread exemption and add an indicator.
9. (MEDIUM) Paging: classic `onLoadMoreRecents` can fetch up to 6 pages per click when most rows are hidden; portal `agentHasMore` can stay true with nothing new to show. Document and test the classic loop limit.
10. (MEDIUM) Tests: add NEGATIVE-scope tests (a hidden row still appears in search, Archived, Pinned, cron, messaging, in both shells). Harnesses: `chat-sidebar.integration.test.tsx`, `simplified-agent-sidebar.test.tsx`, `portal-sidebar-search.test.tsx`, `portal-filter-menu.test.tsx`, `store/portal-projects-paging.test.ts`, a pure `.test.ts` like `sidebar-nav.test.ts`, and the contract probe.
11. (LOW) Memoize `compile` on contributions only; build the pin Set and read `focusedId` only when a compiled filter exists.
12. (LOW) PR template needs `just test` and `just check`; the posted issue still describes a `matches` function, so the follow-up comment must be posted.

HONEST SIZE after review 2: about a dozen files (not six), source about 200 to 300 lines plus the ratchet offsets, tests 450+, in code that Nous staff change daily. Combined with our 0-of-10 upstream merge record, do NOT start code before a maintainer says go.
Options: (a) build a small tags-only plugin (session tags plus a tag filter, ported from the retired Navigator) as the consumer; it also fills the gap left by the idle tags PRs; (b) ask the maintainers on #166455 whether they accept the hook without an in-tree consumer, and wait; (c) drop the hook. Recommendation pending the owner.

