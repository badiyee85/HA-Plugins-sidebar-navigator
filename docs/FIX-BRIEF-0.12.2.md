# Fix Brief: 0.12.2, seven faults in the public Sidebar Navigator 0.12.1

Written before the code. Baseline: commit 885915c. Its plugin file is the same as the catalogue pin 08033e6 (0.12.1).

## Observable
A person who uses Hermes Desktop with Sidebar Navigator 0.12.1 sees these faults:

| No. | What the person does | What the person sees |
|---|---|---|
| F1 | Archive on a row, or bulk Archive | "Session archived", but the chat is in neither the recent list nor the archived list |
| F2 | Bulk Move or Archive with a running chat in the selection | The running chat is changed. The README says that it is skipped |
| F4 | "New session (choose location)" on a chat of machine B while machine A is selected | The dialog offers folders of machine A, and the session starts on machine B |
| F5 | Tags a chat when Desktop storage is full, or starts 0.12.1 with tags from before 0.8.1 | A success message, and no tags after a restart. The import also deletes the old copy |
| F6 | Opens a chat while Navigator exports or renames it | The open window gets "session not found" |
| F9 | Deletes a chat, then looks at All agents | The chat stays in the list until a refresh |
| F7, F11 | Uses the GitHub install command, or reads the catalogue copy | "unrecognized arguments: --subdir"; the copy names the commit of 0.12.0 |

Artefact: the named tests in the Proof plan fail on 885915c with these outputs. The stub tests are a cheap lower layer. The acceptance tests run the plugin against the real Hermes gateway handlers and the real Desktop modules.

## Baseline intent
Source: `git log -S` on this repository.

- F1: commit 78e93c1 (0.4.0) added `session.set_hidden` for the row, and commit a0afaaf (0.8.0) used it again for bulk Archive. In Hermes, `hidden` is a different flag: a chat that only its owner opens, for example a bot chat. No document asks for it. Bug.
- F2: commit a0afaaf intended the skip and has a test for it. The test uses a stored id as the key, but Desktop keys `busyBySession` by runtime id. `PROJECT.md` records the mismatch since 0.10.2, not the effect. Bug.
- F4: commit 148d9dd (0.7.0) passed the row's route to the dialog, but left the project query on the selected route. Bug.
- F5: commit 3f957dc (0.8.1) moved tags to `ctx.storage`. The Desktop storage write catches the quota error and returns nothing. Bug.
- F6: commit 95ac13f resumes a stored chat and closes it again on purpose, so that no runtime stays behind. The purpose is correct. The missing part is a check that the runtime is still ours. Bug.
- F9: commit 44ee8e9 (0.10.0) added the list, but not to `invalidateRoute`. Bug.
- F7: commit 5a456a5 wrote `--subdir`, which the Hermes parser does not have. Bug.
- F11: a file cannot hold its own commit hash, so the copy names the commit before it. The later docs commits did not move it to the upstream pin. Stale document.

## Case set
| Case | Axis | Handled | Test |
|---|---|---|---|
| A1 row Archive, chat not open | callers | yes | archive, live-backend |
| A2 bulk Archive | callers | yes | archive, bulk-selection, live-backend |
| A3 Archive of an open, idle chat: archived, and stays open | states | yes | archive |
| A4 older Hermes without `session.archive`: an error shows, the chat stays visible | versions | yes | archive |
| A5 canonical backend, chat not resumed in this window: resumed after the refusal | backends | yes | live-backend (real Desktop protocol module) |
| A6 canonical backend, chat live on the backend but never resumed here: resumed after the refusal | backends | yes | live-backend |
| A7 canonical backend, chat opened here before and changed elsewhere since (old revision): resumed after the refusal | backends | yes | archive, live-backend |
| A8 Archive does not mark the chat ended (not open, open, pinned) | states | yes | live-backend |
| A9 any other refusal: shown, no resume | failed state | yes | archive |
| B1 bulk Move, Archive and Delete with a `working`, `waiting` or `starting` chat | states | yes | bulk-running, live-backend |
| B2 the same on a legacy, a local and a remote route | routes | yes | bulk-running |
| B3 the running list cannot be read, or has no list in it: nothing is sent, the selection stays | failed state | yes | bulk-running |
| B4 a chat starts a turn after the check, during the batch | concurrent state | no (one read for each batch; small window) | none |
| B5 row Move or row Archive of a running chat | callers | no (0.12.1 has no such promise for one row; the person chose that chat) | none |
| C1 dialog from a row of another machine, or with no selected route | routes | yes | where-route |
| C2 dialog from the header or the background | callers | yes (unchanged: same route) | where-route |
| D1 bulk tag, tag dialog, colour, saved view with full storage: an error shows, no success message | failed state, callers | yes | storage-full |
| D2 pin and unread with full storage | callers | yes (their callers already show an error) | storage-full |
| D3 old-tag import with full storage: tags show, the old copy stays, a later start tries again | legacy shape | yes | storage-full, live-backend (real Desktop storage module) |
| D4 import with free space | legacy shape | yes (unchanged) | plugin-storage |
| D5 malformed old copy | malformed shape | yes (unchanged: ignored and kept) | storage-full |
| E1 another client opens the chat during an export or rename | concurrent state | yes | borrowed-runtime, live-backend |
| E2 nobody opens it: closed again, so that a later Delete works | states | yes (unchanged) | live-backend |
| E3 another client opens it between the last check and the close | concurrent state | no (one round trip; the gateway has no conditional close) | none |
| E4 canonical backend, a chat that is live elsewhere is resumed after a refusal: not closed | backends | yes | borrowed-runtime |
| G1 single and bulk Delete, Archive, Move, Rename refresh All agents | callers | yes | all-recent-refresh |
| H1 README command and the catalogue copy | documents | yes | live-backend, docs-in-sync |

Mined from: the last 20 fix commits on `plugin.js`, a grep of every caller of `withStoredSession`, `pluginStorage.set`, `invalidateRoute` and `openWhereDialog`, and the gateway sources of the public releases 0.21.1, 0.21.2, 0.21.4 and the current code.

## Candidates
1. Documents only: write the limits in the README. Fails A1, A2, B1, C1, D1, D3, E1, G1.
2. Chosen: scoped changes at the present seams.
   - F1: `session.archive` with the stored id, for the row and the bulk action. Never `session.set_hidden`. Changed after the release review: the first form resumed and closed each chat, and the close marked it ended. `withStoredSession` is now only the answer to a refusal that needs a new revision (A5, A6, A7).
   - F2: one fresh `session.active_list` for each batch. A status other than `idle` is running. A failed read stops the batch.
   - F4: one route for the query, its key and the dialog.
   - F5: `withReadCache.set` reads the value back and throws. The import deletes the old copy only after that.
   - F6: before the close, read `session.active_list`. A new runtime has `last_active` equal to `started_at`, and each resume by a client moves `last_active`. Close only if they are equal.
   - F9: add the All agents key to `invalidateRoute`.
3. For F6, never close. It is smaller and has no E3 window, but it fails E2: the gateway removes only runtimes of a closed connection, so an exported chat stays live and Delete answers "cannot delete an active session".
4. A new module that owns runtimes, storage and routes. Cost: a refactor of most of the file in maintenance mode. No case needs it.

## Declared changes
Must change: A1, A2, A3 (`session.archive`, in the archived list), A4 (error), A5, A6, A7 (archived), A8 (not ended), A9 (error), B1, B2 (skipped), B3 (nothing sent, error), C1 (folders of the row's machine), D1, D2, D3 (error, old copy kept), E1 (not closed), G1 (All agents refreshed), H1.
Must not change: C2, D4, D5, E2, the order of a batch, the Delete confirmation, the poll, and every stored key.

## World claims
| Claim | Source | Status |
|---|---|---|
| `session.archive` accepts a live runtime id and a stored id | Hermes `tui_gateway/methods_session.py`, commit a6a705983d | EVIDENCED (live test) |
| A close by a client marks the chat ended (`tui_close`), and an archive does not | `tui_gateway/session_lifecycle.py`, the same commit | EVIDENCED (live test) |
| The canonical backend answers an old revision with `revision_conflict` and changes nothing | `gateway/session_controls.py`, `apps/desktop/src/api/canonical-protocol.ts`, the same commit | EVIDENCED (backend: source only; Desktop module run in a test) |
| 0.21.1, 0.21.3 and 0.21.4 have `session.active_list` and no `session.archive`; 0.21.5 has no `session.archive`; 0.21.6 is the first release that has it | public release tags v2026.9.7, v2026.9.14, v2026.9.21, v2026.9.24, v0.21.6, read 2026-12-23 | EVIDENCED (source only) |
| Desktop refuses an edit of a canonical chat that this window never resumed | `apps/desktop/src/api/canonical-protocol.ts`, the same commit | EVIDENCED (module run in a test) |
| A new runtime record has equal `created_at` and `last_active` | the gateway sources of 0.21.1 to the current code | EVIDENCED (live test on the current code) |

## Owner question
Not needed because no order of authority, scope or owner code changes. Each fix restores behaviour that the README already promises.

## Proof plan
- Red tests: the new tests run on 885915c first and must fail on the named fault, then pass on the branch.
- Baseline diff: the same test files run on an export of 885915c and on the branch; the two result lists are compared.
- Revert check: each fix is removed one at a time, and a named test must fail.
- End-to-end trace from a real caller: the row menu item or the bulk button, to the real gateway store.
- Not tested: a live Desktop window, a real canonical gateway process, macOS and Windows.

## Result (2026-12-23)
Added after the code. Hermes source used: commit a6a705983d.

- On 885915c, 18 of the 23 tests in the six new files fail, each on its named fault. The other 5 are controls: B1 (open but idle), C2, D3 (second case), D5 and E2. In `live-backend`, 7 of 26 fail. In `docs-in-sync`, 1 of 5 fails.
- On the branch, all of them pass. Each of 15 single breaks of the fixes makes a named test fail.
- Found during the tests: the gateway reports a chat as `starting` for a short time after a normal open (2.4 seconds measured). A bulk action then skips it, and it stays selected. The live delete test opens its chat without an agent, so that it does not depend on this time.
- The choice against candidate 3 is measured: with the runtime left open, the real gateway answers the Delete with "cannot delete an active session".
