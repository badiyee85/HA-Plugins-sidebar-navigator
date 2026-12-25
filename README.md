# HA-Plugins-sidebar-navigator

![Hermes Sidebar Navigator](docs/images/banner.png)

Session tools for **Hermes Desktop** that the official sidebar does not have: one flat list of the newest chats from **all agents**, a **live activity summary line**, a **state picture** on each row, a **YOLO zap** that turns approval prompts off for one chat, colour-coded **tags**, **saved views**, bulk actions, a per-agent **Timeline**, a **Decisions** tab with what waits on you, and **Notes**.

> **Status (v3.1.0):** Navigator has two halves in one plugin: the sidebar, and a server half for **Decisions** and **Notes**. Version 3.1.0 adds row states and the YOLO zap, and it fixes faults. **The zap turns off the approval prompts of one chat with one click:** read [YOLO](#yolo-no-approval-prompts-for-one-chat) before you use it. [CHANGELOG.md](CHANGELOG.md) says what is new, and [docs/FEATURES-ONE.md](docs/FEATURES-ONE.md) lists each feature with its test. **Do you have 0.12.x from the Desktop app? Uninstall it first, then install 3.1.0:** see [Update from 0.12.x](#update-from-012x).

---

## Report a problem or ask for a feature
Something is wrong, or something is missing? [Send a short report](https://github.com/badiyee85/HA-Plugins-sidebar-navigator/issues/new?template=feedback.yml). It takes a minute and you need a GitHub account. Complaints are welcome.

## What this plugin adds
| Feature | Official Desktop v1.0.0 | This plugin |
|---|---|---|
| Show all sessions in a project | Yes, in both shells | Yes (also inner-scrolling, up to 2,000) |
| Flat newest-first list of recent chats | Classic shell only ("Show all profiles", then group by date). The new (default) shell has none. `⌘K` lists the 200 newest chats from all agents. | **Yes (v0.10):** the **All agents** tab (every agent, one list) and the **Timeline** (one profile). Both put the newest *activity* first. |
| Live activity summary line & row states | Status dot per row, folded-group rollup, and focused-chat cache pill; no global summary bar for active agents, subagents or hot caches. | **Yes:** a live summary bar (`needs you`, `agents`, `running`, `subagents`, `bg`, `hot`, `live`), a state picture and a last-turn mark on each row, a background badge and a hot-cache flame. |
| Session tags and tag filter | No (requests and a stale pull request exist upstream) | Yes |
| Saved views | No | Yes (Projects and Timeline, per profile) |
| Bulk select with tag, move, archive, delete | No (open pull request #162102) | Yes, one profile at a time (overlaps the catalogue plugin `finder`) |
| Decisions: what waits on you, one-click answers, and how each question ended | No | Yes: the **Decisions** tab, the "needs you" sprite on rows and the **Asked me** filter |
| YOLO (no approval prompts) for one chat | For the open chat only: `⌘K` "Toggle yolo" or `/yolo` (both shells; source read at `064c0c9df2`, 2026-12-24). The status bar menu changes the approval mode of the whole agent. | Yes: a zap on **each chat row**, one click, also for a chat that is not open |
| Notes with timers, private or tied to one chat | No | Yes: the **Notes** tab |

Checked against Hermes `main` (2944df72c9) on 2026-12-09. Re-checked on 2026-12-13 (`49b097db1c`) and 2026-12-15 (`7ef8f89827`) by commit titles only: no sidebar commit adds a flat all-agents recents list, a global live summary bar, or title-suffix status badges. Re-check this table before any new work. Every "official Desktop" claim must name the shell it holds in.

## How it works
**Sidebar Navigator** is one plugin folder with two halves. It does not change core files.
- The **desktop half** is the sidebar. It runs on `@hermes/plugin-sdk`.
- The **server half** runs in Hermes. It keeps your decisions and notes, and it reads the recent chats without automatic runs.

Without the server half, the chat views work, and the Decisions and Notes tabs do not show.

**Browse**
- **All agents, recent (v0.10):** one flat list of the newest chats from every agent, newest activity first, each row tagged with its agent. It needs a Desktop that has `host.listPersistedSessions` (v1.0.0 and later). It makes **one read per machine** (more only for a machine with over 500 chats, see below) straight from `state.db` (Desktop may answer each read with every connected machine's chats; each chat is still listed once, under the machine that owns it): it never dials an agent's gateway. It reads again every 60 seconds while it shows, when the window gets focus, after a chat turn in this window, and when you press Refresh. The Desktop read gives the 500 newest-*created* chats per machine, so for the focused agent Navigator's server half adds a second read of its 500 most recently active chats with cron and one-shot runs removed first. When a machine has more than 500 chats, Navigator also reads each agent there by itself, and an answer is used again for 5 minutes. An agent with more than 500 chats of its own is asked through its server half. That works only on the machine of the chat in focus, and for at most 9 agents beside the one in focus, because Hermes keeps one process for each of them. The panel names an agent whose old, resumed chats may still be missing. Archived chats, empty chats and worker/cron sessions are left out, as in the official recents. Bulk select and saved views belong to one agent, so they are off in this tab.
- **Timeline order (v0.10):** the Timeline now keeps newest *activity* first. Before, it sorted by the time a chat was created, so a chat you resumed today sank below newer, quieter ones.
- **Every chat in the Timeline (v3.1):** the Timeline lists the open chats and the closed ones, also when a profile has hundreds of empty automatic runs. A note shows when an older chat can be missing.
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
- **Live Activity Summary & Row Icons (v0.11–v0.12, changed in v3.1):** A compact live summary line below the search bar shows current work at a glance (`N needs you · N agents · N running · N subagents · N bg · N hot · N live`), and each matching row on the active agent shows its state sprite (see below) and title-suffix icons for **background processes** (with live count) and a **hot prompt cache** (an orange flame: tall = more than 50 minutes left, medium = 10 to 50, ember = less than 10; the minutes show on hover). Powered by `session.active_list`, `subagent.roster` and `host.status()`, polled every 10 seconds while Navigator is open, and by the usage events the Desktop already receives (the hot-cache flame). The poll sends no per-session request and never calls `session.usage`, which also refreshes the Nous account. It never dials idle agents.
- **State sprites (v3.1):** one small picture at the start of a row says what the chat does, the most urgent state first: **amber triangle with a question mark** = it needs you, **blue and purple figures that dig** = it works with subagents, **blue foreman with a purple jackhammer** = only subagents work, **blue runner** = it works. (The **dim Zz** for a silent turn is off for now: Hermes gives no time of the last output.) When nothing happens now, it says how the last turn ended: **dim hand** = it was stopped, **red octagon** = it failed, **green dancer** = it is complete and the prompt cache still has more than 50 minutes. Navigator knows this only for chats that this Desktop opened since its start. Blue is always the main agent, and purple is always a subagent. A number beside it counts the subagents, or the questions that wait on you. Hover to read the state in words. An idle chat, and a chat of an agent that Navigator does not watch, keep the status dot. The sprites replace the old icons for needs you, quiet and subagents, and they stand still when your system asks for reduced motion.
- **Live Status (v0.4, fixed in v0.10.2, expanded in v0.11):** Each session row wears Desktop's own status dot (covering chats on the machine the window is connected to, local or remote). A row with a state sprite shows the sprite in the place of the dot. A row with only background work also shows the moving activity arc. A chat on another connected machine shows a neutral dot.
- **Profile Identity Badges (v0.5):** A coloured profile glyph sits beside the status indicator so you can tell which profile a session belongs to.

**YOLO: no approval prompts for one chat**
- **One click on the zap of a row** turns YOLO on for that chat, and one more click turns it off. While it is on, Hermes runs the commands of that chat **without approval prompts**. There is no confirm dialog. Only that chat changes: not the other chats, not the agent, not the config. Hermes still blocks what it never allows. A prompt that already waits stays.
- **It stays on.** Hermes keeps the setting with the chat. It is still on when you open the chat tomorrow, until you turn it off.
- **What the zap shows:** filled = on. Dashed = not read: it can be on or off (a click turns it on). Plain = off, read from Hermes just now; after 10 seconds it is dashed again, because another window can change it and Hermes does not always say so. Filled and dim = approval prompts are off for the whole agent (`approvals.mode: off`), so the button is disabled. After a start of Desktop, a zap is dashed until Hermes sends an event for that chat or you click.
- **A chat that is not open:** Navigator opens it for a moment and closes it again, with the same effect as Rename (see below). For a chat of another agent, this can start the backend of that agent.
- **Limits:** the zap needs Hermes 0.21.5 or later. On an older one it changes nothing, is disabled and says why. If a person started a shared gateway by hand with `--yolo` or `HERMES_YOLO_MODE=1`, Hermes runs all commands without asking, and no answer of Hermes shows it. After a click that turns YOLO off, the zap is then plain (off) for 10 seconds, and that is wrong. A gateway that Hermes starts itself does not have this problem. On a shared gateway, Desktop does not hear of the change in a chat that is open. `⌘K` then shows the old state, and one `/yolo` can repeat the change and not undo it, until the next event of that chat. Use the zap to turn it off.

**Act (right-click menus)**
- **Session menu:** New window, Rename, Pin, Mark unread, Appearance (colour), Copy ID, Tags, Branch, Export (JSON), Move to project, Archive, Delete.
  Pin and colour also update the real sidebar for the profile Desktop is currently showing (through `host.sessions`); for other profiles they are remembered by the Navigator only. The Navigator row draws them itself: an unread chat has a bold title, and a coloured chat has a small colour bar beside its status dot. Opening a chat from Navigator removes its unread mark.
- **Where chooser (v0.7):** *New session (choose location)…* on sessions, project cards, and the Navigator background opens a dialog to start a session in Home or any project, with a project filter. From a row it lists the projects of that row's agent and machine. In All agents, the header **+** and the background item are off, because that view shows no profile; a row's own item works there.
- **Delete:** Delete asks first. It closes a chat that is open but idle, because Hermes does not delete an open chat. A chat that is still at work is not deleted. This is also so on a shared gateway, and for a chat that was compacted or reset. There, a Delete removes the whole chat, also the part before the compaction or the reset.
- **Archive:** Archive (one chat or in bulk) uses Hermes' own archive flag, so the chat moves to Desktop's Archived chats and you can restore it there. It also unpins the chat, as Desktop's own Archive does. A chat that is still at work is not archived. Archive needs Hermes 0.21.6 or later; an older one shows an error and changes nothing. Versions before 0.12.2 hid the chat instead, and those chats stay hidden.
- **Export and Rename of a chat that is not open:** Navigator opens the chat on its backend for a moment and closes it again. Hermes marks a closed chat as ended. The chat stays in your lists and you can continue it, but `hermes sessions prune` deletes old chats that are marked ended. A chat that is open is not closed. Archive does not mark a chat ended. If a shared backend asks for it, Archive, Branch, Move and Delete open the chat first. Hermes keeps messaging and API chats as read-only history on a shared backend: you cannot rename, branch or move them, and Navigator says so.
- **The same chat in two profiles:** a copy of a profile can have chats with the same id. If such a chat is open in the other profile and not in the profile of the row, Rename, Export, Delete, Move and the zap change nothing, and a message says that the other chat must be closed first. If both are open, Rename and Export go to the chat of the row, and the others change nothing. To know whose chat is open, Navigator asks Hermes and opens nothing. Hermes 0.21.5 or older cannot answer that, so there Navigator opens the chat of the row for a moment to compare.
- **Project menu:** New session, Open Cockpit, Copy path.
- **Bulk actions (v0.8):** Click the checklist button in the header to enter select mode, tick sessions (or the shown rows of a project / of the Timeline with the header checkbox; rows behind **Show more** are not ticked), then **Tag…**, **Move…**, **Archive**, or **Delete** them in one go. Delete closes a chat that is open but idle first. Selection is scoped to one profile at a time. The bar says how many ticked chats do not show. Sessions with a turn in flight are skipped (the gateway of that profile says which ones run; if it does not answer, nothing is changed), delete asks first, and anything that fails stays selected so you can retry.

**Decide (Decisions tab)**
- **What it shows:** open questions and permission requests that timed out, and below them the trail of how each earlier one ended. With catching on, the trail also shows your own words: your answer, or only "Your next message" when nobody marked that message as the answer. It keeps the words only of a message that you send from Hermes Desktop.
- **Your next message counts:** a question that got a later message from you in its chat says **Your next message came after this**. That message is not always a reply to the question: it can have waited while the agent was at work. **Done** closes it. A reply alone never removes a question that an agent put here.
- **One-click answers:** a button opens the chat and puts the answer in its message box. You read it and send it. If the box holds a message that you have not sent, that message stays, and the answer is copied instead.
- **One agent at a time:** Decisions and Notes belong to the agent of the chat in focus. When you open a chat of another agent, both tabs change to that agent.
- **Question catching is off by default.** An agent can put a question here with its own tool. The switch **Catch questions from chats** also collects the questions that an agent left open in a chat. For this, Navigator reads your chats. Read [What is stored](#what-is-stored-and-what-goes-to-your-model-provider) before you switch it on.
- **Mark and filter:** a chat with an open question has the amber sprite, and **Asked me** shows only those chats.

**Note (Notes tab)**
- Write short notes with a timer (1 hour, 1 day, 7 days, or keep), as pages or as a list. Export them as JSON. Delete asks first, because a deleted note does not come back.
- A note is private. You can tie it to one chat. The agent of that chat sees it only after you switch note sharing on and confirm the dialog.

## What is stored, and what goes to your model provider

| Data | Where | Default |
|---|---|---|
| Tags, pins, colours, unread marks, saved views | The plugin's own storage in the Desktop app, on this computer | Only what you set |
| Parked questions, timed-out requests, notes, the trail and the settings | The folder `navigator-decisions/` in the Hermes home of that agent | The tool of the agent can park questions. Your notes are there when you write them. |
| Your later messages in a chat with an open question | The same folder | **Off.** Only while **Catch questions from chats** is on |
| The YOLO setting of a chat | Hermes keeps it with the chat | **Off.** It changes only when you click the zap |
| How the last turn of a chat ended, and the YOLO state that a row shows | The memory of the Desktop app only | Gone after a restart of the app |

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

### Update from 3.0.0

The plugin id, the folder and the stored data do not change, and no tool or hook is new.
- If you installed with `hermes plugins install`: run `hermes plugins update ha-sidebar-navigator`, restart Hermes, and then run **Reload desktop plugins**.
- If you installed in the Desktop app: use **Update** if the app shows it. If it does not, uninstall **Sidebar Navigator** and install it again. Your marks and the folder `navigator-decisions/` stay.

### Update from 0.12.x

Your tags, pins, colours, unread marks and saved views stay in each case below. The plugin id did not change, and an uninstall does not delete the marks.

**If you installed 0.12.x in the Desktop app: uninstall it first.** The app shows no Update button for that version. If you install 3.1.0 without the uninstall, the app continues to run the old version, and its Plugins page shows the error `duplicate id "ha-sidebar-navigator"`. The reason is that 0.12.x has no server half, so the app keeps it in another folder than 3.x.
1. Open **Capabilities**, then **Plugins**, and uninstall **Sidebar Navigator**.
2. Install 3.1.0.
3. Make sure that **Sidebar Navigator** is on in **Capabilities**, **Plugins**.
4. Restart Hermes if the Decisions tab does not show.

If you installed 3.x before you uninstalled the old version, do these steps in one session, without a restart of the app between them:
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
The images under `docs/images/` show version 3.1.0 in the Hermes web app, not in a Desktop window. All chats, projects, questions and tags in them are invented, and a scripted model made the chat turns.

## Architecture & Compatibility
- **Runtime:** Native ESM loaded by Hermes Desktop via `@hermes/plugin-sdk`.
- **Versions:** see [CHANGELOG.md](CHANGELOG.md). The catalogue entry (`plugin-catalog/ha-sidebar-navigator.yaml`) is a reference copy of the pin on `NousResearch/hermes-agent`; it names an earlier commit because a file cannot hold its own commit hash.
- **Styling:** Hermes host theme tokens (`var(--ui-text-*)`, `var(--ui-bg-*)`, `var(--chrome-action-hover)`). One exception: the state pictures and the flame have fixed colours, because the colour is the code.
- **Data:** see [What is stored](#what-is-stored-and-what-goes-to-your-model-provider).
- **Security:** no self-updating code, and no request to a service outside Hermes. Question catching, which reads chat text, is off until you switch it on. The zap can turn the approval prompts of one chat off, only when you click it.
- **Hermes internals:** the server half reads two values that Hermes does not document for plugins (`gateway.session_finite` and `gateway.session_surface`). They tell a script and a live voice call from a message that you typed. If a later Hermes removes them, the trail keeps no more answers, and questions from command-line chats are not caught. All other features continue to work.
- **Requirements:** Hermes 0.21.1 or later. The YOLO zap needs 0.21.5, Archive needs 0.21.6, and the answers in the trail need 1.0.3.
- **License:** MIT.
