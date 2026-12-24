"""Mutation check for the desktop half of the session scope (tests/notes-tab.test.mjs).
Run from the repo root, on a clean tree:  python3 tests/live/desktop_scope_mutants.py
Each mutant is one string replacement in desktop-plugin/desktop/plugin.js, tested, then restored with git checkout.
`--check` only looks whether each pattern still applies (tests/python/test_mutant_patterns.py runs it).
"""
import subprocess
import sys

P = "desktop-plugin/desktop/plugin.js"
CMD = ["node", "--no-warnings", "--loader", "./tests/loader.mjs", "--test", "tests/notes-tab.test.mjs"]
MUTANTS = [
    ("scope confirm sends no consent", "{ agent_scope: 'all', scope_consent: true }", "{ agent_scope: 'all', scope_consent: false }"),
    ("scope on needs no dialog", "everyChat ? void setNoteScope('session', agent) : openNavDialog('scope-consent', agent)", "everyChat ? void setNoteScope('session', agent) : void setNoteScope('all', agent)"),
    ("scope off needs a dialog", "everyChat ? void setNoteScope('session', agent) : openNavDialog('scope-consent', agent)", "everyChat ? openNavDialog('scope-consent', agent) : openNavDialog('scope-consent', agent)"),
    ("missing scope reads as every chat", "agent_scope: data?.settings?.agent_scope === 'all' ? 'all' : 'session'", "agent_scope: data?.settings?.agent_scope === 'session' ? 'session' : 'all'"),
    ("scope switch shown while sharing is off", "sharing ? jsx('button', {\n            type: 'button',\n            role: 'switch',\n            'aria-checked': everyChat", "true ? jsx('button', {\n            type: 'button',\n            role: 'switch',\n            'aria-checked': everyChat"),
    ("scope dialog missing", "if (dialog === 'scope-consent') {", "if (dialog === 'scope-consent-off') {"),
    ("scope dialog uses the first consent text", "description: SCOPE_CONSENT_TEXT,", "description: CONSENT_TEXT,"),
    ("empty state hides that notes are private", "Notes that belong to no chat are private.", "Notes are kept."),
    ("first consent text drops the privacy line", "Notes you leave with no chat belong to no chat, so they ' +\n  'stay private.", "Notes you leave with no chat ' +\n  'are included."),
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
