"""A note can be tied to ONE chat.

With sharing on and scope `session` (the default), a linked
note reaches its own chat and the chats that continue it after compaction, and no other chat. A note with no chat
stays private.
"""

import json
import sqlite3
import subprocess
import sys

import pytest

from conftest import PLUGIN_DIR

NOTE = "use the blue banner for the roster"


def store_path(home):
    return home / "navigator-decisions" / "items.json"


@pytest.fixture
def s(home, store_mod):
    return store_mod.DecisionStore(store_path(home))


def make_state_db(home, rows):
    db = sqlite3.connect(home / "state.db")
    db.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT)")
    db.executemany("INSERT INTO sessions VALUES (?, ?, ?)", rows)
    db.commit()
    db.close()


CHATS = [("chatA", None, "compression"), ("chatA2", "chatA", "compression"), ("chatA3", "chatA2", None),
         ("chatB", None, None), ("chatF", None, None), ("forkF", "chatF", None)]


@pytest.fixture
def chats(home):
    make_state_db(home, CHATS)
    return home


def share(store_mod, home, scope=None, inject=True):
    store_mod.save_settings(store_path(home), inject_notes=inject, consent=inject)
    if scope == "all":
        store_mod.save_settings(store_path(home), agent_scope="all", scope_consent=True)


def block(plugin_mod, session):
    out = plugin_mod.before_turn(platform="desktop", session_id=session, user_message="hello")
    return out["context"] if out else ""


@pytest.fixture
def client(api_mod, home, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(api_mod, "_changed", lambda: None)
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/p")
    return TestClient(app)


def post(client, **body):
    return client.post("/p/engine/items", json={"text": NOTE, "ttl": "1d", **body})


def only_item(s):
    (item,) = s.list()
    return item


# -- REST: add ------------------------------------------------------------------------------
def test_api_add_note_tied_to_a_chat(client, chats, s):
    r = post(client, session="chatB")
    assert r.status_code == 200, r.text
    assert r.json()["item"]["ref"] == {"session": "chatB", "row": None}
    assert only_item(s)["ref"] == {"session": "chatB", "row": None}
    listed = client.get("/p/engine/items").json()["items"]
    assert [i["ref"] for i in listed] == [{"session": "chatB", "row": None}]
    assert only_item(s)["kind"] == "note" and only_item(s)["author"] == "user"


def test_linked_note_reaches_its_own_chat_only(client, chats, s, plugin_mod, store_mod, home):
    assert post(client, session="chatB").status_code == 200
    share(store_mod, home)
    assert NOTE in block(plugin_mod, "chatB")
    for other in ("chatA3", "chatF", "forkF", "chatX"):
        assert NOTE not in block(plugin_mod, other), other


def test_linked_note_follows_compression(client, chats, s, plugin_mod, store_mod, home):
    assert post(client, session="chatA").status_code == 200
    share(store_mod, home)
    for chat in ("chatA", "chatA2", "chatA3"):
        assert NOTE in block(plugin_mod, chat), chat
    assert NOTE not in block(plugin_mod, "chatB")


def test_linked_note_not_seen_by_a_fork(client, chats, s, plugin_mod, store_mod, home):
    assert post(client, session="chatF").status_code == 200
    share(store_mod, home)
    assert NOTE in block(plugin_mod, "chatF")
    assert NOTE not in block(plugin_mod, "forkF")  # its parent did not end by compression


def test_linked_note_not_seen_by_a_branch_that_is_older_than_the_compaction(client, home, s, plugin_mod, store_mod):
    """The branch and the continuation have the same parent row. Hermes marks the branch, and only the branch."""
    make_state_db(home, CHATS)
    db = sqlite3.connect(home / "state.db")
    db.execute("ALTER TABLE sessions ADD COLUMN model_config TEXT")
    db.execute("INSERT INTO sessions VALUES ('branch', 'chatA', NULL, '{\"_branched_from\": \"chatA\"}')")
    db.commit()
    db.close()
    assert post(client, session="chatA").status_code == 200
    share(store_mod, home)
    assert NOTE in block(plugin_mod, "chatA2")
    assert NOTE not in block(plugin_mod, "branch")


@pytest.mark.parametrize("body", [{}, {"session": None}])
def test_note_without_chat_is_private(client, chats, s, plugin_mod, store_mod, home, body):
    r = post(client, **body)
    assert r.status_code == 200 and r.json()["item"]["ref"] is None
    share(store_mod, home)
    for chat in ("chatA", "chatB", "chatF"):
        assert block(plugin_mod, chat) == ""


def test_api_refuses_unknown_chat(client, chats, s):
    r = post(client, session="chatNOPE")
    assert r.status_code == 400 and "chat" in r.json()["detail"]
    assert s.list() == []


@pytest.mark.parametrize("value", [7, True, "", "a b", "x" * 200, {"session": "chatA"}, ["chatA"], "../chatA"])
def test_api_refuses_malformed_session(client, chats, s, value):
    r = post(client, session=value)
    assert r.status_code == 400, value
    assert r.json()["detail"].startswith("session must be a chat id"), r.json()
    assert s.list() == []


def test_api_refuses_link_without_state_db(client, home, s):
    r = post(client, session="chatA")  # no state.db in this home: the chat cannot be proved
    assert r.status_code == 400 and "cannot be read" in r.json()["detail"]
    assert s.list() == []
    (home / "state.db").write_text("not a database")
    r = post(client, session="chatA")
    assert r.status_code == 400 and "cannot be read" in r.json()["detail"]
    assert s.list() == []


def test_deleted_chat_note_reaches_nobody(client, chats, s, plugin_mod, store_mod, home):
    item = post(client, session="chatB").json()["item"]
    db = sqlite3.connect(home / "state.db")
    db.execute("DELETE FROM sessions WHERE id='chatB'")
    db.commit()
    db.close()
    share(store_mod, home)
    for chat in ("chatA3", "chatF"):
        assert NOTE not in block(plugin_mod, chat)
    assert only_item(s)["ref"]["session"] == "chatB"  # kept: the user decides
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": None})
    assert r.status_code == 200 and only_item(s)["ref"] is None


# -- REST: re-link and unlink ---------------------------------------------------------------
def test_api_patch_relinks_and_unlinks(client, chats, s, plugin_mod, store_mod, home):
    item = post(client).json()["item"]
    share(store_mod, home)
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": "chatB"})
    assert r.status_code == 200 and r.json()["item"]["ref"] == {"session": "chatB", "row": None}
    assert NOTE in block(plugin_mod, "chatB") and NOTE not in block(plugin_mod, "chatF")
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": "chatF"})
    assert r.status_code == 200
    assert NOTE in block(plugin_mod, "chatF") and NOTE not in block(plugin_mod, "chatB")
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": None})
    assert r.status_code == 200 and r.json()["item"]["ref"] is None
    assert block(plugin_mod, "chatF") == "" and block(plugin_mod, "chatB") == ""


def test_api_patch_session_alone_is_a_change(client, chats, s):
    item = post(client).json()["item"]
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": "chatB"})
    assert r.status_code == 200
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": "chatF", "text": "changed", "ttl": "keep"})
    assert r.status_code == 200
    got = only_item(s)
    assert got["ref"]["session"] == "chatF" and got["text"] == "changed" and got["expires"] is None


def test_api_patch_link_only_for_notes(client, chats, s):
    q = s.add("Which sheet?", ttl="1d", author="agent", kind="question", ref={"session": "chatA", "row": 3})
    r = client.patch(f"/p/engine/items/{q['id']}", json={"session": "chatB"})
    assert r.status_code == 400
    r = client.patch(f"/p/engine/items/{q['id']}", json={"session": None})
    assert r.status_code == 400
    assert only_item(s)["ref"] == {"session": "chatA", "row": 3}


@pytest.mark.parametrize("value", ["chatNOPE", 7, "", "a b"])
def test_api_patch_unknown_chat_refused(client, chats, s, value):
    item = post(client, session="chatB").json()["item"]
    r = client.patch(f"/p/engine/items/{item['id']}", json={"session": value})
    assert r.status_code == 400
    want = "no chat with that id" if value == "chatNOPE" else "session must be a chat id"
    assert r.json()["detail"].startswith(want), r.json()
    assert only_item(s)["ref"] == {"session": "chatB", "row": None}


def test_api_patch_text_keeps_the_link(client, chats, s):
    item = post(client, session="chatB").json()["item"]
    assert client.patch(f"/p/engine/items/{item['id']}", json={"text": "new words"}).status_code == 200
    assert client.patch(f"/p/engine/items/{item['id']}", json={"ttl": "1h"}).status_code == 200
    got = only_item(s)
    assert got["ref"] == {"session": "chatB", "row": None} and got["text"] == "new words"
    assert client.patch(f"/p/engine/items/{item['id']}", json={}).status_code == 400


def test_store_update_ref_only_for_notes(s, store_mod):
    note = s.add("a note", ttl="1d")
    q = s.add("Which sheet?", ttl="1d", author="agent", kind="question", ref={"session": "chatA", "row": 3})
    assert s.update(note["id"], ref={"session": "chatB", "row": None})["ref"] == {"session": "chatB", "row": None}
    assert s.update(note["id"], ref=None)["ref"] is None
    with pytest.raises(store_mod.StoreError):
        s.update(q["id"], ref={"session": "chatB", "row": None})
    with pytest.raises(store_mod.StoreError):
        s.update(note["id"], ref={"session": "a b", "row": None})
    assert s.update(note["id"], text="kept link?")["ref"] is None


# -- what must not change -------------------------------------------------------------------
def test_sharing_off_linked_note_not_sent(client, chats, s, plugin_mod, store_mod, home):
    assert post(client, session="chatB").status_code == 200
    share(store_mod, home, inject=False)
    assert plugin_mod.before_turn(platform="desktop", session_id="chatB", user_message="hello") is None


def test_all_scope_unchanged_for_notes(client, chats, s, plugin_mod, store_mod, home):
    assert post(client, session="chatB").status_code == 200
    s.add("a private note", ttl="1d")
    share(store_mod, home, scope="all")
    for chat in ("chatB", "chatF", "chatX"):
        text = block(plugin_mod, chat)
        assert NOTE in text and "a private note" in text, chat


def test_tool_list_never_shows_notes(client, chats, s, plugin_mod, store_mod, home):
    assert post(client, session="chatB").status_code == 200
    share(store_mod, home)
    out = json.loads(plugin_mod.handle_tool({"action": "list"}, session_id="chatB"))
    assert out["items"] == [] and out["scope"] == "session"


def test_usage_note_names_tied_notes(plugin_mod, store_mod, home, monkeypatch):
    monkeypatch.setattr(plugin_mod, "old_engine_enabled", lambda: False)
    share(store_mod, home)

    class Ctx:
        sections = {}

        def register_hook(self, *a, **k):
            pass

        def register_tool(self, **k):
            pass

        def register_system_prompt_section(self, sid, content, **kw):
            Ctx.sections[sid] = (content, kw)

    plugin_mod.register(Ctx())
    usage, kw = Ctx.sections[plugin_mod.USAGE_SECTION_ID]
    assert len(usage) <= kw["max_chars"]
    assert "notes the user tied to this chat" in usage and "items linked to this chat" in usage


def test_consent_text_says_where_a_linked_note_goes(store_mod):
    assert "notes you tie to it" in store_mod.CONSENT_TEXT
    assert "no other chat" in store_mod.CONSENT_TEXT and "a note tied to no chat is not sent" in store_mod.CONSENT_TEXT


# -- navctl ---------------------------------------------------------------------------------
def navctl(home, *args):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin"}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args], capture_output=True, text=True, env=env, timeout=30)


def test_navctl_links_a_note(chats, s):
    r = navctl(chats, "add", NOTE, "--as", "user", "--session", "chatB")
    assert r.returncode == 0, r.stderr
    assert only_item(s)["ref"] == {"session": "chatB", "row": None}
    r = navctl(chats, "add", "another", "--session", "chatNOPE")
    assert r.returncode == 1 and r.stderr.startswith("navctl: ") and "Traceback" not in r.stderr
    assert len(s.list()) == 1
    r = navctl(chats, "add", "plain")
    assert r.returncode == 0 and [i["ref"] for i in s.list() if i["text"] == "plain"] == [None]


def test_navctl_relinks_and_unlinks(chats, s):
    item = s.add(NOTE, ttl="1d")
    assert navctl(chats, "edit", item["id"], "--session", "chatF").returncode == 0
    assert only_item(s)["ref"] == {"session": "chatF", "row": None}
    r = navctl(chats, "edit", item["id"], "--session", "chatNOPE")
    assert r.returncode == 1 and only_item(s)["ref"]["session"] == "chatF"
    assert navctl(chats, "edit", item["id"], "--unlink").returncode == 0
    assert only_item(s)["ref"] is None


def test_navctl_errors_are_one_line(home):
    for args in (("rm", "abcd"), ("edit", "abcd", "--text", "x")):
        r = navctl(home, *args)
        assert r.returncode == 1, args
        assert "Traceback" not in r.stderr and r.stderr.startswith("navctl: "), r.stderr[-200:]
