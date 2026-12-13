# Changelog

Dates are commit dates. Newest first. Older versions: see `git log`.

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
