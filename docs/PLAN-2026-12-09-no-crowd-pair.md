# Plan: the two no-crowd pieces (Prepared, not started in code)

Status: PREPARED. Badi approved "gun for the no-crowd ones" on 2026-12-09. Nothing is posted upstream.
Workspace: ~/projects/hermes-agent-upstream (separate clone; never edit ~/.hermes/hermes-agent, the live install).

## Mission
1. PIECE A (core, Nous repo): a Desktop SDK contribution area that lets a plugin filter the official sidebar session list. Small, additive, opt-in.
2. PIECE B (our plugin repo): rebuild Navigator narrowly as a project-heavy navigator ("find the right project, start a chat there fast") on official SDK slots only.

## Map (Observed 2026-12-09, v1.0.0 = 2e0157dd93)
- CORRECTION (after reading the forked session, 2026-12-09): the line "no issue or PR for tags" in earlier chat was WRONG. Tags are requested (#69514 closed COMPLETED 2026-11-28, cause not found; #82760, #87272, #44140, #107115, #66565, #100285) and a tags PR exists: #117168 (fmonera, +1625/-122, 51 files, 0 comments, idle since 2026-09-20). Tags in core are therefore a neglected request with a stale giant PR, not an empty lane. Saved views: none found (weak evidence).
- Official sidebar has no tags, saved views or plugin filter hook. Searches for a filter hook found 0 issues and 0 PRs. Related open SDK asks to check for overlap: #164083, #157576, #157577, #152528, and PR #118804 (expose All-profiles mode to plugins, open since 2026-09-22).
- All-profiles toggle: exists in the classic filter menu; not found in the redesigned sidebar code (unverified in the app). All-profiles has many open bugs (#156931, #156182, #149405, #146912), so it is NOT a no-crowd target.
- Piece B must ship under a NEW plugin name. The old ha-sidebar-navigator entry is being delisted (Teknium confirmed 2026-12-08, "yep that'll do too"); the delist PR is prepared, not opened, and goes out as badiyee85.
- Precedent: PR #120916 (teknium1, salvage of #116399) added SESSION_ROW_AREAS + host.sessions. +415/-3 across 8 files (slot component, row wiring, lib, sdk index + test, sdk/sessions.ts, row test, docs). Tracking issue: #116305 (maintainer SDK wishlist, closed).
- Related open SDK requests: #164083 (export SessionRow), #152528 (read-only session status by id). Check for overlap before the issue text is written.
- Crowded, do NOT touch: pin/unpin sync (5 issues, 6 open PRs: #161348, #163736, #147934, #157460, #74444, #78281), bulk select (#162102), agent-chip layout (ghgoodreau, #166335), edge-hover (#132491).
- Own base rate (hermes-upstream-contribution/references/contribution-credit-patterns.md): 0 of 10 merged, 9 of 10 desktop. Desktop is the most crowded, least-salvaged lane. Credit arrives as a salvage comment and an author line, median 15 to 30 days later. Fork PRs get no CI until a maintainer approves it.

## Rules
- A1 RESULT (2026-12-09, Observed in ~/projects/hermes-agent-upstream at origin/main adfadc121a, sparse checkout of apps/desktop/src + SDK docs): the classic sidebar already narrows rows through ONE predicate, `sessionMatchesFilters` in apps/desktop/src/app/chat/sidebar/index.tsx (about lines 536-570), applied in `visibleSessions` (about line 581) only when `filtersNarrow` is true. Its own comment says the flat list and the project lanes narrow by the same rule. Natural hook seam: AND a registered plugin predicate into that function. Zero cost when no plugin registers (same gate as `filtersNarrow`).
- A1 ANSWERED (2026-12-09, Observed in source, not yet in the running app): the two sidebars filter SEPARATELY. Classic: `sessionMatchesFilters` (index.tsx). Redesign: `filterPortalSessions` in `portal/portal-session-filter.ts`, called from `use-agent-sidebar.ts` (2 sites) and `portal-sidebar.tsx` (1 site); it supports only status + hide-messaging + archived. `surfaces.tsx` picks the sidebar with `usePortalShell()`. A hook must therefore be one shared helper called from both, or it half-works. Registry gives `registry.getArea(area)` and `registry.subscribeArea(area, cb)` (non-React, per-area), so the helper can read plugin filters outside React. Contribution (not an imperative host verb) is the house pattern: `store/sidebar-nav.ts` explains why. Draft issue text: ~/.hermes/cache/scratch/hook-issue-draft.md (not posted).
- A1 OPEN QUESTIONS for the plan gate: (1) [ANSWERED above]. (2) Pinned rows are built from `visibleSessions` (about line 616), so any filter already narrows pins: decide whether a plugin filter may hide pinned rows (default: no, pins stay). (3) Suppression gate: never hide the active session, a session with a live turn, or one awaiting input; a throwing predicate fails open. (4) Overlap check done: SDK asks #164083, #157576, #157577, #152528 are row-decoration or status asks, not list filtering; PR #118804 exposes All-profiles mode (adjacent, not the same). None of them has a maintainer reply: outside SDK asks sit unanswered, so expect silence unless a maintainer picks the PR up.
- Workspace verified: clone is a real work tree, origin/HEAD adfadc121a (2026-12-08), tag v1.0.0 = 2e0157dd93 matches the live install.
- Additive and opt-in: zero cost and zero behaviour change when no plugin registers. Same promise the row slots make.
- One concern per PR, one clean commit on current main, noreply author, `feat(desktop):` title, tests, docs in desktop-plugin-sdk.md, i18n only if user-facing text is added (it should not be).
- Existing-mechanisms-first: extend the contribution registry and the existing sidebar filter pipeline (store/layout.ts, filter-menu). No new store pattern.
- Suppression gate: a filter hides rows. It must never hide the active session, a session with a live turn, or a session awaiting input, and a thrown predicate must fail open (row stays visible).
- Plan-freeze: after the plan gate passes, code follows it. If code shows the plan is wrong: stop, record, re-review.
- Differential proof: revert the source change, keep the tests, the new tests must fail. End-to-end trace: from a plugin ctx.register call to a hidden row in the real sidebar list (windowed rows, pinned, search, project groups all honour it).
- No push, no issue, no PR, no comment upstream without Badi's word. Lane for Nous core is Badi's choice (skill default cspiritsong; his Developer-role claim points at badiyee85).

## Work graph
A1 Look: map every place the sidebar assembles rows (flat list, pinned, projects, search, windowed rows, gateway groups). Output: one list of seams.
A2 Plan: pick ONE seam (preferably the shared selector all surfaces read, like sidebar-sort's ranked-id order). Write the area, the contribution shape, fail-open rules.
A3 Gate: mechanical plan check + fresh-context Opus adversary review. Both must pass before code.
A4 Code + tests + docs. A5 Differential proof + end-to-end trace + `just check` + vitest + typecheck + lint in the real clone. A6 Adversary code review. A7 Brief to Badi: Ship it / Hold it / Explain more.
B1 (after A2): spike the project navigator on the redesigned AND classic shell, using only SDK slots. Gate: stop if upstream ships a composer project picker first (re-check main before B1 and before B-release).
Fan-out: A and B share no files. B waits on A2 only for the hook shape.

## Finish line
- A: tests pass, differential proof recorded, end-to-end trace recorded, adversary PASS, branch committed locally. Label: Verified locally, release pending.
- B: plugin runs in the real Desktop on both shells with the A branch; README claims match code; value-check table dated.

## Open decisions (Badi)
1. GitHub lane for the Nous core PR/issue (cspiritsong default vs badiyee85).
2. May Bobby post a feature issue first (CONTRIBUTING asks for a signal on larger work)? Needs a yes.
3. Does Badi use tags or saved views today? (decides whether B keeps them.)
