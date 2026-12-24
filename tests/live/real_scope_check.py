"""Real-loader check for the session scope: load the Navigator server half through Hermes' OWN plugin
manager and tool registry, against a throwaway HERMES_HOME, and prove what two different chats receive.

Run: python3 tests/live/real_scope_check.py          (read-only for the real system; writes only a temp folder)
Prints PASS/FAIL lines; exit code 0 only if every check passes. Needs a Hermes checkout (HERMES_SRC).
"""

import json
import os
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
PLUGIN = REPO / "desktop-plugin"
HERMES_SRC = Path(os.environ.get("HERMES_SRC", Path.home() / ".hermes" / "hermes-agent"))
sys.path.insert(0, str(HERMES_SRC))
import hermes_bootstrap  # noqa: E402,F401  -- same first import as every Hermes entry point

home = Path(tempfile.mkdtemp(prefix="nav-scope-live-", dir=os.environ.get("TMPDIR")))
(home / "plugins").mkdir()
(home / "plugins" / "ha-sidebar-navigator").symlink_to(PLUGIN)
(home / "config.yaml").write_text("plugins:\n  enabled:\n    - ha-sidebar-navigator\n  isolation: in_process\n")
os.environ["HERMES_HOME"] = str(home)
sys.path.insert(0, str(PLUGIN))
import nav_store  # noqa: E402  (the same files the plugin reads; used here to seed and to switch the setting)

results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


path = nav_store.default_store_path(home)
store = nav_store.DecisionStore(path)
store.add("Which colour for the roster banner?", ttl="1d", author="agent", kind="question", ref={"session": "chat-a", "row": None})
store.add("Is the budget for the trip approved?", ttl="1d", author="agent", kind="question", ref={"session": "chat-b", "row": None})
store.add("a private note from the Notes tab", ttl="1d")
nav_store.save_settings(path, inject_notes=True, consent=True)

from hermes_cli import plugins as hp  # noqa: E402

hp.discover_plugins(force=True)
mgr = hp.get_plugin_manager()
entry = (getattr(mgr, "_plugins", {}) or {}).get("ha-sidebar-navigator")
err = getattr(entry, "error", None) if entry is not None else "not discovered"
check("plugin manager loads the plugin (ha-pad is not enabled)", entry is not None and not err, f"error={err!r}")


def hook(session, platform="desktop", **kw):
    res = hp.invoke_hook("pre_llm_call", session_id=session, task_id="", turn_id="t", user_message="hello",
                         conversation_history=[], is_first_turn=True, model="m", platform=platform,
                         parent_session_id=kw.get("parent", ""), sender_id="")
    return "\n".join(str(x.get("context") if isinstance(x, dict) else x) for x in res if x)


a, b, c = hook("chat-a"), hook("chat-b"), hook("chat-c")
check("chat A receives only its own question", "roster banner" in a and "budget for the trip" not in a and "private note" not in a, a[:90].replace("\n", " "))
check("chat B receives only its own question", "budget for the trip" in b and "roster banner" not in b and "private note" not in b)
check("a chat with no item receives nothing", c == "")
check("cron turns receive nothing", hook("chat-a", platform="cron") == "")
check("a child (delegate) turn receives nothing", hook("chat-a", parent="parent-chat") == "")

from tools.registry import registry  # noqa: E402

entry = registry.get_entry("navigator_decision")
check("the tool is registered with Hermes' own registry", entry is not None)


def tool_list(session):
    raw = registry.dispatch("navigator_decision", {"action": "list"}, session_id=session)
    return json.loads(raw) if isinstance(raw, str) else raw


ta, tb = tool_list("chat-a"), tool_list("chat-b")
check("the tool list for chat A is chat A's items (Hermes passes session_id)",
      [i["text"] for i in ta["items"]] and all("roster banner" in i["text"] for i in ta["items"]) and ta.get("scope") == "session", json.dumps(ta)[:100])
check("the tool list for chat B is chat B's items", all("budget for the trip" in i["text"] for i in tb["items"]) and len(tb["items"]) == 1)
check("the tool list for an unknown chat is empty", tool_list("chat-c")["items"] == [])

sections = hp.render_system_prompt_sections({"session_id": "chat-a", "model": "m", "provider": "p", "platform": "desktop",
                                             "profile_name": "default", "cwd": "/"})
texts = " ".join(str(getattr(s, "content", getattr(s, "text", s))) for s in sections)
check("the usage note tells the agent the scope", "items linked to this chat" in texts and "do not look for them" in texts)

# The user chooses the wide reach: it needs its own consent, and the hook reads it on the next turn.
try:
    nav_store.save_settings(path, agent_scope="all")
    refused = False
except nav_store.StoreError:
    refused = True
check("scope all without its consent line is refused", refused)
nav_store.save_settings(path, agent_scope="all", scope_consent=True)
w = hook("chat-c")
check("with scope all every chat sees every item (the old reach, now a choice)",
      all(t in w for t in ("roster banner", "budget for the trip", "private note")))
check("the tool list in scope all shows every question", len(tool_list("chat-c")["items"]) == 2 and tool_list("chat-c")["scope"] == "all")
nav_store.save_settings(path, agent_scope="session")
check("going back to session narrows it again on the next turn", hook("chat-c") == "" and "budget for the trip" not in hook("chat-a"))

# -- a note tied to one chat ----------------------------------------------
# Chats are written with Hermes' own session writer (real state.db schema): chat-a was compacted into chat-a2
# (the parent row ends with end_reason "compression"), and fork-f is a branch of chat-f (not a continuation).
import importlib.util  # noqa: E402
import warnings  # noqa: E402

with warnings.catch_warnings():
    warnings.simplefilter("ignore", DeprecationWarning)
    import hermes_state  # noqa: E402
    from persistence.conversation.sessions import SessionLineageKind  # noqa: E402

    sdb = hermes_state.SessionDB(home / "state.db")
    for sid in ("chat-a", "chat-b", "chat-f"):
        sdb.create_session(sid, "desktop")
    sdb.create_session("chat-a2", "desktop", parent_session_id="chat-a")
    sdb.end_session("chat-a", "compression")
    sdb.create_session("fork-f", "desktop", parent_session_id="chat-f", lineage_kind=SessionLineageKind.BRANCH)
    sdb.close()

spec = importlib.util.spec_from_file_location("nav_real_check_api", PLUGIN / "dashboard" / "plugin_api.py")
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)
api._changed = lambda: None
from fastapi import FastAPI  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

app = FastAPI()
app.include_router(api.router, prefix="/p")
rest = TestClient(app)
NOTE_A, NOTE_F, NOTE_P = "blue banner for the roster", "trip budget is fixed", "my own private reminder"
ra = rest.post("/p/engine/items", json={"text": NOTE_A, "ttl": "1d", "session": "chat-a"})
check("the REST route ties a note to a chat that exists", ra.status_code == 200 and ra.json()["item"]["ref"] == {"session": "chat-a", "row": None},
      ra.text[:100])
rf = rest.post("/p/engine/items", json={"text": NOTE_F, "ttl": "1d", "session": "chat-f"})
rp = rest.post("/p/engine/items", json={"text": NOTE_P, "ttl": "1d"})
check("a note with no chat is stored private", rp.status_code == 200 and rp.json()["item"]["ref"] is None)
before = len(store.list())
bad = rest.post("/p/engine/items", json={"text": "x", "ttl": "1d", "session": "chat-unknown"})
check("an unknown chat is refused (400) and nothing is stored", bad.status_code == 400 and len(store.list()) == before, bad.text[:80])
ha, ha2, hb, hf, hfork, hc = (hook(s) for s in ("chat-a", "chat-a2", "chat-b", "chat-f", "fork-f", "chat-c"))
check("the linked note reaches its own chat", NOTE_A in ha and NOTE_F not in ha)
check("the linked note survives a compaction step (chat-a2 continues chat-a)", NOTE_A in ha2, ha2[:90].replace("\n", " "))
check("no other chat receives it", NOTE_A not in hb and NOTE_A not in hf and NOTE_A not in hc)
check("a branch of a linked chat does not receive that chat's note", NOTE_F in hf and NOTE_F not in hfork)
check("the private note reaches no chat", not any(NOTE_P in h for h in (ha, ha2, hb, hf, hfork, hc)))
check("the tool list never shows a note", all(i["kind"] != "note" for i in tool_list("chat-a")["items"]))
un = rest.patch(f"/p/engine/items/{ra.json()['item']['id']}", json={"session": None})
check("unlinking makes it private again on the next turn", un.status_code == 200 and NOTE_A not in hook("chat-a") and NOTE_A not in hook("chat-a2"))
nav_store.save_settings(path, inject_notes=False)
check("with sharing off no chat receives a linked note", NOTE_F not in hook("chat-f"))

print(f"{sum(results)}/{len(results)} passed")
sys.exit(0 if all(results) else 1)
