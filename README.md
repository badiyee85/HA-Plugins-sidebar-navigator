# HA-Plugins-sidebar-navigator

![Hermes Sidebar Navigator](docs/images/banner.png)

Session tools for **Hermes Desktop**: colour-coded tags, saved views, bulk actions and a flat newest-first Timeline.

> **Status: retired (2026-12-09).** Hermes Desktop v1.0.0 now does most of what this plugin did. The plugin is being removed from the Hermes plugin catalogue and gets no more updates. If you installed it, please use the official sidebar instead. Your installed copy keeps working until a Desktop update breaks it. See [SHELVED.md](SHELVED.md) for the reasons and for what you lose.

---

## What to use instead
| What you did with this plugin | Official Desktop v1.0.0 |
|---|---|
| Show all sessions in a project | "Show all sessions" in the sidebar |
| See a flat newest-first list (Timeline) | "Ungroup sessions", then sort by Updated |
| Filter | Filter menu: date, profile, project, status, pull-request state |
| Sort | Updated, created, status, tokens, cost, or manual order |
| Pin and archive | Built in |
| Browse another profile | Profile rail, and "All profiles" in the filter menu (classic sidebar) |
| Colour a session | Session menu, then Appearance |
| Tags | Not in Desktop yet. Requested upstream (issue #44140, open). |
| Saved views | Not in Desktop yet. Upstream PR #86196 is open. |
| Bulk select, archive and delete | Not in Desktop yet. Upstream PR #162102 is open. |
| Export a session as JSON, start a session in a chosen folder | Not checked |

We read the Hermes v1.0.0 source on 2026-12-09. We did not test every item in the running app.

## How it works
**Sidebar Navigator** is a lightweight edge plugin that runs entirely on `@hermes/plugin-sdk` without modifying core files.

**Browse**
- **Full project trees:** Retrieves complete project trees and queries `projects.project_sessions` up to 2,000 sessions per project.
- **Inner-Scrolling Project Cards:** Each project shows its full session count and an inner-scrollable list.
- **Projects & Timeline Modes:** Grouped project trees, or a flat newest-first timeline of recent chats.
- **Profile Browsing:** A *Browse profile* selector lets you explore any profile's (and connection's) projects and sessions, not just the active one. Falls back to the active profile on older Hermes Desktop builds, and shows the real backend reason when a profile fails to load.
- **One-Click Jump:** Direct navigation to `#/<sessionId>` in the main conversation workspace.

**Find**
- **Instant Search:** Live filter across titles, preview snippets, and session IDs as you type.
- **Session Tags (v0.6):** Add up to 16 colour-coded tags per session (*Tags…* menu), then filter with the tag bar or `#tag` terms in the search box. Tags, colours and unread marks live in the plugin's own storage (`ctx.storage`), per profile route. Tags saved by older builds are imported automatically the first time you open a profile.

- **Saved Views (v0.9):** Type a filter (or pick tags), click **Save view**, and name it. The view appears as a chip under the search box; one click restores both the filter and the Projects/Timeline mode. Saving under an existing name updates that view. Up to 20 views per profile; delete with the **×** on a chip.

**See**
- **Live Status (v0.4):** Status dots on session rows show live state for the active profile (other profiles show a neutral dot).
- **Profile Identity Badges (v0.5):** A coloured profile glyph sits beside the status indicator so you can tell which profile a session belongs to.

**Act (right-click menus)**
- **Session menu:** New window, Rename, Pin, Mark unread, Appearance (colour), Copy ID, Tags, Branch, Export (JSON), Move to project, Archive, Delete.
  Pin and colour also update the real sidebar for the profile Desktop is currently showing (through `host.sessions`); for other profiles they are remembered by the Navigator only.
- **Where chooser (v0.7):** *New session (choose location)…* on sessions, project cards, and the Navigator background opens a dialog to start a session in Home or any project, with a project filter.
- **Project menu:** New session, Open Cockpit, Copy path.
- **Bulk actions (v0.8):** Click the checklist button in the header to enter select mode, tick sessions (or a whole project / the whole Timeline with the header checkbox), then **Tag…**, **Move…**, **Archive**, or **Delete** them in one go. Selection is scoped to one profile at a time. Sessions with a turn in flight are skipped, delete asks first, and anything that fails stays selected so you can retry.

---

## How It Works (Step-by-Step)

### 1. Launch Navigator
Click **Navigator** in the left sidebar menu (or press `Cmd/Ctrl + K` and search for *"Sidebar Navigator"*).

![Navigator Interface](docs/images/navigator-panel.png)

### 2. Browse by Project
Projects are listed with their folder badges, session counts, and expandable conversation lists. 

### 3. Filter, Tag, or Switch to Timeline
Use the search bar to filter across all projects simultaneously, click tags in the tag bar to narrow further, or toggle **Timeline** to see every conversation newest-first.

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
hermes plugins install https://github.com/badiyee85/HA-Plugins-sidebar-navigator --subdir desktop-plugin
```
Press `Cmd/Ctrl + K` in Hermes Desktop and run **Reload desktop plugins**.

---

## Architecture & Compatibility
- **Runtime:** Native ESM loaded by Hermes Desktop via `@hermes/plugin-sdk`.
- **Styling:** Adheres strictly to Hermes host theme tokens (`var(--ui-text-*)`, `var(--ui-bg-*)`, `var(--chrome-action-hover)`).
- **Security:** Zero self-updating code; pure client-side view layer.
- **License:** MIT.
