"""Mutation check for the desktop half of "a note tied to one chat" (tests/notes-tab.test.mjs).
Run from the repo root, on a clean tree:  python3 tests/live/desktop_notelink_mutants.py
Each mutant is one string replacement in desktop-plugin/desktop/plugin.js, tested, then restored with git checkout.
`--check` only looks whether each pattern still applies (tests/python/test_mutant_patterns.py runs it).
"""
import subprocess
import sys

P = "desktop-plugin/desktop/plugin.js"
CMD = ["node", "--no-warnings", "--loader", "./tests/loader.mjs", "--test", "tests/notes-tab.test.mjs"]
MUTANTS = [
    ("POST always sends a session", "body: chat ? { text, ttl, session: chat } : { text, ttl }", "body: { text, ttl, session: chat }"),
    ("POST drops the chosen chat", "body: chat ? { text, ttl, session: chat } : { text, ttl }", "body: { text, ttl }"),
    ("Add ignores the picker", "const added = await addNote(draft.trim(), ttl, chat, agent)", "const added = await addNote(draft.trim(), ttl, '', agent)"),
    ("picker not reset after a save", "notesDraftAtom.set('')\n                notesChatAtom.set('')", "notesDraftAtom.set('')"),
    ("picker change not kept", "onChange: v => notesChatAtom.set(v), label: 'Tie the new note to a chat'", "onChange: v => notesDraftAtom.set(v), label: 'Tie the new note to a chat'"),
    ("private choice renamed", "const NOTE_CHAT_NONE_LABEL = 'No chat (private)'", "const NOTE_CHAT_NONE_LABEL = 'No chat'"),
    ("unlink sends an empty id", "body: { session: chat || null }", "body: { session: chat }"),
    ("relink ignores the choice", "onChange: v => void linkNote(item.id, v, agent)", "onChange: v => void linkNote(item.id, '', agent)"),
    ("choices ignore the engine agent", "if (!id || routeKey(row.route) !== wanted || out.some(c => c.id === id)) continue",
     "if (!id || out.some(c => c.id === id)) continue"),
    ("choices drop the title", "label: text(row.session.title) || text(row.session.preview) || 'Untitled chat'", "label: 'Untitled chat'"),
    ("unlisted linked chat hidden", "listed ? null : jsx('option', { value, children: NOTE_CHAT_UNLISTED_LABEL }, 'unlisted')", "null"),
    ("note label always private", "if (!chat) return 'Private: no chat'", "if (true) return 'Private: no chat'"),
    ("note picker shows no link", "jsx(ChatSelect, { value: text(item.ref?.session), chats,", "jsx(ChatSelect, { value: '', chats,"),
    ("chat list read with the engine off", "enabled: Boolean(engineActive && catalogKey),", "enabled: Boolean(catalogKey),"),
    ("notes get no chats in the list view", "children: jsx(NoteBody, { item, now, edit, chats, agent }) }, item.id))",
     "children: jsx(NoteBody, { item, now, edit, agent }) }, item.id))"),
    ("form gets no chats in the list view", "jsx(NewNote, { draft, ttl, chat, chats, agent }, 'new'),", "jsx(NewNote, { draft, ttl, chat, agent }, 'new'),"),
    ("choices use the wrong agent", "const chats = noteChatChoices(recent.data?.rows, engineRoute)", "const chats = noteChatChoices(recent.data?.rows, null)"),
    ("consent text drops the one-chat line", "A note you tie ' +\n  'to one chat is sent only to that chat, never to another one.", "A note you tie ' +\n  'to a chat is sent."),
    ("empty state drops the tie line", "Tie a note to one chat, ' +", "Write a note, ' +"),
    ("empty state drops no other chat", "no other chat sees it, unless", "others may see it, unless"),
]
src = open(P, encoding="utf-8").read()
if "--check" in sys.argv:  # no test run: does each pattern still name one place in plugin.js?
    lost = [name for name, old, _new in MUTANTS if src.count(old) != 1]
    print("\n".join(lost) or f"all {len(MUTANTS)} patterns apply")
    sys.exit(1 if lost else 0)
caught = missed = skipped = 0
try:
    for name, old, new in MUTANTS:
        if src.count(old) != 1:
            print(f"SKIP   {name} (pattern found {src.count(old)} times)")
            skipped += 1
            continue
        open(P, "w", encoding="utf-8").write(src.replace(old, new, 1))
        if subprocess.run(["node", "--check", P], capture_output=True).returncode != 0:
            print(f"BROKEN {name} (does not parse)")
            skipped += 1
            continue
        r = subprocess.run(CMD, capture_output=True, text=True, timeout=120)
        if r.returncode == 0:
            print(f"MISS   {name} (tests still pass)")
            missed += 1
        else:
            first = next((l.strip() for l in r.stdout.splitlines() if l.strip().startswith("✖")), "")
            print(f"CAUGHT {name}  <- {first[:70]}")
            caught += 1
finally:
    open(P, "w", encoding="utf-8").write(src)
    subprocess.run(["git", "checkout", "--", P])
print(f"\n{caught} caught, {missed} missed, {skipped} skipped or broken, of {len(MUTANTS)}")
sys.exit(1 if missed or skipped else 0)
