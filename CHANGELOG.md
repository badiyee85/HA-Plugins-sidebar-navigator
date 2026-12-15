# Changelog

Dates are commit dates. Newest first. Older versions: see `git log`.

## 0.10.2 (2026-12-14)
- Fixed: on a Desktop that is connected to a remote Hermes, every session row showed a neutral grey dot. The row drew Desktop's status dot only for a route with `mode: 'local'`. It now draws it for every chat on the machine the window is connected to, local or remote, so a row shows Desktop's own colours: a turn in progress, a chat that waits for your answer, finished and unread, background work.
- Fixed: the activity arc on the focused chat also shows on such a remote Desktop.
- Known limit: the arc shows only on the chat in focus. Desktop keys `host.state.busyBySession` by runtime id and a row holds the stored id, so the per-row lookup never matches. The same lookup feeds the "N active" count on a project header and the bulk-action skip of chats in a turn (the backend itself refuses to delete a live chat).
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
