# HA-Plugins-sidebar-navigator

![Hermes Sidebar Navigator](docs/images/banner.png)

Session tools for **Hermes Desktop** that the official sidebar does not have: one flat list of the newest chats from **all agents**, a **live activity summary line** with **title-suffix status icons**, colour-coded **tags**, **saved views**, bulk actions, a per-agent **Timeline**, a **Decisions** tab with what waits on you, and **Notes**.

> **Status (v3.0.0):** Navigator now has two halves in one plugin: the sidebar, and a server half for **Decisions** and **Notes**. All features of 0.12.2 stay. [CHANGELOG.md](CHANGELOG.md) says what is new, and [docs/FEATURES-ONE.md](docs/FEATURES-ONE.md) lists each feature with its test. **Do you have 0.12.x from the Desktop app? Uninstall it first, then install 3.0.0:** see [Update from 0.12.x](#update-from-012x).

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
| Saved views | No | Yes (Projects and Timeline, per profile) |
| Bulk select with tag, move, archive, delete | No (open pull request #162102) | Yes, one profile at a time (overlaps the catalogue plugin `finder`) |
| Decisions: what waits on you, one-click answers, and how each question ended | No | Yes: the **Decisions** tab, a question badge on rows and the **Asked me** filter |
| Notes with timers, private or tied to one chat | No | Yes: the **Notes** tab |

Checked against Hermes `main` (2944df72c9) on 2026-12-09. Re-checked on 2026-12-13 (`49b097db1c`) and 2026-12-15 (`7ef8f89827`) by commit titles only: no sidebar commit adds a flat all-agents recents list, a global live summary bar, or title-suffix status badges. Re-check this table before any new work. Every "official Desktop" claim must name the shell it holds in.

## How it works
**Sidebar Navigator** is one plugin folder with two halves. It does not change core files.
- The **desktop half** is the sidebar. It runs on `@hermes/plugin-sdk`.
- The **server half** runs in Hermes. It keeps your decisions and notes, and it reads the recent chats without automatic runs.

Without the server half, the chat views work, and the Decisions and Notes tabs do not show.

**Browse**
- **All agents, recent (v0.10):** one flat list of the newest chats from every agent, newest activity first, each row tagged with its agent. It needs a Desktop that has `host.listPersistedSessions` (v1.0.0 and later). It makes **one read per machine** (more only for a machine with over 500 chats, see below) straight from `state.db` (Desktop may answer each read with every connected machine's chats; each chat is still listed once, under the machine that owns it): it never dials an agent's gateway. It reads again every 60 seconds while it shows, when the window gets focus, after a chat turn in this window, and when you press Refresh. The Desktop read gives the 500 newest-*created* chats per machine, so for the focused agent Navigator's server half adds a second read of its 500 most recently active chats with cron and one-shot runs removed first. When a machine has more than 500 chats, Navigator also reads each agent there by itself: at most 10 agents for one read of the list, and an answer is used again for 5 minutes. An agent with more than 500 chats of its own is asked through its server half, which works only on the machine of the chat in focus. The panel names an agent whose old, resumed chats may still be missing. Archived chats, empty chats and worker/cron sessions are left out, as in the official recents. Bulk select and saved views belong to one agent, so they are off in this tab.
- **Timeline order (v0.10):** the Timeline now keeps newest *activity* first. Before, it sorted by the time a chat was created, so a chat you resumed today sank below newer, quieter ones.
- **Full project trees:** Retrieves complete project trees and queries `projects.project_sessions` up to 2,000 sessions per project.
- **Inner-Scrolling Project Cards:** Each project shows its full session count and an inner-scrollable list.
- **Three tabs:** **All agents** (every agent, newest first), **Projects** (grouped project trees) and **Timeline** (one profile, newest activity first). On a Desktop without `host.listPersistedSessions` the All agents tab shows a plain message and the plugin opens on Projects.
- **Profile Browsing:** A *Browse profile* selector lets you explore any profile's (and connection's) projects and sessions, not just the active one. Falls back to the active profile on older Hermes Desktop builds, and shows the real backend reason when a profile fails to load.
- **One-Click Jump:** Direct navigation to `#/<sessionId>` in the main conversation workspace.

**Find**
- **Instant Search:** Live filter across titles, preview snippets, and session IDs as you type. In Projects it also finds a project by its name.
- **Session Tags (v0.6):** Add up to 16 colour-coded tags per session (*Tags…* menu), then filter with the tag bar or `#tag` terms in the search box. A tag can use letters and digits of every script. Tags, colours and unread marks live in the plugin's own storage (`ctx.storage`), per profile route. Tags saved by older builds are imported automatically the first time you open a profile. If Desktop's storage is full, Navigator shows an error instead of a change that would be lost.

- **Saved Views (v0.9):** Type a filter (or pick tags), click **Save view**, and name it. The view appears as a chip under the search box; one click restores both the filter and the Projects/Timeline mode. Saving under an existing name updates that view. Up to 20 views per profile; delete with the **×** on a chip.

**See**
- **Live Activity Summary & Status Icons (v0.11–v0.12):** A compact live summary line below the search bar shows current work at a glance (`N needs you · N agents · N running · N quiet · N subagents · N bg · N hot · N live`), and each matching row on the active agent shows title-suffix icons for **needs you** (waiting for an approval or answer), **quiet** (running turn silent 5+ min), **subagents** (with live count), **background processes** (with live count), and **hot prompt cache** (flame icon with remaining minutes on hover). Powered by `session.active_list`, `subagent.roster` and `host.status()`, polled every 10 seconds while Navigator is open, and by the usage events the Desktop already receives (the hot-cache flame). The poll sends no per-session request and never calls `session.usage`, which also refreshes the Nous account. It never dials idle agents.
- **Live Status (v0.4, fixed in v0.10.2, expanded in v0.11):** Each session row wears Desktop's own status dot (covering chats on the machine the window is connected to, local or remote). For the active agent, unfocused running, delegated, and background rows also show the moving activity arc. A chat on another connected machine shows a neutral dot.
- **Profile Identity Badges (v0.5):** A coloured profile glyph sits beside the status indicator so you can tell which profile a session belongs to.

**Act (right-click menus)**
- **Session menu:** New window, Rename, Pin, Mark unread, Appearance (colour), Copy ID, Tags, Branch, Export (JSON), Move to project, Archive, Delete.
  Pin and colour also update the real sidebar for the profile Desktop is currently showing (through `host.sessions`); for other profiles they are remembered by the Navigator only. The Navigator row draws them itself: an unread chat has a bold title, and a coloured chat has a small colour bar beside its status dot. Opening a chat from Navigator removes its unread mark.
- **Where chooser (v0.7):** *New session (choose location)…* on sessions, project cards, and the Navigator background opens a dialog to start a session in Home or any project, with a project filter. From a row it lists the projects of that row's agent and machine. In All agents, the header **+** and the background item are off, because that view shows no profile; a row's own item works there.
- **Delete:** Delete asks first. It closes a chat that is open but idle, because Hermes does not delete an open chat. A chat that is still at work is not deleted.
- **Archive:** Archive (one chat or in bulk) uses Hermes' own archive flag, so the chat moves to Desktop's Archived chats and you can restore it there. It also unpins the chat, as Desktop's own Archive does. A chat that is still at work is not archived. Archive needs Hermes 0.21.6 or later; an older one shows an error and changes nothing. Versions before 0.12.2 hid the chat instead, and those chats stay hidden.
- **Export and Rename of a chat that is not open:** Navigator opens the chat on its backend for a moment and closes it again. Hermes marks a closed chat as ended. The chat stays in your lists and you can continue it, but `hermes sessions prune` deletes old chats that are marked ended. A chat that is open is not closed. Archive does not mark a chat ended. If a shared backend asks for it, Archive opens the chat first.
- **Project menu:** New session, Open Cockpit, Copy path.
- **Bulk actions (v0.8):** Click the checklist button in the header to enter select mode, tick sessions (or the shown rows of a project / of the Timeline with the header checkbox; rows behind **Show more** are not ticked), then **Tag…**, **Move…**, **Archive**, or **Delete** them in one go. Delete closes a chat that is open but idle first. Selection is scoped to one profile at a time. The bar says how many ticked chats do not show. Sessions with a turn in flight are skipped (the gateway of that profile says which ones run; if it does not answer, nothing is changed), delete asks first, and anything that fails stays selected so you can retry.

**Decide (Decisions tab)**
- **What it shows:** open questions and permission requests that timed out, and below them the trail of how each earlier one ended. With catching on, the trail also shows your own words: your answer, or only "Your next message" when nobody marked that message as the answer. It keeps the words only of a message that you send from Hermes Desktop.
- **Your next message counts:** a question that got a later message from you in its chat says **Your next message came after this**. That message is not always a reply to the question: it can have waited while the agent was at work. **Done** closes it. A reply alone never removes a question that an agent put here.
- **One-click answers:** a button opens the chat and puts the answer in its message box. You read it and send it. If the box holds a message that you have not sent, that message stays, and the answer is copied instead.
- **One agent at a time:** Decisions and Notes belong to the agent of the chat in focus. When you open a chat of another agent, both tabs change to that agent.
- **Question catching is off by default.** An agent can put a question here with its own tool. The switch **Catch questions from chats** also collects the questions that an agent left open in a chat. For this, Navigator reads your chats. Read [What is stored](#what-is-stored-and-what-goes-to-your-model-provider) before you switch it on.
- **Badge and filter:** a chat with an open question has a badge, and **Asked me** shows only those chats.

**Note (Notes tab)**
- Write short notes with a timer (1 hour, 1 day, 7 days, or keep), as pages or as a list. Export them as JSON. Delete asks first, because a deleted note does not come back.
- A note is private. You can tie it to one chat. The agent of that chat sees it only after you switch note sharing on and confirm the dialog.

## What is stored, and what goes to your model provider

| Data | Where | Default |
|---|---|---|
| Tags, pins, colours, unread marks, saved views | The plugin's own storage in the Desktop app, on this computer | Only what you set |
| Parked questions, timed-out requests, notes, the trail and the settings | The folder `navigator-decisions/` in the Hermes home of that agent | The tool of the agent can park questions. Your notes are there when you write them. |
| Your later messages in a chat with an open question | The same folder | **Off.** Only while **Catch questions from chats** is on |

**The agent's instructions.** While the server half is on, every new session gets a fixed text in its system prompt, on every platform: Desktop, terminal, messaging apps, scheduled jobs, subagents and workers. The text tells the agent about Decisions and about the tool `navigator_decision`. It has about 2,000 characters and no text from your chats. It does name the path of the plugin folder, which holds the user name of the computer. It goes to your model provider, as all instructions do. To remove it, run `navctl.py settings --agent-tool off` and restart Hermes. The agent then has no tool. If note sharing is on, a shorter text about your notes stays.

**Question catching is off by default.**
- While it is off, no part of Navigator reads your chat text for questions. An agent can park a question only with its own tool.
- To switch it on, use **Catch questions from chats** in the Decisions tab, or `navctl.py settings --catch-questions on`. It acts at once.
- While it is on, Navigator reads each reply, each message that you send, and tool calls with their results. It keeps the questions that an agent left open and the requests that timed out.

**Your answers in the trail** (only while question catching is on).
- Navigator notes your later messages in the chat with each open question: the first one and the newest two. When the question closes, one of them stays in the trail.
- The words are kept only when Hermes says that the Desktop app sent the message. From the TUI or the command line, only the fact and the time are kept. Nothing is kept of a message in a messaging app (Telegram, Discord, e-mail and others), because another person can write it.
- No words are kept in these cases: a live voice call, a text with a line that starts with `[`, and `plugins.isolation: host` (not the default).
- A message that looks like it holds a secret, or that names a password, a PIN, a one-time code, a token or a key, is not kept. **This check is not complete.** It knows English words, and it cannot see a password that stands alone.
- A message of more than 2,000 characters is shortened with a mark.
- The trail records your answers with Hermes 1.0.3 or later. With an older Hermes it shows only how each question closed.
- Any program that runs with your user account can read the folder. A full copy of a profile (`hermes profile create --clone-all`) takes the folder along.

**What the agent gets.**
- With question catching on, your message in a chat can carry a short note for the agent of that chat. It names the questions that are open there or were just cleared there. It goes to your model provider with your message.
- Notes, and items by any other way, go to your model provider only after you switch note sharing on and confirm the dialog.

**To remove data.**
- Catching off: Navigator forgets the questions that still wait, and the messages kept with open questions.
- **Clear trail:** removes the trail and the kept messages. It also deletes a damaged store file that Navigator set aside (`items.json.corrupt-*`).
- An uninstall does not delete the folder `navigator-decisions/` or your marks. Delete the folder by hand if you do not want it.

`navctl.py` is in the plugin folder: `python3 ~/.hermes/plugins/ha-sidebar-navigator/navctl.py`. In a named profile the folder is `~/.hermes/profiles/<name>/plugins/ha-sidebar-navigator/`, and that copy changes the settings of that profile.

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
Right-click any session, project, or the empty Navigator background for the full action menu (rename, branch, export, move, archive, delete, new session in a chosen location).

Select several at once with the checklist button for bulk tag, move, archive, or delete.

---

## Installation

### Via Curated Hermes Plugin Catalog
```bash
hermes plugins install ha-sidebar-navigator
```

### Manual / Developer Mode
The folder `desktop-plugin/` holds both halves. Copy it (or symlink it) into your Hermes plugins directory, and enable the plugin for the server half:
```bash
mkdir -p ~/.hermes/plugins/ha-sidebar-navigator
cp -r desktop-plugin/* ~/.hermes/plugins/ha-sidebar-navigator/
hermes plugins enable ha-sidebar-navigator
```
Or install directly from GitHub:
```bash
hermes plugins install badiyee85/HA-Plugins-sidebar-navigator#desktop-plugin
```
Then do these steps:
1. Restart Hermes. This loads the server half.
2. Press `Cmd/Ctrl + K` in Hermes Desktop and run **Reload desktop plugins**.
3. Open **Capabilities**, then **Plugins**, and switch **Sidebar Navigator** on. After an install in the terminal or by hand, Desktop keeps the sidebar half off until you do this.

An install in the Desktop app turns on both halves by itself, if **Enable agent plugin after install** is on. If the app reports that one half did not install, do step 3 too.

### Update from 0.12.x

Your tags, pins, colours, unread marks and saved views stay in each case below. The plugin id did not change, and an uninstall does not delete the marks.

**If you installed 0.12.x in the Desktop app: uninstall it first.** The app shows no Update button for that version. If you install 3.0.0 without the uninstall, the app continues to run the old version, and its Plugins page shows the error `duplicate id "ha-sidebar-navigator"`. The reason is that 0.12.x has no server half, so the app keeps it in another folder than 3.0.0.
1. Open **Capabilities**, then **Plugins**, and uninstall **Sidebar Navigator**.
2. Install 3.0.0.
3. Make sure that **Sidebar Navigator** is on in **Capabilities**, **Plugins**.
4. Restart Hermes if the Decisions tab does not show.

If you installed 3.0.0 before you uninstalled the old version, do these steps in one session, without a restart of the app between them:
1. Press `Cmd/Ctrl + K` and run **Reload desktop plugins**.
2. In **Capabilities**, **Plugins**, uninstall the entry `desktop-plugin`. This is the old version.
3. Switch **Sidebar Navigator** on.

**If you installed 0.12.x with `hermes plugins install`:**
1. Run `hermes plugins update ha-sidebar-navigator` in a terminal.
2. For an install from the catalogue, Hermes lists what is new (one tool and three hooks) and asks **Apply this update?** Answer `y`. The automatic update does not apply this version, because it cannot ask you.
3. Run `hermes plugins enable ha-sidebar-navigator`, if you did not enable it before.
4. Restart Hermes, and then do steps 2 and 3 of the installation above.

**If you copied 0.12.x by hand into `~/.hermes/plugins/ha-sidebar-navigator`:** copy the new files over the old ones, and then do steps 3 and 4 above.

**If you copied 0.12.x by hand into `~/.hermes/desktop-plugins/ha-sidebar-navigator`:** delete that folder first. Desktop does not replace it, and it shows no error.

---

## Screenshots
The images under `docs/images/` were taken before v0.10.0 and do not show the All agents tab, the live activity summary bar, the row status icons, or the Decisions and Notes tabs.

## Architecture & Compatibility
- **Runtime:** Native ESM loaded by Hermes Desktop via `@hermes/plugin-sdk`.
- **Versions:** see [CHANGELOG.md](CHANGELOG.md). The catalogue entry (`plugin-catalog/ha-sidebar-navigator.yaml`) is a reference copy of the pin on `NousResearch/hermes-agent`; it names an earlier commit because a file cannot hold its own commit hash.
- **Styling:** Adheres strictly to Hermes host theme tokens (`var(--ui-text-*)`, `var(--ui-bg-*)`, `var(--chrome-action-hover)`).
- **Data:** see [What is stored](#what-is-stored-and-what-goes-to-your-model-provider).
- **Security:** no self-updating code, and no request to a service outside Hermes. Question catching, which reads chat text, is off until you switch it on.
- **Hermes internals:** the server half reads two values that Hermes does not document for plugins (`gateway.session_finite` and `gateway.session_surface`). They tell a script and a live voice call from a message that you typed. If a later Hermes removes them, the trail keeps no more answers, and questions from command-line chats are not caught. All other features continue to work.
- **Requirements:** Hermes 0.21.1 or later. Archive needs 0.21.6, and the answers in the trail need 1.0.3.
- **License:** MIT.
