# HA-Plugins-sidebar-navigator

![Hermes Sidebar Navigator](docs/images/banner.png)

Session tools for **Hermes Desktop** that the official sidebar does not have: one flat list of the newest chats from **all agents**, a **live activity summary line** with **title-suffix status icons**, colour-coded **tags**, **saved views**, bulk actions and a per-agent **Timeline**.

> **Status (2026-12-23, v0.12.2):** v0.12.2 only repairs faults (see [CHANGELOG.md](CHANGELOG.md)). The maintenance freeze is lifted for two scopes: **All agents** + Timeline order (v0.10.0) and the **Live activity summary bar + title-suffix status icons** including active agents and hot prompt caches (v0.11.0–v0.12.1). Everything else stays in maintenance mode: we fix only what breaks when Desktop updates. Hermes Desktop lifted the 3-session project preview itself (2026-09-09), so this plugin no longer claims to fix that.

---

## Report a problem or ask for a feature
Something is wrong, or something is missing? [Send a short report](https://github.com/badiyee85/HA-Plugins-sidebar-navigator/issues/new?template=feedback.yml). It takes a minute and you need a GitHub account. Complaints are welcome.

## What this plugin adds
| Feature | Official Desktop v1.0.0 | This plugin |
|---|---|---|
| Show all sessions in a project | Yes, in both shells | Yes (also inner-scrolling, up to 2,000) |
| Flat newest-first list of recent chats | Classic shell only ("Show all profiles", then group by date). The new (default) shell has none. `⌘K` lists the 200 newest chats from all agents. | **Yes (v0.10):** the **All agents** tab (every agent, one list) and the **Timeline** (one profile). Both put the newest *activity* first. |
| Live activity summary line & row status icons | Status dot per row, folded-group rollup, and focused-chat cache pill; no global summary bar for active agents, subagents, hot caches, or row suffix badges. | **Yes (v0.11–v0.12):** live summary bar (`needs you`, `agents`, `running`, `quiet`, `subagents`, `bg`, `hot`, `live`) + compact title-suffix icons (`needs you`, `quiet`, `subagents`, `background`, `hot cache`). |
| Session tags and tag filter | No (requests and a stale pull request exist upstream) | Yes |
| Saved views | No | Yes |
| Bulk select with tag, move, archive, delete | No (open pull request #162102) | Yes (overlaps the catalogue plugin `finder`) |

Checked against Hermes `main` (2944df72c9) on 2026-12-09. Re-checked on 2026-12-13 (`49b097db1c`) and 2026-12-15 (`7ef8f89827`) by commit titles only: no sidebar commit adds a flat all-agents recents list, a global live summary bar, or title-suffix status badges. Re-check this table before any new work. Every "official Desktop" claim must name the shell it holds in.

## How it works
**Sidebar Navigator** is a lightweight edge plugin that runs entirely on `@hermes/plugin-sdk` without modifying core files.

**Browse**
- **All agents, recent (v0.10):** one flat list of the newest chats from every agent, newest activity first, each row tagged with its agent. It needs a Desktop that has `host.listPersistedSessions` (v1.0.0 and later). It makes **one read per machine** straight from `state.db` (Desktop may answer each read with every connected machine's chats; each chat is still listed once, under the machine that owns it): it never dials an agent's gateway and it never polls (it refreshes when you open it, press Refresh, or when the data is 30 seconds old). The host reads the 500 newest-*created* chats per machine, so a chat created long ago and resumed today may be missing; the panel says so when a machine returns a full page. Archived chats, empty chats and worker/cron sessions are left out, as in the official recents. Bulk select and saved views belong to one agent, so they are off in this tab.
- **Timeline order (v0.10):** the Timeline now keeps newest *activity* first. Before, it sorted by the time a chat was created, so a chat you resumed today sank below newer, quieter ones.
- **Full project trees:** Retrieves complete project trees and queries `projects.project_sessions` up to 2,000 sessions per project.
- **Inner-Scrolling Project Cards:** Each project shows its full session count and an inner-scrollable list.
- **Three tabs:** **All agents** (every agent, newest first), **Projects** (grouped project trees) and **Timeline** (one profile, newest activity first). On a Desktop without `host.listPersistedSessions` the All agents tab shows a plain message and the plugin opens on Projects.
- **Profile Browsing:** A *Browse profile* selector lets you explore any profile's (and connection's) projects and sessions, not just the active one. Falls back to the active profile on older Hermes Desktop builds, and shows the real backend reason when a profile fails to load.
- **One-Click Jump:** Direct navigation to `#/<sessionId>` in the main conversation workspace.

**Find**
- **Instant Search:** Live filter across titles, preview snippets, and session IDs as you type.
- **Session Tags (v0.6):** Add up to 16 colour-coded tags per session (*Tags…* menu), then filter with the tag bar or `#tag` terms in the search box. Tags, colours and unread marks live in the plugin's own storage (`ctx.storage`), per profile route. Tags saved by older builds are imported automatically the first time you open a profile. If Desktop's storage is full, Navigator shows an error instead of a change that would be lost.

- **Saved Views (v0.9):** Type a filter (or pick tags), click **Save view**, and name it. The view appears as a chip under the search box; one click restores both the filter and the Projects/Timeline mode. Saving under an existing name updates that view. Up to 20 views per profile; delete with the **×** on a chip.

**See**
- **Live Activity Summary & Status Icons (v0.11–v0.12):** A compact live summary line below the search bar shows current work at a glance (`N needs you · N agents · N running · N quiet · N subagents · N bg · N hot · N live`), and each matching row on the active agent shows title-suffix icons for **needs you** (waiting for an approval or answer), **quiet** (running turn silent 5+ min), **subagents** (with live count), **background processes** (with live count), and **hot prompt cache** (flame icon with remaining minutes on hover). Powered by `session.active_list`, `subagent.roster` and `host.status()`, polled every 10 seconds while Navigator is open, and by the usage events the Desktop already receives (the hot-cache flame). The poll sends no per-session request and never calls `session.usage`, which also refreshes the Nous account. It never dials idle agents.
- **Live Status (v0.4, fixed in v0.10.2, expanded in v0.11):** Each session row wears Desktop's own status dot (covering chats on the machine the window is connected to, local or remote). For the active agent, unfocused running, delegated, and background rows also show the moving activity arc. A chat on another connected machine shows a neutral dot.
- **Profile Identity Badges (v0.5):** A coloured profile glyph sits beside the status indicator so you can tell which profile a session belongs to.

**Act (right-click menus)**
- **Session menu:** New window, Rename, Pin, Mark unread, Appearance (colour), Copy ID, Tags, Branch, Export (JSON), Move to project, Archive, Delete.
  Pin and colour also update the real sidebar for the profile Desktop is currently showing (through `host.sessions`); for other profiles they are remembered by the Navigator only.
- **Where chooser (v0.7):** *New session (choose location)…* on sessions, project cards, and the Navigator background opens a dialog to start a session in Home or any project, with a project filter.
- **Archive:** Archive (one chat or in bulk) uses Hermes' own archive flag, so the chat moves to Desktop's Archived chats and you can restore it there. Archive needs Hermes 0.21.6 or later; an older one shows an error and changes nothing. Versions before 0.12.2 hid the chat instead, and those chats stay hidden.
- **Export and Rename of a chat that is not open:** Navigator opens the chat on its backend for a moment and closes it again. Hermes marks a closed chat as ended. The chat stays in your lists and you can continue it, but `hermes sessions prune` deletes old chats that are marked ended. A chat that is open is not closed. Archive does not mark a chat ended. If a shared backend asks for it, Archive opens the chat first.
- **Project menu:** New session, Open Cockpit, Copy path.
- **Bulk actions (v0.8):** Click the checklist button in the header to enter select mode, tick sessions (or a whole project / the whole Timeline with the header checkbox), then **Tag…**, **Move…**, **Archive**, or **Delete** them in one go. Selection is scoped to one profile at a time. Sessions with a turn in flight are skipped (the gateway of that profile says which ones run; if it does not answer, nothing is changed), delete asks first, and anything that fails stays selected so you can retry.

---

## How It Works (Step-by-Step)

### 1. Launch Navigator
Click **Navigator** in the left sidebar menu (or press `Cmd/Ctrl + K` and search for *"Sidebar Navigator"*). The command **Sidebar Navigator: Recent Chats From All Agents** opens it on the All agents tab.

![Navigator Interface](docs/images/navigator-panel.png)

### 2. Browse by Project
(The first tab is **All agents**. Choose **Projects** for this view.)
Projects are listed with their folder badges, session counts, and expandable conversation lists. 

### 3. Filter, Tag, or Switch to Timeline
Use the search bar to filter across all projects simultaneously, click tags in the tag bar to narrow further, or switch the tab: **All agents** (newest chats from every agent), **Projects**, or **Timeline** (one profile, newest activity first).

### 4. Act on Sessions
Select several at once with the checklist button for bulk tag, move, archive, or delete.

Right-click any session, project, or the empty Navigator background for the full action menu (rename, branch, export, move, archive, delete, new session in a chosen location).

---

## Installation

### Via Curated Hermes Plugin Catalog
```bash
hermes plugins install ha-sidebar-navigator
```

### Manual / Developer Mode
Copy `desktop-plugin/` (or symlink it) into your Hermes plugins directory:
```bash
mkdir -p ~/.hermes/plugins/ha-sidebar-navigator
cp -r desktop-plugin/* ~/.hermes/plugins/ha-sidebar-navigator/
```
Or install directly from GitHub:
```bash
hermes plugins install badiyee85/HA-Plugins-sidebar-navigator#desktop-plugin
```
Press `Cmd/Ctrl + K` in Hermes Desktop and run **Reload desktop plugins**.

---

## Screenshots
The images under `docs/images/` were taken before v0.10.0 and do not show the All agents tab, live activity summary bar, or row status icons.

## Architecture & Compatibility
- **Runtime:** Native ESM loaded by Hermes Desktop via `@hermes/plugin-sdk`.
- **Versions:** see [CHANGELOG.md](CHANGELOG.md). The catalogue entry (`plugin-catalog/ha-sidebar-navigator.yaml`) is a reference copy of the pin on `NousResearch/hermes-agent`; it names an earlier commit because a file cannot hold its own commit hash.
- **Styling:** Adheres strictly to Hermes host theme tokens (`var(--ui-text-*)`, `var(--ui-bg-*)`, `var(--chrome-action-hover)`).
- **Security:** Zero self-updating code; pure client-side view layer.
- **License:** MIT.
