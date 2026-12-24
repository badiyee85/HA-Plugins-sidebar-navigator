"""GET /sessions/recent: Hermes' real storage reader on a temporary home with dummy chats.

Automatic chats (cron, one-shot, worker, tool) must be removed before the limit,
and the order must be last activity, so an old chat that was used today stays.
Only the chats of the profile that the request is for may come back (bug hunt M7).

The tests with real chats need Hermes on the Python path and are skipped without it."""

from __future__ import annotations

import importlib.util
import os
import sqlite3
import sys
import time
import types
from pathlib import Path

import pytest

API = Path(__file__).resolve().parents[2] / "desktop-plugin" / "dashboard" / "plugin_api.py"


@pytest.fixture()
def home(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    return home


@pytest.fixture()
def api(home, monkeypatch):
    pytest.importorskip("persistence_assembly")
    core = pytest.importorskip("hermes_cli.web_routers.profiles")
    # Core lists every real profile whatever HERMES_HOME says. A test must never reach one, also when the
    # route goes through core again: give core the temporary ones only.
    monkeypatch.setattr(core, "_profile_targets",
                        lambda label: [("default", home), *((p.name, p) for p in (home / "profiles").glob("*"))])
    return _route()


def _route():
    spec = importlib.util.spec_from_file_location("nav_one_plugin_api_recent", API)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _seed(rows, home=None):
    from hermes_state import SessionDB

    # Explicit path: the module default is fixed at first import and must never be the real home.
    path = Path(home or os.environ["HERMES_HOME"]) / "state.db"
    db = SessionDB(db_path=path)
    try:
        for sid, source, _, _ in rows:
            db.create_session(sid, source, model="m")
            db.append_message(sid, "user", "hello")
    finally:
        db.close()
    # Backdate the dummy rows: the public writers always stamp "now".
    with sqlite3.connect(path) as conn:
        for sid, _, started, active in rows:
            conn.execute("UPDATE sessions SET started_at=?, last_activity_at=? WHERE id=?", (started, active, sid))
            conn.execute("UPDATE messages SET timestamp=? WHERE session_id=?", (active, sid))


def test_automatic_chats_do_not_push_an_old_resumed_chat_out(api):
    now = time.time()
    rows = [("old-resumed", "cli", now - 90 * 86400, now - 5), ("fresh", "cli", now - 60, now - 30)]
    rows += [(f"cron-{i}", "cron", now - 1000 + i, now - 1000 + i) for i in range(12)]
    rows += [("one", "oneshot", now - 10, now - 10), ("work", "kanban", now - 9, now - 9)]
    _seed(rows)

    body = api.recent_sessions(limit=5)

    assert [r["id"] for r in body["sessions"]] == ["old-resumed", "fresh"]
    assert body["limit"] == 5
    assert body["errors"] == []


def test_the_route_is_mounted(api):
    assert "/sessions/recent" in {route.path for route in api.router.routes}


def test_a_request_for_one_profile_gets_the_chats_of_that_profile_only(api, home):
    """Hermes binds the profile of a request (``?profile=`` or a one-profile grant) as the home of its handler."""
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override
    now = time.time()
    work = home / "profiles" / "work"
    work.mkdir(parents=True)
    _seed([("private-chat", "cli", now - 20, now - 5)])
    _seed([("work-chat", "cli", now - 20, now - 9)], work)

    bound = set_hermes_home_override(str(work))
    try:
        body = api.recent_sessions(limit=5)
    finally:
        reset_hermes_home_override(bound)

    assert [(r["id"], r["profile"]) for r in body["sessions"]] == [("work-chat", "work")] and body["total"] == 1
    own = api.recent_sessions(limit=5)["sessions"]
    assert [(r["id"], r["profile"], r["is_default_profile"]) for r in own] == [("private-chat", "default", True)]


def test_the_rows_are_those_of_the_core_reader(api, home):
    """Same rows, same fields, same order as core's own aggregate read of this profile, a pin past the limit included."""
    import json
    from hermes_cli.web_routers import profiles as core  # it sees the temporary profile only (fixture api)
    now = time.time()
    _seed([(f"chat-{i}", "cli", now - 500 * i, now - 400 * i) for i in range(1, 7)] + [("c", "cron", now, now)])
    with sqlite3.connect(home / "state.db") as conn:
        conn.execute("UPDATE sessions SET pinned=1 WHERE id='chat-6'")
        conn.execute("UPDATE sessions SET archived=1 WHERE id='chat-2'")

    ours = api.recent_sessions(limit=3)
    theirs = core.get_profiles_sessions(
        request=None, limit=3, offset=0, min_messages=1, archived="exclude", order="recent", profile="all", source=None,
        sources=None, exclude_sources="kanban,tool,oneshot,cron", full=False, search=None, active_before=None,
        max_messages=None, exclude_pinned=False)
    theirs = json.loads(theirs.body) if hasattr(theirs, "body") else theirs

    assert [r["id"] for r in ours["sessions"]] == ["chat-1", "chat-3", "chat-4", "chat-6"]
    assert json.loads(json.dumps(ours["sessions"])) == theirs["sessions"] and ours["total"] == theirs["total"]


def test_a_profile_with_no_chats_yet_gives_an_empty_list_and_makes_no_file(api, home):
    assert api.recent_sessions(limit=5) == {"sessions": [], "total": 0, "errors": [], "limit": 5}
    assert not (home / "state.db").exists()


@pytest.mark.parametrize("assembly", [None, types.ModuleType("persistence_assembly")], ids=["missing", "another shape"])
def test_a_hermes_without_the_storage_interface_answers_501(home, monkeypatch, assembly):
    from fastapi import HTTPException
    monkeypatch.setitem(sys.modules, "persistence_assembly", assembly)
    for name in ("persistence", "persistence.conversation", "persistence.conversation.sessions"):
        monkeypatch.setitem(sys.modules, name, types.ModuleType(name))
    sys.modules["persistence.conversation"].sessions = sys.modules["persistence.conversation.sessions"]
    with pytest.raises(HTTPException) as refused:
        _route().recent_sessions(limit=5)
    assert refused.value.status_code == 501 and refused.value.detail["code"] == "recent_unsupported"


def test_a_store_that_cannot_be_read_is_an_error_entry_and_not_a_crash(api, home):
    (home / "state.db").write_text("not a database, but long enough to look like a file with something in it" * 20)
    body = api.recent_sessions(limit=5)
    assert body["sessions"] == [] and body["errors"][0]["profile"] == "default"
    assert str(home) not in str(body), "no path in the answer"
