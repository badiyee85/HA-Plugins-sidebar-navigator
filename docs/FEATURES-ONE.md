# Features of the one Navigator (3.1.0)

Each row is a feature or a repair that a user can see, with one test that proves it in the merged tree.
Origin: `public` = the 0.x line up to 0.12.2. `preview` = the 2.0.0 preview line up to preview.12, which was not published.
`both` = both lines had it, and the stronger behaviour stays. `3.0.0` = new in the merge. `3.1.0` = new in 3.1.0.
Test files are under `tests/`. `tests/features-doc.test.mjs` fails when a row names a test that does not exist.

## Browse

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 1 | All agents: one list of the newest chats of every agent, one read for each machine | public | `all-recent.test.mjs` | All agents: one read per machine, merged newest first, no gateway dialled |
| 2 | All agents: each chat shows once, under the machine that owns it | public | `all-recent.test.mjs` | each chat shows once, under its own machine |
| 3 | All agents: a machine that fails is named, and the others still show | public | `all-recent.test.mjs` | one machine failing does not hide the others, and says which failed |
| 4 | All agents: empty, archived, worker and cron chats stay out | public | `all-recent.test.mjs` | archived, empty, worker and cron chats stay out; duplicates collapse |
| 5 | All agents is the first view, also when Desktop adds the function late | both | `restore-bugs-view-default.test.mjs` | B11: a host that gets listPersistedSessions after the module loaded opens on All agents |
| 6 | All agents reads again every 60 s while it shows, and on window focus | preview | `recent-window.test.mjs` | All agents reads again while it shows, and when the window gets focus |
| 7 | All agents reads again after a chat turn, at most once each 10 s | preview | `recent-window.test.mjs` | a chat turn in this window reads the list again, at most once each 10 s |
| 8 | An old chat that was used today shows: the server route removes automatic runs before the limit | preview | `recent-window.test.mjs` | the server read adds a chat that the newest-created window leaves out |
| 9 | The server route `/sessions/recent` gives the chats of the request's own agent only | preview | `python/test_recent_sessions.py` | test_a_request_for_one_profile_gets_the_chats_of_that_profile_only |
| 10 | An old chat that was used today shows for every agent, with a bound on the reads | 3.0.0 | `recent-each-agent.test.mjs` | X1 an old chat of each agent shows, read once per agent on its own connection |
| 11 | All agents follows every action that changes a chat | both | `all-recent-refresh.test.mjs` | G1 every action that changes a chat also refreshes the All agents list |
| 12 | A deleted chat does not come back from a read in flight | preview | `deleted-chat-lists.test.mjs` | a list read that was in flight during a Delete does not bring the chat back |
| 13 | Projects: project cards with their chats, real backend shapes | public | `live-backend.test.mjs` | the Navigator list calls return the shapes the plugin reads |
| 14 | Timeline: stored history from a standalone and from a shared gateway | public | `timeline-session-list.test.mjs` | canonical wire: the Timeline lists stored history, not only the open sessions |
| 15 | Timeline: newest activity first | public | `live-backend.test.mjs` | the real gateway lists a resumed old chat first; sorting by started_at would bury it |
| 16 | Timeline: a note when the 500-chat limit is reached | preview | `restore-bugs.test.mjs` | B8: a Timeline read that hits the 500-chat cap says that older chats are not listed |
| 17 | Timeline and long lists: one page of rows, and Show more | public | `timeline-perf.test.mjs` | Timeline mounts one page of rows, not every session |
| 18 | Timeline is loaded before you open it (Projects and Timeline only) | both | `route-catalog-perf.test.mjs` | opening the Navigator on All agents starts no Timeline prefetch |
| 19 | Fast reads on a remote Desktop: no wait for the machine list | public | `route-catalog-perf.test.mjs` | a read never waits for the roster lookup |
| 20 | Browse profile selector (profile and connection) | public | `profile-routing.test.mjs` | route-aware transport never silently falls back to the active gateway |
| 21 | The real backend reason shows when a profile does not load | public | `browse-error.test.mjs` | browse errors name the profile and surface the backend reason |
| 22 | One click opens a chat on its own agent | public | `profile-routing.test.mjs` | session opening activates the exact owner without enabling aggregate scope |
| 23 | Full page with a Close button, docked pane without one | public | `timeline-perf.test.mjs` | the full-page Navigator has a close button; the docked pane |
| 24 | Readable theme colours for the active tab and a ticked box | public | `segmented-control-theme.test.mjs` | the active Projects / Timeline tab uses the Desktop active-control colours |

## Find

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 25 | Search in title, preview and id, with `#tag` | public | `session-tags.test.mjs` | matchesSessionFilter matches both required tags and text |
| 26 | Tags with colours, 16 for each chat | public | `session-tags.test.mjs` | addSessionTag and removeSessionTag mutate session list properly |
| 27 | Tag filter bar | public | `session-tags.test.mjs` | getAllRouteTags aggregates unique sorted tags |
| 28 | Saved views: name a filter, apply it, save it again, delete it | public | `saved-views.test.mjs` | SavedViewsBar chips apply their view, mark the active one, and delete on × |
| 29 | Pinned filter in All agents, remembered | preview | `pinned-filter.test.mjs` | AllRecentBrowser with pinnedOnly filters to pinned chats across all agents |
| 30 | Asked me filter: only chats with an open question | preview | `decisions.test.mjs` | Asked me keeps only chats with a waiting question; a row shows the asking sprite with the count |

## See

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 31 | Live activity bar: needs you, agents, running (the quiet count is off since 3.1.0), subagents, bg, hot, live | public | `live-activity.test.mjs` | LiveActivityBar renders active counts, idle state, scope label, and theme tokens |
| 32 | Icons on rows: background processes and hot cache (the state itself is the sprite, row 120) | public | `live-activity.test.mjs` | SessionStatusIcons renders the background icon with theme tokens and the hot-cache flame; the state itself is the sprite |
| 33 | Hot prompt cache: a flag from the usage events | public | `live-backend.test.mjs` | the plugin reads the warmth that the real gateway producers send |
| 34 | The live poll makes no account request | public | `live-backend.test.mjs` | the live activity poll makes no Nous account request, however many sessions are live |
| 35 | Desktop's own status dot, also on a remote Hermes | public | `session-status-live.test.mjs` | a chat on the remote machine the window is connected to shows the official status dot |
| 36 | Activity arc, and a stable row on focus change | public | `session-row-hooks.test.mjs` | SessionRow calls the same hooks whether or not its session is the focused one |
| 37 | Rows and cards work on a Desktop without the busy map | preview | `session-row-hooks.test.mjs` | SessionRow and ProjectCard read no missing store on a Desktop without busyBySession |
| 38 | Profile badge on rows | public | `profile-glyph.test.mjs` | ProfileGlyph renders initial uppercase letter with role and labels |
| 39 | Unread chats have a bold title | preview | `restore-bugs.test.mjs` | B3: Mark as unread draws a mark on the row, and Mark as read takes it away |
| 40 | Coloured chats have a colour bar on every agent of the machine | preview | `restore-bugs.test.mjs` | B4: an Appearance colour is drawn on a row of the window’s machine, on any agent |
| 41 | Question badge on rows in every view | preview | `restore-bugs.test.mjs` | B7: a chat with a question that waits on the user has its mark in the Timeline and in a project card |

## Act on one chat

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 42 | Full row menu, one list for every view | both | `v2-shell.test.mjs` | row menu: the full v1 menu is back |
| 43 | New window | public | `restored-menus.test.mjs` | New window opens the chat on its own route with intent |
| 44 | Rename, for an open and for a stored chat | public | `live-backend.test.mjs` | rename persists on a stored session and leaves no live runtime behind |
| 45 | Rename and Archive of a chat that is live in another window of a shared backend | public | `borrowed-runtime.test.mjs` | E4 a chat that is live elsewhere and needs a resume here is not closed |
| 46 | Pin and Unpin, mirrored to the sidebar on the active agent | both | `plugin-storage.test.mjs` | pin: active profile also pins the real sidebar row; other profiles stay navigator-only |
| 47 | A pin on a chat of another agent stays, and Desktop gets it when that agent shows | 3.0.0 | `pinned-filter.test.mjs` | M1 a pin on a chat of another agent stays when that agent shows, and Desktop gets it once |
| 48 | Mark as unread and as read | public | `restored-menus.test.mjs` | Mark as unread stores the mark for this route, and the menu then offers Mark as read |
| 49 | Opening a chat removes its unread mark | preview | `restore-decisions.test.mjs` | opening a chat from its row removes the unread mark |
| 50 | Appearance (colour) | public | `restored-menus.test.mjs` | Appearance stores the colour per route and mirrors it to the sidebar of the active agent |
| 51 | Copy ID and Copy path | public | `plugin-storage.test.mjs` | copyText prefers ctx.os.writeClipboard, falls back to the web clipboard, then reports failure |
| 52 | Tags dialog | public | `storage-full-marks.test.mjs` | tag dialog with full storage: add and remove tell the user, and the shown tags are the stored tags |
| 53 | New session in a project starts in the project folder | public | `live-backend.test.mjs` | a project session starts in the project folder even when the profile sets another terminal.cwd |
| 54 | New session (choose location): from rows, cards, header and background | public | `where-dialog-menu.test.mjs` | the background "New session (choose location)…" opens the chooser on the chosen profile |
| 55 | The location dialog lists the folders of the machine that it starts on | both | `where-route.test.mjs` | C1 the location dialog lists the folders of the machine that it starts the session on |
| 56 | In All agents, + does not act on a hidden profile | preview | `restore-bugs.test.mjs` | B5: in All agents, + and the background |
| 57 | Branch | public | `live-backend.test.mjs` | branch creates a real stored copy with the same transcript and opens it |
| 58 | Export as JSON | public | `live-backend.test.mjs` | export reads the real transcript of a stored session, and of an open one |
| 59 | Export and Rename do not end a chat that a person opened meanwhile | both | `borrowed-session.test.mjs` | Export: a chat that a person opens during the export stays open (real gateway) |
| 60 | Move to project, with the projects of the row’s own agent | both | `v2-shell.test.mjs` | v2 Move to project lists the agent’s other projects and moves the chat on its own route |
| 61 | Archive archives, and does not hide or end the chat | both | `live-backend.test.mjs` | Archive does not mark a chat ended; Export and Rename of a chat that is not open do |
| 62 | Archive also unpins the chat | preview | `archive-button.test.mjs` | pinned: an archived pinned chat leaves the list and is unpinned |
| 63 | Row Archive refuses a chat that is still at work | preview | `live-backend.test.mjs` | the row Archive leaves a chat at work alone, says so, and archives it when the turn ends |
| 64 | Archive on an old Hermes shows an error and hides nothing | both | `archive.test.mjs` | A4 a Hermes without session.archive: an error shows and the chat is not hidden instead |
| 65 | Delete asks first, and removes Navigator’s marks of the chat | preview | `live-backend.test.mjs` | row Delete removes the chat’s tags, pin, colour and unread mark; another chat keeps its own (real gateway) |
| 66 | Project menu: New session, Open Cockpit, Copy path | public | `restored-menus.test.mjs` | project menu: Open Cockpit navigates to the project, Copy path copies its folder |

## Act on many chats

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 67 | Select mode, for one profile at a time | public | `bulk-selection.test.mjs` | selection reducers keep ids scoped to one route |
| 68 | Select all ticks only the rows that show | preview | `restore-bugs.test.mjs` | B1: "Select all" in the Timeline ticks only the rows that show |
| 69 | The bar counts ticked chats that do not show | preview | `restore-decisions.test.mjs` | ticked chats that are not in the list are counted in the bar and in the Delete question |
| 70 | A row Archive or Delete removes the tick | preview | `archive-button.test.mjs` | row Archive of a ticked chat drops it from the bulk selection (real gateway) |
| 71 | Bulk Tag | public | `bulk-selection.test.mjs` | bulkTag adds and removes in one pass and respects the per-session cap |
| 72 | Bulk Move | public | `live-backend.test.mjs` | bulk move changes the working directory of every selected session |
| 73 | Bulk Archive | both | `live-backend.test.mjs` | bulk archive archives (not hides) the sessions in the real store |
| 74 | Bulk Delete, also of a chat that is open but idle | public | `live-backend.test.mjs` | bulk delete removes stored sessions, also one that is open but idle; one at work stays, and stays selected |
| 75 | Running chats are skipped, on every kind of route | both | `bulk-running.test.mjs` | bulk actions skip a chat with a turn in flight on a |
| 76 | Nothing changes when the running chats cannot be read | both | `bulk-running.test.mjs` | B3 when the running chats cannot be read, a bulk action changes nothing and says so |
| 77 | Failed and skipped chats stay selected | public | `bulk-selection.test.mjs` | bulkMutate keeps failed and skipped sessions selected so they can be retried |

## Decisions

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 78 | Decisions tab: open questions and approvals, then the trail | preview | `decisions.test.mjs` | panel: open cards first, then the trail with honest labels |
| 79 | One-click answer: the text goes to the message box, nothing is sent | preview | `decisions.test.mjs` | a button opens the chat and puts the text in its message box (nothing is sent) |
| 80 | A click is recorded as the answer | preview | `python/test_engine_history.py` | test_each_click_kind_is_recorded_with_the_tail_stripped |
| 81 | Questions at the end of a reply are caught after a quiet time | preview | `python/test_engine_catch.py` | test_turn_end_catches_questions_hidden_until_the_chat_goes_quiet |
| 82 | A reply of the user in the chat clears them; a turn that Hermes starts by itself does not | preview | `python/test_engine_turns.py` | test_an_automatic_turn_leaves_the_open_question |
| 83 | Timed-out approvals and unanswered forms are caught | preview | `python/test_engine_backend.py` | test_hook_parks_a_timed_out_approval_once_linked_to_the_turn |
| 84 | Agent tool `navigator_decision`: park, list, settle | preview | `python/test_engine_navigator.py` | test_tool_parks_a_question_with_pick_choices_reason_and_project |
| 85 | Clear trail | preview | `python/test_engine_stage3.py` | test_clear_history_truncates_keeps_0600_and_records_nothing |
| 86 | The older Pad plugin is shown while it is enabled, and never written | preview | `decisions-source.test.mjs` | fail safe: a failed, old or odd /health keeps the Pad path |
| 87 | One-way import of the Pad store | preview | `python/test_engine_navigator.py` | test_import_brings_open_items_open_and_history_closed |
| 88 | Without the server half, the chat views work as before | preview | `decisions.test.mjs` | shell: no API (another agent, or no server half) = no tabs, chats as before |
| 89 | The command line `navctl` | preview | `python/test_engine_backend.py` | test_navctl_and_rest_share_one_store |
| 90 | Question catching is off by default: no hook reads chat text | 3.0.0 | `python/test_engine_catch_switch.py` | test_off_by_default_no_hook_reads_chat_text_or_stores_anything |
| 91 | One switch in the Decisions tab | 3.0.0 | `catch-switch.test.mjs` | the switch shows on an empty and on a filled Decisions tab, with what it reads |
| 92 | The same switch in navctl and REST | 3.0.0 | `python/test_engine_catch_switch.py` | test_navctl_and_rest_use_the_same_switch |

## Notes

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 93 | Notes tab: pages and list, with timers | preview | `notes-tab.test.mjs` | TTL choices are 1h / 1d / 7d / Keep; new, retime, edit and delete call the engine |
| 94 | Export notes | preview | `notes-tab.test.mjs` | export: downloads a .json when a document exists, else copies the JSON |
| 95 | A note can be tied to one chat | preview | `python/test_engine_notelink.py` | test_linked_note_reaches_its_own_chat_only |
| 96 | Sharing with the agent is off until the user confirms a dialog | preview | `notes-tab.test.mjs` | consent dialog: says what is sent; confirm writes consent, cancel does nothing |
| 97 | Every chat sees every item only after a second dialog | preview | `python/test_engine_scope.py` | test_hand_edited_all_without_consent_stays_session |

## Marks and storage

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 98 | Marks are kept for each profile, only in the plugin’s own storage | public | `plugin-storage.test.mjs` | tags are scoped per profile route inside ctx.storage |
| 99 | Another window’s change shows | public | `timeline-perf.test.mjs` | another window's storage event refreshes the tags; unrelated keys do not |
| 100 | With full storage, a change shows an error and is not reported as saved | both | `storage-full.test.mjs` | D1 bulk tag with full storage shows an error, not a success, and shows no tag |
| 101 | Tags from before 0.8.1 are imported, and the only copy is never lost | both | `storage-full.test.mjs` | D3 an import of old tags that does not fit keeps the old copy, shows the tags and tries again |
| 102 | A user of 0.12.2 keeps every mark | 3.0.0 | `carry-over.test.mjs` | a user of the public 0.12.2 keeps every mark, and nothing is written at the start |
| 103 | A user of the 2.0.0 preview keeps every mark | 3.0.0 | `carry-over.test.mjs` | a user of only the preview keeps every mark, for each agent, and the preview’s copies stay |
| 104 | Decisions, notes and settings of the preview stay in place | 3.0.0 | `python/test_engine_catch_switch.py` | test_the_preview_data_stays_where_it_is |

## Commands and packaging

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 105 | Palette: Recent Chats From All Agents, Pinned Chats, Open | both | `v2-shell.test.mjs` | the plugin registers under the public identity: id, route, palette ids and labels |
| 106 | One plugin folder that `hermes plugins validate` accepts | 3.0.0 | `python/test_one_folder.py` | test_hermes_plugins_validate_passes_without_a_registration_warning |
| 107 | The install commands in the README work | public | `live-backend.test.mjs` | the install commands in the README are accepted by Hermes and name this plugin |

## Answers in the trail

| No. | Feature or repair | Origin | Test file | Test |
|---|---|---|---|---|
| 108 | The trail keeps the user's next message with each closed question | 3.0.0 | `python/test_trail_answers.py` | test_the_next_message_of_the_user_stays_with_a_closed_question |
| 109 | Only what the user typed is kept, and nothing that looks like a secret or names one (not complete) | 3.0.0 | `python/test_trail_answers.py` | test_a_reply_that_looks_like_a_secret_is_not_stored |
| 110 | The agent marks which reply was the answer, and cannot give the words | 3.0.0 | `python/test_trail_answers.py` | test_the_agent_cannot_give_the_words |
| 111 | A trail row shows the answer or the next message, with the whole text | 3.0.0 | `trail-answers.test.mjs` | a long message is short on the screen, and the whole text is one click away |
| 112 | "Your next message came after this" and Done on an open question | 3.0.0 | `trail-answers.test.mjs` | an open question with a later reply says so and has Done; without one it has neither |
| 113 | The same in real agent turns, with the real secret check | 3.0.0 | `live-backend.test.mjs` | ask, reply, settle in real agent turns: the trail shows the stored words of the user (real agent, stand-in model) |
| 114 | Words are kept only of a message that Desktop sent; the TUI and the command line give the fact only | 3.0.0 | `python/test_trail_answers.py` | test_without_a_known_signal_only_the_reply_is_noted |
| 115 | The same with a real gateway process and real clients | 3.0.0 | `live-backend.test.mjs` | the trail keeps words only of a turn that Desktop sent (real gateway process, real clients) |
| 116 | Timeline: the open chats of a shared gateway show, once each | 3.1.0 | `live-backend.test.mjs` | an open chat is in the Timeline, once, also after it closes, is compacted or is reset |
| 117 | Timeline: empty automatic runs do not push old chats out | 3.1.0 | `timeline-every-chat.test.mjs` | empty automatic runs do not push old chats out: the server half fills the Timeline |
| 118 | One-click YOLO (no approval prompts) for one chat on each row | 3.1.0 | `row-yolo.test.mjs` | Y1 a chat row has one zap on the title line, after the status icons |
| 119 | The same with real gateways: only that chat, and it stays on after a close | 3.1.0 | `row-yolo-live.test.mjs` | Y4 Y10 a shared gateway: on for that chat only, also after it closes, and a real turn runs without a question |
| 120 | One sprite for the state of a chat: needs you, crew, helpers, working, stopped or failed, done (quiet is off) | 3.1.0 | `state-sprites.test.mjs` | S1 the priority table: one sprite at most, for the most urgent state |
| 121 | "Only subagents run" is a real state | 3.1.0 | `state-sprites.test.mjs` | S3 a real turn that starts a subagent and ends: Hermes says idle and counts the subagent, and the row shows the helpers |
| 122 | Hot prompt cache as a flame with three sizes | 3.1.0 | `cache-flame.test.mjs` | L1 three sizes by the time that is left: the limits at 50 and 10 minutes, and no flame when cold |
| 123 | How the last turn ended: done, stopped by the user, failed | 3.1.0 | `last-turn.test.mjs` | L3 L4 L5 L8 L9 L12 L13 the end of a turn, and the mark for it |
| 124 | The same with real turns on both gateways | 3.1.0 | `last-turn-live.test.mjs` | L3 to L6, L9, L11, L12, L14 a shared gateway process: the same, a withdrawn message, and a shutdown |
| 125 | The zap says OFF only for 10 seconds after a fresh read | 3.1.0 | `row-yolo-live.test.mjs` | R2a R2b a shared gateway: another client turns YOLO on, and a restart; the zap never says OFF while a command runs |
| 126 | The zap never changes the chat of another profile | 3.1.0 | `row-yolo-live.test.mjs` | R1 the same chat id in two profiles: a click on the row of `work` does not change the chat of `default` (real gateway) |
| 127 | The zap refuses a Hermes older than 0.21.5 | 3.1.0 | `row-yolo.test.mjs` | R3 a Hermes that does not refuse a dead id: nothing is written, and the zap of that agent is disabled with the reason |
| 128 | No live state from half an answer or from an old one | 3.1.0 | `state-sprites.test.mjs` | R6 an answer older than 30 seconds is not shown: no sprite, no flame, no last turn, no summary |
| 129 | Every row and bulk action works on a shared gateway, also for a compacted or reset chat, from each view | 3.1.0 | `live-backend.test.mjs` | every row and bulk action from All agents, Projects and Timeline |
| 130 | A compacted or reset chat at work is not deleted, archived or moved in bulk | 3.1.0 | `chat-ids.test.mjs` | D4 R1 a compacted chat at work is refused by row and bulk Delete and Archive, and nothing is sent to change it |
| 131 | A refusal of Hermes is told in plain words | 3.1.0 | `chat-ids.test.mjs` | E1 E2 a refusal of Hermes is told in plain words; an unknown error keeps its text |

## Removed or replaced

| Item | Reason |
|---|---|
| Preview id `sidebar-navigator-v2forked`, route `/navigator-v2`, the label "v2 preview" | One identity. The marks carry over (rows of "Marks and storage"). |
| One-time copy of the public tags into the preview | The plugin id is the public one again, so the tags are already there. The carry-over from the preview replaces it. |
| The preview caught questions without a switch | It is off by default now. A preview store with items keeps it on. |

## Where the two lines behaved differently

| Topic | Public 0.12.2 | Preview 12 | Merged |
|---|---|---|---|
| Row Archive of a running chat | archives it | refuses | refuses. Nothing disappears while an agent works in it |
| Pin after Archive | stays | removed | removed, as Desktop’s own Archive does |
| Which status counts as running | all except `idle` | four names | all except `idle`, so a new status is safe too |
| Retry after `revision_conflict` for a chat that is live elsewhere | no | no retry at all | resumes once and asks again. The chat is never closed |
| Close of a borrowed chat | only if nobody attached | only if nobody attached, it is idle and not in focus | the stricter check of the preview, plus "it was not live before" of the public line |
| Select all | every filtered row | shown rows | shown rows |
| Projects read of the location dialog | full tree | one preview for each project | the small read, with the route of the dialog |
