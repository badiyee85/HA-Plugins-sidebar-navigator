# Changelog

Dates are commit dates. Newest first. Older versions: see `git log`.

## 3.1.0 (2026-12-25)

**Each row shows what its chat does, a new zap turns approval prompts off for one chat, and a set of faults is fixed.** All features of 3.0.0 stay. The table of all features, each with its test, is `docs/FEATURES-ONE.md`.

**Read this before you use the zap:** one click turns off the approval prompts of that chat. Hermes then runs its commands without asking. There is no confirm dialog. The setting stays with the chat until you turn it off.

### Added

- **Zap (YOLO) on each chat row**, in **All agents**, **Projects** and **Timeline**. One click turns approval prompts off for that chat, and one more click turns them on again. It works for an open chat and for a closed one, on the agent that owns the chat. It never changes a whole agent. The zap needs Hermes 0.21.5 or later. On an older one it changes nothing, is disabled and says why.
- The zap has four looks: **on**, **off**, **not read** (dashed) and **off for the whole agent** (`approvals.mode: off`, disabled). It shows **off** only for 10 seconds after a click that turned YOLO off and then read the state from Hermes.
- **State sprite** at the start of a row: the chat needs you, works with subagents, only its subagents work, or works. The tooltip says the state in words.
- **Last-turn mark** when nothing happens now: the last turn was stopped, failed, or is complete while the prompt cache still has more than 50 minutes.
- **Hot-cache flame** in three sizes: more than 50 minutes left, 10 to 50, and less than 10. It takes the place of the green badge.

### Changed

- The sprite replaces the dot, the needs-you, quiet and subagent badges, `❓` and the moving border of a working chat. A row with only background work keeps its dot and border.
- The sprites and the flame have fixed colours, not theme colours. They stand still when your system asks for reduced motion.
- Navigator no longer says that a turn is silent. Hermes gives no time of the last output, so a chat that only started long ago counted as quiet. The `quiet` badge and count do not show.
- No live state shows from an answer that is more than 30 seconds old.
- When Hermes refuses a change on purpose, the message gives the reason in plain words.
- The note about older chats in the Timeline shows only when a chat can be missing.

### Fixed

- **Timeline:** on a shared (canonical) gateway the open chats, so the newest ones, were missing. Old chats were missing when a profile had many empty automatic runs. An archived chat does not come back.
- **Delete** (row and bulk) works on a shared gateway. Each one failed there.
- **Branch** and **Move** work for a chat that was compacted or reset, also from **All agents** and **Projects**.
- **Archive**, **Delete** and bulk **Move** refuse a compacted or reset chat that is at work. Archive went through before.
- **Archive** of a chat that was reset now takes it out of **All agents**, **Projects** and the **Timeline**, and it stays out.
- A compacted or reset chat shows its state and counts in each view. A Delete removes its marks under each of its ids. An action on one part of a split chat stays on that part.
- **The same chat id in two profiles** (for example after a copy of a profile): when the chat of the other profile was open, **Rename** changed its title, **Export** wrote its transcript, **Delete** closed it and **Move** moved it. Now Navigator asks Hermes which profile has the chat open, and changes nothing that belongs to the other one.
- **All agents** on a machine with more than 500 chats and more than 10 agents left out the old chats of the later agents. Now it reads each agent.
- A bulk **Move** or **Archive** skips a chat that starts a turn while the batch runs, except in the last second.
- **Rename** and **Export** of a chat of another agent keep the connection until they are done. They could fail with "session not found".

### Known limits

The zap:

- After a start of Desktop, a zap shows **not read** until Hermes sends an event for that chat or you click. No list holds this setting. A change that another program makes shows late.
- A shared gateway that a person started by hand with `--yolo` or `HERMES_YOLO_MODE=1` runs all commands without asking, and no answer of Hermes shows it. The zap can then show **off** for 10 seconds, and that is wrong.
- A shared gateway sends no event for the change. In an open chat, `⌘K` then shows the old state, and one `/yolo` can repeat the change and not undo it, until the next event of that chat.
- On a standalone gateway, a closed chat shows **not read** after you turn YOLO off.
- A standalone Hermes in a home of its own (not the default home and no profile) names itself `custom` in its events, so there only your clicks set the state.
- A prompt that already waits stays when you turn YOLO on.

The same chat id in two profiles:

- Both rows show the same live state, and Hermes keeps one YOLO setting, one set of approvals and one set of waiting prompts for them.
- Hermes 0.21.5 or older does not say which profile has a chat open. There, and when one of the check requests fails, Navigator opens the chat of the row to compare, and closes it at once. In that moment a stored YOLO of that chat also applies to the other chat. On 0.21.6 or later, the close also ends the live state of the other chat (YOLO, approvals, waiting prompts, background work).
- If the other profile opens its chat while Navigator has the chat of the row open, the close ends the live state of both. The same can happen with an old id of a compacted chat (not tested).

States and lists:

- The last-turn marks know only the chats that this Desktop opened since its start. They change with the 10-second poll, only for the agent that the window shows. With a prompt cache of 5 minutes, **done** never shows.
- Hermes does not say who stopped a turn. A stop from another client shows as stopped too, and an edit or **Send now** in a running turn can show it for a moment.
- A bulk action does not see a turn that starts less than one second before the change of its chat.
- A chat that another place archives can stay for up to 1 minute in the **Timeline** and 5 minutes in **All agents**.
- Hermes gives at most 200 open chats of a shared gateway. The Timeline then shows its note if a chat can be missing.
- For an agent with more than 500 chats of its own, on another machine than that of the chat in focus, or after the first 9 other agents, old chats can be missing. The panel names that agent.
- A reset chat that you restore in Desktop while it is open is not in Hermes's list of open chats until it closes. Navigator shows it.
- A chat that is reset after its row was drawn can come back after an Archive, when the list of that agent is cut and its server half does not answer.
- From 3.0.0: the app shows no Update button for a 0.12.x installed in the app. The answers in the trail need Hermes 1.0.3 or later. A message that you send while the agent is at work is not kept in the trail. A turn that starts between the check and the close of a **Delete** ends (not on a shared gateway).
- Not tested in a Desktop window, with a remote backend, on two machines, on macOS or on Windows.

### Disclosure

- **New power:** Navigator can turn the approval prompts of one chat off (`config.set` with `yolo`). For a chat that is not open, it resumes and closes the chat for this. On a standalone gateway that marks the chat ended, and `hermes sessions prune` selects ended chats. For a chat of another agent this can start its backend.
- New gateway requests: `config.set`, `config.get` (`profile`, `yolo`, `approvals.mode`), `session.status`, `session.mutate` (delete, and archive of one part of a reset chat). `session.archive` without an id and `config.set` `fast` `status` are version checks that change nothing.
- Navigator also listens to the `session.info`, `message.start` and `gateway.ready` events, and reads the status in `message.complete`. It keeps the results in memory only.
- On a standalone gateway, Rename, Export, Delete, Move and the zap of an open chat send three more requests that only read. If a provider plugin shows account usage in `/status`, Hermes reads that usage once for one of them.
- More reads: the Timeline reads the open chats of a shared gateway at each refresh, and the saved chats of the one profile it shows at most once a minute (also the plugin route `/sessions/recent`, and up to 10 pages of the gateway's list). **All agents** reads each agent of a machine with more than 500 chats, at most once in 5 minutes unless you refresh. A bulk action reads the running chats at most once a second.
- A Delete on a shared gateway removes the whole chat, also the part before a compaction or a reset. It opens the chat for a moment first, and the chat stays open there if Hermes refuses.
- The server half did not change: the same tool, hooks, routes and store, and the same two undocumented values of Hermes.
- No new poll, no request for each row, and no usage request (`session.usage`).

## 3.0.0 (2026-12-24)

**Navigator gets a server half: Decisions and Notes.** All features of 0.12.2 stay. The table of all features, each with its test, is `docs/FEATURES-ONE.md`.

**Before you update: if you installed 0.12.x in the Desktop app, uninstall it first, then install 3.0.0.** Your tags, pins, colours, unread marks and saved views stay. Without the uninstall, Desktop continues to run the old version and shows the error `duplicate id "ha-sidebar-navigator"`. The README has the steps for each way to install, under "Update from 0.12.x".

### Added

- **Decisions** tab: the questions and permission requests that wait on you, and below them the trail of how each earlier one ended. An answer button opens the chat and puts the answer in its message box. You send it. A message that you have not sent is never replaced.
- The tool `navigator_decision`: an agent can park a question for you, list its open questions and settle them. The command line `navctl.py` does the same in a terminal.
- **Catch questions from chats**, a switch in the Decisions tab. It is **off** by default. While it is on, Navigator also collects the questions that an agent left open and the requests that timed out.
- The trail keeps your answer, or your next message when the agent marked no message as the answer. This works only while question catching is on. The README lists which words are kept and which are not.
- **Notes** tab: short notes with a timer, as pages or as a list, with an export. A note is private. You can tie it to one chat, and the agent of that chat sees it only after you switch note sharing on and confirm a dialog.
- A question badge on rows, and the **Asked me** and **Pinned** filters in **All agents**.
- **All agents** reads again every 60 seconds while it shows, when the window gets focus, and after a chat turn. It also shows an old chat that was used again.
- Rows show the unread mark as a bold title and the colour as a small bar. The filter of **Projects** finds a project by its name. A tag can use the letters of every script.

### Changed

- **Archive** also unpins the chat, as Desktop's own Archive does. The row **Archive** refuses a chat that is still at work.
- **Delete** works on a chat that is open but idle: Navigator closes it first, as the official sidebar does. A chat that is at work is not deleted. **Delete** also removes Navigator's own marks of the chat.
- **Select all** ticks only the rows that show. The bulk bar says how many ticked chats do not show.
- When you open a chat from Navigator, its unread mark goes.
- In **All agents**, the header **+** and the background item for a new session are off, because that view shows no profile.
- The first time that an agent shows, Navigator gives Desktop each pin that it stored for that agent, once. A chat that you pinned in Navigator and later unpinned in the official sidebar is then pinned there again. You can unpin it.

### Fixed

- **Archive** and **Rename** work for a chat that another window of a shared backend changed.
- A pin on a chat of another agent stays when you open a chat of that agent.
- **Refresh** in **All agents** brings back a machine that was offline. A profile that you chose stays your choice when its machine is away for a moment.
- **Projects** shows the error of a failed read, with **Try again**. It said "No matching sessions".
- The location dialog that you open from a row lists the projects of that row's agent.
- The tag filters work with Enter and Space.

### Disclosure

- New in this version: one tool, three hooks (`pre_llm_call`, `post_tool_call`, `post_llm_call`), REST routes under `/api/plugins/ha-sidebar-navigator/`, and the folder `navigator-decisions/` in the Hermes home for decisions, notes, the trail and the settings.
- While the server half is on, every new session on every platform (also messaging apps, scheduled jobs, subagents and workers) gets a fixed text of about 2,000 characters in its system prompt. It names the path of the plugin folder, which holds the computer user's name. It tells the agent about Decisions and the tool. It holds no text from your chats.
- The hooks look at chat text only while question catching is on. With catching on, they read each reply, each message that you send, and tool calls with their results. They store open questions, timed-out requests and your later messages in those chats, on the machine of that agent. A message that looks like it holds a secret is not kept. This check is not complete.
- With catching on, a short note with the questions of that chat can go to your model provider with your message. Notes go there only after a consent dialog.
- **All agents** makes more reads: one for each machine every 60 seconds while it shows, and one more for the agent in focus. For a machine with more than 500 chats, it also reads up to 10 agents there, each at most once in 5 minutes unless you refresh.
- The server half reads two undocumented values of Hermes, to tell a script and a live voice call from a message that you typed.

### Known limits

- Desktop shows no Update button for a 0.12.x that was installed in the app.
- The answers in the trail need Hermes 1.0.3 or later.
- A message that you send while the agent is at work is not a new turn, so the trail does not keep it.
- A turn that starts between the check and the close of a **Delete** ends. The gateway has no conditional close.
- Not tested in a Desktop window, on macOS or on Windows.

## 0.12.2 (2026-12-23)
- Fixed: **Archive** archives. The row menu and the bulk action sent `session.set_hidden`, so the chat was in neither the recent list nor the archived list. They now send `session.archive`, and the chat is in Desktop's Archived chats. The call takes the stored chat id, so Navigator does not open and close the chat for it, and the chat is not marked ended. Only a shared (canonical) backend can ask for a resume first; Navigator then resumes the chat once and sends the archive again. Archive needs Hermes 0.21.6 or later. On an older one (0.21.1 to 0.21.5) an error shows and the chat stays where it is. Nothing is hidden instead.
- Fixed: bulk **Move**, **Archive** and **Delete** skip a chat with a turn in flight, on local and remote routes. The check compared stored ids with Desktop's runtime ids and never matched. It now reads `session.active_list` of the route once for each batch, and every status except `idle` counts. If that read fails, the batch changes nothing and says so.
- Fixed: **New session (choose location)** offers the project folders of the machine that it starts the session on. From a row of another machine, the dialog offered the folders of the selected machine.
- Fixed: tags, colours, pins, unread marks and saved views no longer look saved when Desktop's storage is full. Desktop drops such a write without an error; Navigator now reads the value back and shows an error. The tag toggle in the code reports it too (no menu or button uses that toggle now). The import of tags from before 0.8.1 deletes the old copy only after the new copy exists.
- Fixed: **Export** and **Rename** no longer end a chat that you open at the same time. Navigator resumes a chat that is not open, does the work and closes it again. It now reads `session.active_list` first and leaves the chat open if another client resumed it. Before, the open window got "session not found".
- Fixed: the **All agents** list refreshes after delete, archive, move, rename, branch and create.
- Fixed (docs): the README's GitHub install command used `--subdir`, which Hermes does not have. The working form is `hermes plugins install badiyee85/HA-Plugins-sidebar-navigator#desktop-plugin`.
- Not changed: chats that an earlier version hid stay hidden. This version does not show them again by itself, because Hermes hides other chats on purpose with the same flag.
- Known limits: a chat that starts a turn after the check of a batch is not skipped (fixed in 3.1.0, except for the last second). A chat that you opened a moment ago counts as running while its agent starts (about 2 seconds in our test); it is skipped and stays selected. A client that opens a chat in the moment between the last check and the close of an export can still lose it.
- Disclosure: one Archive makes one backend call, as before. If a shared backend asks for a resume first, it makes up to six (`session.archive`, `session.active_list`, `session.resume`, `session.archive`, `session.active_list`, `session.close`). Export and Rename make one more `session.active_list`. Export and Rename of a chat that is not open close it again, and Hermes marks a closed chat as ended (as in earlier versions); `hermes sessions prune` selects ended chats. A bulk action makes one more `session.active_list` for the batch. An action on a chat also reads the All agents list again (one read for each machine) while that tab is open. No new data leaves the machine.
- Tests: `tests/archive.test.mjs`, `tests/bulk-running.test.mjs`, `tests/where-route.test.mjs`, `tests/storage-full.test.mjs`, `tests/borrowed-runtime.test.mjs` and `tests/all-recent-refresh.test.mjs` are new. `tests/live-backend.test.mjs` runs the same cases against the real gateway, Desktop's own canonical protocol and storage modules, and the real install parser. The old bulk test used a stored id as the key of the busy map, which Desktop never does; it is corrected. Cases, choices and limits: `docs/FIX-BRIEF-0.12.2.md`.

## 0.12.1 (2026-12-15)
- Fixed: the 10-second live activity poll no longer calls `session.usage`. Hermes also refreshes the Nous account usage on every `session.usage` call (one portal request each), so v0.12.0 could cause up to 120 account requests a minute for each busy route (20 sessions, 6 polls a minute) for a user signed in to Nous, with the sidebar open. Found in the catalogue review of v0.12.0 (NousResearch/hermes-agent#169264). The poll now sends `session.active_list` and `subagent.roster` only (plus `host.status()` on the window's machine), however many sessions are live.
- Changed: the hot prompt-cache flag now comes from the usage events the Desktop already receives: the `session.usage` ticks and `message.complete` frames that carry `cache_warm_until`, heard through `ctx.onEvent`. The plugin sends no request for it. The 20-session cap is gone, because the read costs nothing. A session shows hot after its next usage event (a turn, or a keep-alive frame), and the flag moves at the next 10-second poll.
- Known limit: a Desktop without `ctx.onEvent` loads the plugin and shows no hot flags. A chat whose cache was already warm when Navigator loaded shows hot after its next usage event. As before, only the window's own agent is covered.
- Disclosure: the poll no longer makes any usage or account request. It sends `session.active_list` and `subagent.roster` to the window's agent, and `host.status()` on the window's machine. The plugin listens to two gateway events (`session.usage`, `message.complete`) for the cache deadline and keeps the last 200 deadlines in memory only.
- Tests: `tests/live-backend.test.mjs` counts Nous account refreshes at the gateway source: 5 polls over 4 live sessions made 20 on v0.12.0 and make 0 now, and a control call shows that the counter can fail. A second live test feeds the plugin the frames that the gateway's own code produces, and a third registers the plugin against the Desktop's own event bus (`apps/desktop/src/contrib/events.ts`) to prove that the frames arrive and that the subscription is disposed on unload.

## 0.12.0 (2026-12-15)
- Added: **Active agents count** (`N agents`) in `LiveActivityBar` via `host.status()` (`/api/status` `active_agents`, covering multiplexed profiles on the connected server without dialling idle gateways).
- Added: **Hot prompt-cache count** (`N hot` with flame icon) in `LiveActivityBar` and a compact **hot-cache flame badge** (`flame` in `--ui-green`, hover shows remaining minutes) on matching session rows, reading `cache_warm_until` / `prompt_cache_warm_until` from `session.usage` across the newest live sessions in gateway memory (capped at 20 per poll; never triggers model calls and degrades cleanly on older/failing sessions).
- Disclosure: the 10-second live activity poll while Navigator is open now also calls `host.status()` (once per poll on the window's machine) and `session.usage` for up to 20 live sessions already returned by `session.active_list`. This was wrong: `session.usage` also refreshes the Nous account. Removed in 0.12.1.

## 0.11.0 (2026-12-15)
- Added: **Live activity summary bar** (`LiveActivityBar`) inside Navigator showing the active agent's live state at a glance: chats waiting on you (`N needs you`), turns in progress (`N running`), quiet turns silent 5+ minutes (`N quiet`), running subagents (`N subagents`), background terminal processes (`N bg`), and concurrent live sessions in gateway memory (`N live`). Labels the polled agent when browsing **All agents** or another profile.
- Added: **Title-suffix status icons** (`SessionStatusIcons`) on session rows for the active agent: **needs you** (`bell-dot` in warning ink when a turn is waiting for your decision or answer), **quiet** (`clock` when a working turn has been silent for 5+ minutes), **subagents** (`agent` with live count and task-goal tooltip), and **background processes** (`terminal` with live count).
- Changed: unfocused rows of the active agent now show the moving activity arc (`arc-border arc-row`) when a turn, subagent, or background process is running (dropped while `waiting` so the needs-you indicator stands out), and project header active counts include live active sessions from the active-agent poll.
- Known limit: the live poll covers the active agent only (never dials idle agents); chats of other agents or other connected machines show no suffix icons. The backend reports `"waiting"` without distinguishing approval vs. clarify yet, so one `needs you` icon covers both. Hot-cache counts wait for an upstream `cache_warm_until` field on `session.active_list`.
- Disclosure: Navigator now polls the active agent's gateway (`session.active_list` and `subagent.roster`) every 10 seconds while the Navigator panel is open. It still never dials idle agents' gateways, and the All agents persisted-session read still refreshes only on open, Refresh, or staleness.

## 0.10.2 (2026-12-14)
- Fixed: on a Desktop that is connected to a remote Hermes, every session row showed a neutral grey dot. The row drew Desktop's status dot only for a route with `mode: 'local'`. It now draws it for every chat on the machine the window is connected to, local or remote, so a row shows Desktop's own colours: a turn in progress, a chat that waits for your answer, finished and unread, background work.
- Fixed: the activity arc on the focused chat also shows on such a remote Desktop.
- Known limit: the arc shows only on the chat in focus. Desktop keys `host.state.busyBySession` by runtime id and a row holds the stored id, so the per-row lookup never matches. The same lookup feeds the "N active" count on a project header and the bulk-action skip of chats in a turn (the backend itself refuses to delete a live chat). (Fixed: rows and cards in 0.11.0, the bulk skip in 0.12.2.)
- Known limit: a chat on a connected machine other than the window's keeps the neutral dot. Desktop holds no live status for it.
- Disclosure: no change. The fix adds no backend call.

## 0.10.1 (2026-12-13)
- Fixed: the **All agents** tab showed a chat twice when two machines each run an agent with the same name (for example a Mac and a remote Hermes that both have `default`). Desktop answers an all-profiles read with the chats of every connection it has open, so each machine's read returned the other machine's chats. The copy filed under the wrong machine opened the chat on the wrong backend. Each row now goes to the machine named in its own `connection_id`, and a chat is listed once.
- Fixed: the "N chats from an agent Navigator cannot reach" count no longer counts one chat once for every read that returned it. It counted the other machine's chats as unreachable.
- Disclosure: the catalogue description now says that one read can return the chats of every connection Desktop has open.

## 0.10.0 (2026-12-13)
- Added: **All agents** tab, one newest-activity-first list of chats from every agent. One read per machine through `host.listPersistedSessions`; no agent gateway is opened and nothing polls.
- Added: command palette entry **Sidebar Navigator: Recent Chats From All Agents**.
- Fixed: the **Timeline** sorted by creation time, so a chat resumed today sank below newer, quieter chats. It now keeps newest-activity order and shows the age of last activity.
- Disclosure: the catalogue description now mentions the all-agents read.

## 0.9.3 (2026-11-30)
- Fixed: readable colours for the active tab and a ticked box, from Desktop's theme tokens.
- Fixed: the Timeline loads stored history from every gateway (standalone and canonical).
- Docs (2026-12-03): maintenance mode; README states what the official Desktop covers.
- Thanks (added 2026-12-22): [harukaxxxx](https://github.com/harukaxxxx/HA-Plugins-sidebar-navigator) repaired four of these faults first, in their copy of this plugin (6 November): the project folder and the row hook order (0.9.2), the theme colours and the Timeline history (0.9.3). We did not name them at the time.

## 0.9.2 (2026-11-30)
- Fixed: a project session starts in the project folder, and the plugin says so when a project has none.
- Fixed: a session row keeps a stable hook order when its session gains or loses focus.

## 0.9.1 (2026-10-25)
- Fixed: fast Timeline on a remote Desktop (route catalogue reuse, background re-check, prefetch).

## 0.9.0 (2026-10-24)
- Added: saved views.

## 0.8.x (2026-10-23 to 2026-10-24)
- Added: bulk select with tag, move, archive and delete (0.8.0).
- Changed: `ctx.storage`, `ctx.os.writeClipboard` and `host.sessions` per catalogue review (0.8.1).
- Fixed: Timeline speed; added a Close button on the Navigator page (0.8.2).
