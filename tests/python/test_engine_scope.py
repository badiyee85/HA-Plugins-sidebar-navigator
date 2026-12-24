"""The agent sees only the items of the chat it is in.

Scope `session` is the default; `all` needs its own consent line.
"""

import json
import sqlite3
import subprocess
import sys
import types

import pytest

from conftest import PLUGIN_DIR

NOW = 1_800_000_000.0


def store_path(home):
    return home / "navigator-decisions" / "items.json"


@pytest.fixture
def s(home, store_mod):
    return store_mod.DecisionStore(store_path(home))


def ask(store, text, session):
    return store.add(text, ttl="1d", author="agent", kind="question", ref={"session": session, "row": None})


def share(store_mod, home, scope=None, scope_consent=False, inject=True):
    store_mod.save_settings(store_path(home), inject_notes=inject, consent=inject)
    if scope is not None:
        store_mod.save_settings(store_path(home), agent_scope=scope, scope_consent=scope_consent)


def block(plugin_mod, session="chatA", **kw):
    out = plugin_mod.before_turn(platform="desktop", session_id=session, user_message="hello", **kw)
    return out["context"] if out else ""


def make_state_db(home, rows):
    db = sqlite3.connect(home / "state.db")
    db.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT)")
    db.executemany("INSERT INTO sessions VALUES (?, ?, ?)", rows)
    db.commit()
    db.close()


def tool_list(plugin_mod, session="chatA"):
    return json.loads(plugin_mod.handle_tool({"action": "list"}, session_id=session))


# -- the notes block -----------------------------------------------------------------------
def test_session_scope_shows_only_this_chats_items(plugin_mod, store_mod, home, s):
    ask(s, "OWN question about the cake", "chatA")
    ask(s, "FOREIGN question about the roster", "chatB")
    share(store_mod, home)
    text = block(plugin_mod, "chatA")
    assert "OWN question" in text and "FOREIGN question" not in text


def test_session_scope_hides_unlinked_notes(plugin_mod, store_mod, home, s):
    s.add("a plain note from the Notes tab", ttl="1d")
    share(store_mod, home)
    assert block(plugin_mod, "chatA") == ""


def test_session_scope_follows_compression_chain(plugin_mod, store_mod, home, s):
    make_state_db(home, [("chatA", None, "compression"), ("chatA2", "chatA", "compression"), ("chatA3", "chatA2", None),
                         ("chatB", None, None), ("chatC", "chatB", "cli_close")])
    ask(s, "asked in the first chat", "chatA")
    ask(s, "asked in a delegate parent", "chatB")
    share(store_mod, home)
    text = block(plugin_mod, "chatA3")
    assert "asked in the first chat" in text and "asked in a delegate parent" not in text
    assert "asked in a delegate parent" not in block(plugin_mod, "chatC")  # its parent did not end by compression


def test_session_scope_needs_a_session_id(plugin_mod, store_mod, home, s):
    ask(s, "someone's question", "chatB")
    share(store_mod, home)
    assert plugin_mod.before_turn(platform="desktop", session_id="", user_message="hello") is None


def test_session_scope_without_state_db(plugin_mod, store_mod, home, s):
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    share(store_mod, home)
    text = block(plugin_mod, "chatA")  # no state.db in the temp home
    assert "OWN question" in text and "FOREIGN question" not in text


def test_all_scope_matches_the_old_block(plugin_mod, store_mod, home, s):
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    s.add("a plain note", ttl="1d")
    share(store_mod, home, scope="all", scope_consent=True)
    expected = store_mod.render_context(s.list(), plugin_mod.time.time())
    assert block(plugin_mod, "chatC") == expected
    assert all(t in expected for t in ("OWN question", "FOREIGN question", "a plain note"))


def test_hand_edited_all_without_consent_stays_session(plugin_mod, store_mod, home, s):
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    share(store_mod, home)
    cfg = store_mod.config_path(store_path(home))
    data = json.loads(cfg.read_text())
    data["agent_scope"] = "all"  # no scope consent line
    cfg.write_text(json.dumps(data))
    assert store_mod.load_settings(store_path(home))["agent_scope"] == "session"
    assert "FOREIGN question" not in block(plugin_mod, "chatA")
    data["scope_consent"] = "withdrawn 2027-01-01T00:00:00Z"  # a withdrawn line does not count either
    cfg.write_text(json.dumps(data))
    assert store_mod.load_settings(store_path(home))["agent_scope"] == "session"


@pytest.mark.parametrize("value", ["everything", None, 7, ["all"], {"a": 1}, "ALL"])
def test_bad_scope_values_fall_back_to_session(plugin_mod, store_mod, home, s, value):
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    share(store_mod, home)
    cfg = store_mod.config_path(store_path(home))
    data = json.loads(cfg.read_text())
    data.update(agent_scope=value, scope_consent="consented 2027-01-01T00:00:00Z: x")
    cfg.write_text(json.dumps(data))
    assert store_mod.load_settings(store_path(home))["agent_scope"] == "session"
    text = block(plugin_mod, "chatA")
    assert "OWN question" in text and "FOREIGN question" not in text


def test_damaged_settings_file_means_session(plugin_mod, store_mod, home, s):
    ask(s, "FOREIGN question", "chatB")
    share(store_mod, home)
    store_mod.config_path(store_path(home)).write_text("garbage")
    assert store_mod.load_settings(store_path(home))["agent_scope"] == "session"


def test_sharing_off_adds_no_notes(plugin_mod, store_mod, home, s):
    ask(s, "OWN question", "chatA")
    share(store_mod, home, scope="all", scope_consent=True, inject=False)
    assert plugin_mod.before_turn(platform="desktop", session_id="chatA", user_message="hello") is None


def test_the_cleared_in_this_chat_note_is_unchanged(plugin_mod, store_mod, home, s, catching):
    s.replace_auto("chatA", ["Q: asked at the end of a reply?"], delay=0)
    share(store_mod, home, inject=False)  # agent tool on (default), sharing off
    text = block(plugin_mod, "chatA")
    assert "taken off Decisions" in text and "asked at the end of a reply" in text


def test_click_still_recorded_in_session_scope(plugin_mod, store_mod, home, s, interactive, catching):
    item = ask(s, "FOREIGN question", "chatB")
    share(store_mod, home)
    out = plugin_mod.before_turn(platform="desktop", session_id="chatA", user_message=f"Answer from Navigator [{item['id']}]: yes")
    assert out is None  # nothing from chat B reaches chat A
    events = store_mod.read_history(store_mod.history_path(store_path(home)))
    assert any(e.get("event") == "click" and e.get("id") == item["id"] for e in events)


def test_old_consent_line_still_works(plugin_mod, store_mod, home, s):
    cfg = store_mod.config_path(store_path(home))
    cfg.parent.mkdir(parents=True, exist_ok=True)
    cfg.write_text(json.dumps({"version": 1, "inject_notes": True, "agent_tool": True,
                               "consent": "consented 2026-12-18T00:00:00Z: note text is sent to the model provider with every turn"}))
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    loaded = store_mod.load_settings(store_path(home))
    assert loaded["inject_notes"] is True and loaded["agent_scope"] == "session"
    text = block(plugin_mod, "chatA")
    assert "OWN question" in text and "FOREIGN question" not in text


def test_withdrawing_all_scope_is_recorded(store_mod, home):
    path = store_path(home)
    on = store_mod.save_settings(path, agent_scope="all", scope_consent=True, clock=lambda: NOW)
    assert on["agent_scope"] == "all" and on["scope_consent"].startswith("consented 2027-") and "\n" not in on["scope_consent"]
    assert store_mod.SCOPE_CONSENT_TEXT in on["scope_consent"]
    off = store_mod.save_settings(path, agent_scope="session", clock=lambda: NOW)
    assert off["agent_scope"] == "session" and off["scope_consent"].startswith("withdrawn ")
    with pytest.raises(store_mod.StoreError):
        store_mod.save_settings(path, agent_scope="all")  # no scope consent
    with pytest.raises(store_mod.StoreError):
        store_mod.save_settings(path, agent_scope="everything", scope_consent=True)
    assert store_mod.load_settings(path)["agent_scope"] == "session"


def test_settings_defaults_carry_the_new_keys(store_mod, home):
    assert store_mod.load_settings(store_path(home)) == {
        "inject_notes": False, "agent_tool": True, "consent": None, "agent_scope": "session", "scope_consent": None,
        "catch_questions": False}


def test_settings_file_is_private(store_mod, home):
    store_mod.save_settings(store_path(home), agent_scope="all", scope_consent=True)
    mode = store_mod.config_path(store_path(home)).stat().st_mode & 0o777
    assert mode == 0o600


# -- the tool ------------------------------------------------------------------------------
def test_tool_list_is_this_chats_items_in_session_scope(plugin_mod, store_mod, home, s):
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    s.add("a plain note", ttl="1d")
    out = tool_list(plugin_mod, "chatA")  # sharing is off here: the list is still this chat's
    assert [i["text"].split("question")[0].strip(" ❓") for i in out["items"]] == ["OWN"] and out["scope"] == "session"


def test_tool_list_in_all_scope_matches_old(plugin_mod, store_mod, home, s):
    ask(s, "OWN question", "chatA")
    ask(s, "FOREIGN question", "chatB")
    store_mod.save_settings(store_path(home), agent_scope="all", scope_consent=True)
    out = tool_list(plugin_mod, "chatA")
    assert len(out["items"]) == 2 and out["scope"] == "all"


def test_tool_list_without_a_session_is_empty(plugin_mod, store_mod, home, s, monkeypatch):
    monkeypatch.delenv("HERMES_SESSION_ID", raising=False)
    ask(s, "FOREIGN question", "chatB")
    out = tool_list(plugin_mod, "")
    assert out["items"] == [] and out["scope"] == "session"


def test_tool_list_follows_compression_for_its_own_chat(plugin_mod, store_mod, home, s):
    make_state_db(home, [("chatA", None, "compression"), ("chatA2", "chatA", None)])
    ask(s, "asked before the compaction", "chatA")
    assert len(tool_list(plugin_mod, "chatA2")["items"]) == 1


def test_tool_park_links_to_the_chat_and_settle_still_works(plugin_mod, store_mod, home, s):
    out = json.loads(plugin_mod.handle_tool({"action": "park", "text": "Which sheet?"}, session_id="chatA"))
    assert out["ok"] is True
    (item,) = [i for i in s.list() if i["id"] == out["parked"]]
    assert item["ref"]["session"] == "chatA"
    assert [i["id"] for i in tool_list(plugin_mod, "chatA")["items"]] == [out["parked"]]
    assert tool_list(plugin_mod, "chatB")["items"] == []
    assert json.loads(plugin_mod.handle_tool({"action": "settle", "id": out["parked"]}, session_id="chatB"))["ok"] is True


# -- usage text -----------------------------------------------------------------------------
class Ctx:
    def __init__(self):
        self.sections = {}

    def register_hook(self, *a, **k):
        pass

    def register_tool(self, **k):
        pass

    def register_system_prompt_section(self, sid, content, **kw):
        self.sections[sid] = (content, kw)


@pytest.mark.parametrize("scope", ["session", "all"])
def test_usage_note_per_scope(plugin_mod, store_mod, home, monkeypatch, scope):
    monkeypatch.setattr(plugin_mod, "old_engine_enabled", lambda: False)
    share(store_mod, home, scope=scope, scope_consent=scope == "all")
    ctx = Ctx()
    plugin_mod.register(ctx)
    usage, kw = ctx.sections[plugin_mod.USAGE_SECTION_ID]
    assert len(usage) <= kw["max_chars"] <= 4000
    if scope == "session":
        assert "items linked to this chat" in usage and "do not look for them" in usage
    else:
        assert "every chat" in usage and "never as the closing next step" in usage
    assert "shows what is open in this chat" in usage


# -- the REST routes and the CLI ------------------------------------------------------------
@pytest.fixture
def client(api_mod, home, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(api_mod, "_changed", lambda: None)
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/p")
    return TestClient(app)


def test_api_settings_report_scope(client, store_mod):
    body = client.get("/p/engine/settings").json()
    assert body["settings"]["agent_scope"] == "session" and body["settings"]["scope_consent"] is None
    assert body["consent_text"] == store_mod.CONSENT_TEXT and body["scope_consent_text"] == store_mod.SCOPE_CONSENT_TEXT


def test_api_scope_needs_its_own_consent(client, store_mod):
    for payload in ({"agent_scope": "all"}, {"agent_scope": "all", "consent": True}, {"agent_scope": "all", "scope_consent": "yes"},
                    {"agent_scope": "all", "scope_consent": 1}, {"agent_scope": "everything", "scope_consent": True},
                    {"agent_scope": None}):
        r = client.post("/p/engine/settings", json=payload)
        assert r.status_code == 400, payload
        assert client.get("/p/engine/settings").json()["settings"]["agent_scope"] == "session"
    r = client.post("/p/engine/settings", json={"agent_scope": "all", "scope_consent": True})
    assert r.status_code == 200 and r.json()["settings"]["agent_scope"] == "all"
    r = client.post("/p/engine/settings", json={"agent_scope": "session"})
    assert r.status_code == 200 and r.json()["settings"]["agent_scope"] == "session"
    assert client.post("/p/engine/settings", json={}).status_code == 400


def navctl(home, *args):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin"}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args], capture_output=True, text=True, env=env, timeout=30)


def test_navctl_scope(home):
    shown = json.loads(navctl(home, "settings").stdout)
    assert shown["agent_scope"] == "session"
    r = navctl(home, "settings", "--scope", "all")
    assert r.returncode != 0 and json.loads(navctl(home, "settings").stdout)["agent_scope"] == "session"
    r = navctl(home, "settings", "--scope", "all", "--scope-consent")
    assert r.returncode == 0 and json.loads(r.stdout)["agent_scope"] == "all"
    r = navctl(home, "settings", "--scope", "session")
    assert r.returncode == 0 and json.loads(r.stdout)["agent_scope"] == "session"
    assert navctl(home, "settings", "--scope", "everywhere").returncode != 0
