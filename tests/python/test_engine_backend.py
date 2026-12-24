"""The REST backend, the agent hooks, and the navctl CLI against a real temp store. Ported from Pad."""

import json
import os
import subprocess
import sys
import time

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from conftest import PLUGIN_DIR


@pytest.fixture
def client(api_mod, home):
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/api/plugins/ha-sidebar-navigator")
    return TestClient(app)


def test_rest_round_trip(client, home):
    r = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "hello", "ttl": "1h"})
    assert r.status_code == 200
    item = r.json()["item"]
    assert item["author"] == "user" and item["expires"] - item["created"] == pytest.approx(3600, abs=2)

    listing = client.get("/api/plugins/ha-sidebar-navigator/engine/items").json()
    assert [it["id"] for it in listing["items"]] == [item["id"]]
    assert abs(listing["now"] - time.time()) < 5 and listing["default_ttl"] == 7 * 86400

    r = client.patch(f"/api/plugins/ha-sidebar-navigator/engine/items/{item['id']}", json={"text": "edited", "ttl": "keep"})
    assert r.status_code == 200 and r.json()["item"]["text"] == "edited" and r.json()["item"]["expires"] is None

    assert client.delete(f"/api/plugins/ha-sidebar-navigator/engine/items/{item['id']}").status_code == 200
    assert client.get("/api/plugins/ha-sidebar-navigator/engine/items").json()["items"] == []
    # The store is the one the agent reads: same file under HERMES_HOME.
    assert (home / "navigator-decisions" / "items.json").exists()


def test_rest_default_ttl_when_omitted(client):
    item = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "x"}).json()["item"]
    assert item["expires"] - item["created"] == pytest.approx(7 * 86400, abs=2)


def test_rest_errors(client):
    assert client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": ""}).status_code == 400
    assert client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "x", "ttl": "soon"}).status_code == 400
    assert client.patch("/api/plugins/ha-sidebar-navigator/engine/items/beef", json={"text": "x"}).status_code == 404
    assert client.patch("/api/plugins/ha-sidebar-navigator/engine/items/beef", json={}).status_code == 400
    assert client.delete("/api/plugins/ha-sidebar-navigator/engine/items/beef").status_code == 404


def test_rest_rejects_explicit_nulls_and_keeps_errors_short(client):
    item = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "x", "ttl": "1h"}).json()["item"]
    url = f"/api/plugins/ha-sidebar-navigator/engine/items/{item['id']}"
    assert client.patch(url, json={"text": None}).status_code == 400
    assert client.patch(url, json={"ttl": None}).status_code == 400
    assert client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "y", "ttl": None}).status_code == 400
    unchanged = client.get("/api/plugins/ha-sidebar-navigator/engine/items").json()["items"][0]
    assert unchanged["expires"] == item["expires"]
    r = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "z", "ttl": "x" * 100_000})
    assert r.status_code == 400 and len(r.text) < 300


def test_rest_cannot_impersonate_the_agent(client):
    item = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "x", "author": "agent"}).json()["item"]
    assert item["author"] == "user"


# -- agent hooks -------------------------------------------------------------

class FakeCtx:
    def __init__(self):
        self.hooks, self.sections, self.tools = {}, {}, {}

    def register_hook(self, name, fn):
        self.hooks.setdefault(name, []).append(fn)

    def register_system_prompt_section(self, sid, content, **kw):
        self.sections[sid] = (content, kw)

    def register_tool(self, name, toolset, schema, handler, **kw):
        self.tools[name] = (toolset, schema, handler, kw)


def test_register_wires_hooks_tool_and_usage(plugin_mod, home, monkeypatch):
    monkeypatch.setattr(plugin_mod, "old_engine_enabled", lambda: False)
    ctx = FakeCtx()
    plugin_mod.register(ctx)
    assert set(ctx.hooks) == {"pre_llm_call", "post_tool_call", "post_llm_call"}
    assert ctx.hooks["pre_llm_call"] == [plugin_mod.before_turn]
    assert ctx.hooks["post_tool_call"] == [plugin_mod.notify_desktop, plugin_mod.park_timeouts]
    assert ctx.hooks["post_llm_call"] == [plugin_mod.catch_questions]
    assert list(ctx.tools) == [plugin_mod.TOOL_NAME]
    usage, kw = ctx.sections[plugin_mod.USAGE_SECTION_ID]
    assert str(plugin_mod.NAVCTL) in usage and len(usage) <= kw["max_chars"] <= 4000
    assert "Navigator notes" not in usage, "the notes line is only there when injection is on"


def test_hook_injects_live_notes_only_after_consent(plugin_mod, store_mod, home):
    path = home / "navigator-decisions" / "items.json"
    assert plugin_mod.before_turn(platform="desktop") is None  # empty store: nothing
    plugin_mod.nav_store.DecisionStore(path).add("remember the cake", ttl="1d")
    plugin_mod.nav_store.DecisionStore(path).add("a question tied to s1", ttl="1d", author="agent", kind="question",
                                                 ref={"session": "s1", "row": None})
    assert plugin_mod.before_turn(platform="desktop", session_id="s1") is None, "injection is off by default"
    store_mod.save_settings(path, inject_notes=True, consent=True)
    own = plugin_mod.before_turn(platform="desktop", session_id="s1")
    assert "a question tied to s1" in own["context"] and "remember the cake" not in own["context"], \
        "the default scope shows the chat's own item and no unlinked note"
    store_mod.save_settings(path, agent_scope="all", scope_consent=True)  # the old reach, now an explicit choice
    out = plugin_mod.before_turn(platform="desktop", session_id="s1")
    assert "remember the cake" in out["context"] and out["context"].startswith("## Navigator notes")


def test_hook_skips_cron_and_subagents(plugin_mod, store_mod, home):
    path = home / "navigator-decisions" / "items.json"
    plugin_mod.nav_store.DecisionStore(path).add("x")
    store_mod.save_settings(path, inject_notes=True, consent=True)
    store_mod.save_settings(path, agent_scope="all", scope_consent=True)  # so only the platform check can suppress it
    assert plugin_mod.before_turn(platform="desktop", session_id="s1") is not None  # the store is live for a chat
    assert plugin_mod.before_turn(platform="cron", session_id="s1") is None
    assert plugin_mod.before_turn(platform="curator", session_id="s1") is None
    assert plugin_mod.before_turn(platform="desktop", session_id="s1", parent_session_id="parent") is None


def test_hook_never_raises_on_a_broken_store(plugin_mod, home, monkeypatch, catching):
    def boom():
        raise OSError("disk gone")
    monkeypatch.setattr(plugin_mod, "_store", boom)
    assert plugin_mod.before_turn(platform="desktop") is None


def test_post_tool_call_only_reacts_to_navctl(plugin_mod, monkeypatch, catching):
    sent = []
    import types
    fake = types.ModuleType("hermes_cli.plugin_events")
    fake.broadcast_plugin_event = lambda *a: sent.append(a)
    monkeypatch.setitem(sys.modules, "hermes_cli.plugin_events", fake)
    plugin_mod.notify_desktop(tool_name="terminal", args={"command": "ls"})
    plugin_mod.notify_desktop(tool_name="read_file", args={"path": "navctl.py"})
    assert sent == []
    plugin_mod.notify_desktop(tool_name="terminal", args={"command": "python3 x/navctl.py add hi"})
    assert sent == [("ha-sidebar-navigator", "decisions-changed", {})]


# -- navctl (the agent's write path) ------------------------------------------

def navctl(home, *args, env=None):
    base = {k: v for k, v in os.environ.items() if k != "HERMES_SESSION_ID"}  # never the real chat
    env = {**base, "HERMES_HOME": str(home), **(env or {})}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args],
                          capture_output=True, text=True, env=env, timeout=30)


def test_navctl_round_trip(home):
    r = navctl(home, "add", "agent note\nsecond line", "--ttl", "1d")
    assert r.returncode == 0 and "Agent, 23h left: agent note" in r.stdout
    data = json.loads(navctl(home, "list", "--json").stdout)
    (item,) = data["items"]
    assert item["author"] == "agent"
    assert navctl(home, "edit", item["id"], "--ttl", "keep").returncode == 0
    assert "kept" in navctl(home, "list").stdout
    assert navctl(home, "rm", item["id"], "--note").returncode == 0
    assert navctl(home, "list").stdout.strip() == "(the store is empty)"


def test_navctl_rm_leaves_a_note_alone(home, store_mod):
    """The text for the agent names `navctl rm ID` to settle a question. A note is the user's, and no history keeps it."""
    store = store_mod.DecisionStore(home / "navigator-decisions" / "items.json")
    note = store.add("a private note")
    question = store.add("Which sheet?", author="agent", kind="question")
    refused = navctl(home, "rm", note["id"], question["id"])
    assert refused.returncode == 1 and "is a note" in refused.stderr and note["text"] not in refused.stderr
    assert [it["id"] for it in store.list()] == [note["id"]], "the question is settled, the note stays"
    assert navctl(home, "rm", "--note", note["id"]).returncode == 0
    assert store.list() == []


def test_navctl_errors_are_reported(home):
    r = navctl(home, "add", "x", "--ttl", "whenever")
    assert r.returncode == 1 and "bad ttl" in r.stderr
    assert navctl(home, "rm", "beef").returncode == 1


def test_navctl_and_rest_share_one_store(client, home):
    navctl(home, "add", "from the agent")
    items = client.get("/api/plugins/ha-sidebar-navigator/engine/items").json()["items"]
    assert [(it["text"], it["author"]) for it in items] == [("from the agent", "agent")]


def test_usage_note_carries_the_parking_lot_rule(plugin_mod):
    assert "list --questions" in plugin_mod.USAGE and " ask " in plugin_mod.USAGE


def test_navctl_ask_parks_and_lists_questions(home):
    assert navctl(home, "list", "--questions").stdout.strip() == "(no unanswered questions)"
    navctl(home, "add", "just a note")
    r = navctl(home, "ask", "Replace the old form?", "--project", "acme")
    assert r.returncode == 0 and r.stdout.startswith("parked ")
    data = json.loads(navctl(home, "list", "--questions", "--json").stdout)
    (item,) = data["items"]
    assert item["kind"] == "question" and item["author"] == "agent"
    assert item["text"] == "\u2753 acme: Replace the old form?"
    assert "just a note" in navctl(home, "list").stdout


def test_rest_notes_are_never_questions(client):
    r = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "mine", "kind": "question"})
    assert r.json()["item"]["kind"] == "note"


def _state_db(path, session, rows):
    import sqlite3
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT)")
    db.executemany("INSERT INTO messages (id, session_id, role, content) VALUES (?, ?, ?, ?)",
                   [(i, session, r, c) for i, r, c in rows])
    db.commit()
    db.close()


def test_navctl_ask_links_the_turn_that_asked(home):
    _state_db(home / "state.db", "sess_1", [
        (10, "user", "plan the camera"),
        (11, "assistant", "Done. Q39: 4 views or 8?"),
        (12, "user", "[IMPORTANT: Background process exited]"),
        (13, "user", "4 fixed views please"),
        (14, "assistant", "Recorded. Is that within 'no 3D'?"),
        (15, "user", "zoom must be stepped"),
        (16, "assistant", "ok"),
        (17, "assistant", "One more question?"),
        (18, "user", "[IMPORTANT: Background process exited]"),  # not the user replying
    ])
    env_session = {"HERMES_SESSION_ID": "sess_1"}
    # no quote: the last question the user replied after; link the real user row before it
    r = navctl(home, "ask", "no 3D?", "--project", "game", env=env_session)
    assert r.returncode == 0 and "(from sess_1 #13)" in r.stdout
    # quote picks an older turn; background notices are never the anchor
    r = navctl(home, "ask", "4 or 8?", "--quote", "Q39:  4 VIEWS", env=env_session)
    assert "(from sess_1 #10)" in r.stdout
    # another chat, explicit row, and opting out
    assert "(from other #5)" in navctl(home, "ask", "x?", "--session", "other", "--row", "5").stdout
    assert "(from" not in navctl(home, "ask", "y?", "--no-link", env=env_session).stdout
    data = json.loads(navctl(home, "list", "--questions", "--json").stdout)
    refs = sorted((it["ref"] or {}).get("row") or 0 for it in data["items"])
    assert refs == [0, 5, 10, 13]


def test_navctl_ask_without_state_db_links_the_session_only(home):
    r = navctl(home, "ask", "q?", env={"HERMES_SESSION_ID": "sess_9"})
    assert r.returncode == 0 and "(from sess_9)" in r.stdout


def test_rest_exposes_ref_but_cannot_set_it(client, home):
    navctl(home, "ask", "linked?", "--session", "s1", "--row", "3")
    items = client.get("/api/plugins/ha-sidebar-navigator/engine/items").json()["items"]
    assert items[0]["ref"] == {"session": "s1", "row": 3}
    r = client.post("/api/plugins/ha-sidebar-navigator/engine/items", json={"text": "mine", "ref": {"session": "s1", "row": 3}})
    assert r.json()["item"]["ref"] is None


# -- the hook parks whatever timed out waiting for the user -------------------------
def _sessions_table(path, session, title):
    import sqlite3
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, title TEXT)")
    db.execute("INSERT INTO sessions VALUES (?, ?)", (session, title))
    db.commit()
    db.close()


BLOCKED = ('{"output": "", "exit_code": -1, "error": "BLOCKED: Command timed out without user response. '
           'The user has NOT consented to this action."}')


def test_hook_parks_a_timed_out_approval_once_linked_to_the_turn(plugin_mod, home, monkeypatch, catching):
    _state_db(home / "state.db", "sess_7", [(1, "user", "move the repos"), (2, "assistant", "on it")])
    _sessions_table(home / "state.db", "sess_7", "Move work repos")
    events = []
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: events.append(1))
    call = dict(tool_name="terminal", args={"command": "gh repo transfer x\n--yes"}, result=BLOCKED, session_id="sess_7")
    plugin_mod.park_timeouts(**call)
    plugin_mod.park_timeouts(**call)  # the same block again is not a second item
    items = plugin_mod._store().list()
    assert len(items) == 1 and events == [1]
    (a,) = items
    assert a["kind"] == "approval" and a["author"] == "agent"
    assert a["text"] == "\u23f3 Move work repos: Command: gh repo transfer x --yes"
    assert a["ref"] == {"session": "sess_7", "row": 1}


def test_hook_ignores_ordinary_results_and_never_raises(plugin_mod, home, monkeypatch, catching):
    plugin_mod.park_timeouts(tool_name="terminal", args={"command": "ls"}, result='{"output": "timed out"}', session_id="s")
    # Output that merely quotes the gate's wording (a grep of tools/approval.py) is not a timeout.
    grep = json.dumps({"output": 'cli_timeout="BLOCKED: Command timed out without user response."', "exit_code": 0, "error": None})
    plugin_mod.park_timeouts(tool_name="terminal", args={"command": "grep -rn timed tools/"}, result=grep, session_id="s")
    plugin_mod.park_timeouts(tool_name="terminal", args={}, result="see: BLOCKED: Command timed out without user response", session_id="s")
    assert plugin_mod._store().list() == []
    assert plugin_mod.is_timeout_block("BLOCKED: Action timed out without user response. The user has NOT consented")
    assert plugin_mod.is_timeout_block({"status": "error", "error": "BLOCKED: execute_code script timed out without user response."})
    monkeypatch.setattr(plugin_mod, "_store", lambda: (_ for _ in ()).throw(RuntimeError("boom")))
    assert plugin_mod.park_timeouts(tool_name="terminal", args={}, result=BLOCKED, session_id="s") is None


def test_hook_summaries_name_what_was_blocked(plugin_mod):
    assert plugin_mod.approval_summary("execute_code", {"code": "# Moving repos to the org\nimport x"}) == "Code: Moving repos to the org"
    assert plugin_mod.approval_summary("write_file", {"path": "AGENTS.md"}) == 'write_file: {"path": "AGENTS.md"}'
    assert len(plugin_mod.approval_summary("terminal", {"command": "x" * 999})) <= len("Command: ") + plugin_mod.MAX_SUMMARY


def test_hook_parks_unanswered_clarify_questions_with_their_choices(plugin_mod, home, catching):
    args = {"questions": [{"question": "Which org?", "choices": ["example-org", "the-org"]},
                          {"question": "Skip me?"}, {"question": "Done already?"}]}
    result = json.dumps({"outcome": "timed_out", "responses": [
        {"question": "Which org?", "status": "unanswered", "user_response": None},
        {"question": "Skip me?", "status": "skipped", "user_response": None},
        {"question": "Done already?", "status": "answered", "user_response": "yes"}]})
    plugin_mod.park_timeouts(tool_name="clarify", args=args, result=result, session_id="")
    texts = {q["text"]: q for q in plugin_mod._store().list()}
    assert set(texts) == {"\u2753 Which org?", "\u2753 Skip me?"}, "answered questions are never parked"
    q = texts["\u2753 Which org?"]
    assert q["kind"] == "question" and q["choices"] == ["example-org", "the-org"]


def test_hook_parks_questions_user_left_blank_in_a_submitted_form(plugin_mod, home, catching):
    args = {"questions": [{"question": "Bot name?", "choices": ["pekeliling", "Pekka"]}, {"question": "Start now?"}]}
    result = json.dumps({"outcome": "submitted", "responses": [
        {"question": "Bot name?", "status": "skipped", "user_response": None},
        {"question": "Start now?", "status": "answered", "user_response": "yes"}]})
    plugin_mod.park_timeouts(tool_name="clarify", args=args, result=result, session_id="")
    (q,) = plugin_mod._store().list()
    assert q["text"] == "\u2753 Bot name?" and q["choices"] == ["pekeliling", "Pekka"] and not q["auto"]
    all_answered = json.dumps({"outcome": "submitted", "responses": [{"question": "x", "status": "answered"}]})
    plugin_mod.park_timeouts(tool_name="clarify", args={}, result=all_answered, session_id="")
    assert len(plugin_mod._store().list()) == 1


def test_navctl_ask_takes_choices_and_lists_approvals(home):
    r = navctl(home, "ask", "4 or 8?", "--choice", "4 views", "--choice", "8 views", "--no-link")
    assert r.returncode == 0
    (q,) = json.loads(navctl(home, "list", "--questions", "--json").stdout)["items"]
    assert q["choices"] == ["4 views", "8 views"]
    assert navctl(home, "list", "--approvals").stdout.strip() == "(no timed-out approvals)"
