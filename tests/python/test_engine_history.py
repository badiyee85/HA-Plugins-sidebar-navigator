"""v0.9: the agent's pick as the first button, and the append-only history of closed
questions/approvals and of Navigator clicks (history.jsonl). Ported from Pad."""

import json
import logging
import re
import stat
import subprocess
import sys
import types

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from conftest import PLUGIN_DIR

Q = "\u2753"
QUIET = 2 * 3600
TIP = 'navctl: tip: add --pick "<your pick>" (and --choice) so the user can answer with one click'


@pytest.fixture
def pad(store_mod, tmp_path, clock):
    return store_mod.DecisionStore(tmp_path / "navigator-decisions" / "items.json", clock=clock)


def events(store_mod, pad_path):
    """History lines, oldest first, straight from the file."""
    path = store_mod.history_path(pad_path)
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text().splitlines()]


def closed(store_mod, pad_path):
    return [(e["how"], e["item"]["id"]) for e in events(store_mod, pad_path) if e["event"] == "closed"]


def navctl(home, *args):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin"}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args],
                          capture_output=True, text=True, env=env, timeout=30)


# -- the agent's pick -----------------------------------------------------------------------
def test_pick_becomes_the_first_choice_deduped(pad):
    q = pad.add("4 or 8?", kind="question", author="agent", choices=["8 views", "4 views"], pick="  4   views ")
    assert q["choices"] == ["4 views", "8 views"] and q["pick"] == "4 views"
    (live,) = pad.list()
    assert live["choices"][0] == live["pick"] == "4 views"
    only = pad.add("go?", kind="question", author="agent", pick="yes")
    assert only["choices"] == ["yes"] and only["pick"] == "yes"
    assert pad.add("plain?", kind="question", author="agent")["pick"] is None


def test_pick_counts_toward_the_four_choices(pad, store_mod):
    four = ["a", "b", "c", "d"]
    with pytest.raises(store_mod.StoreError):
        pad.add("too many?", kind="question", author="agent", choices=four, pick="e")
    assert pad.list() == []
    q = pad.add("fits?", kind="question", author="agent", choices=four, pick="c")  # a duplicate is not a fifth
    assert q["choices"] == ["c", "a", "b", "d"]
    for bad in ("", "   ", 5):
        with pytest.raises(store_mod.StoreError):
            pad.add("q?", kind="question", author="agent", pick=bad)
    with pytest.raises(store_mod.StoreError):
        pad.add("a note", pick="x")


def test_pick_is_dropped_on_load_unless_it_is_a_choice(pad):
    pad.path.parent.mkdir(parents=True)
    base = {"author": "agent", "kind": "question", "created": 1.0, "expires": None, "choices": ["yes", "no"]}
    pad.path.write_text(json.dumps({"items": [
        {**base, "id": "a001", "text": f"{Q} ok", "pick": "yes"},
        {**base, "id": "a002", "text": f"{Q} not a choice", "pick": "maybe"},
        {**base, "id": "a003", "text": f"{Q} not text", "pick": ["yes"]},
        {**base, "id": "a004", "text": "a note", "kind": "note", "pick": "yes"},
        {**base, "id": "a005", "text": "\u23f3 approval", "kind": "approval", "pick": "yes"},
    ]}))
    got = {it["id"]: it["pick"] for it in pad.list()}
    assert got == {"a001": "yes", "a002": None, "a003": None, "a004": None, "a005": None}


def test_navctl_ask_pick_and_the_tip(home):
    r = navctl(home, "ask", "Which sheet?", "--pick", "the A4 one", "--choice", "A3", "--choice", "the A4 one", "--no-link")
    assert r.returncode == 0 and r.stderr == ""
    (q,) = json.loads(navctl(home, "list", "--json").stdout)["items"]
    assert q["choices"] == ["the A4 one", "A3"] and q["pick"] == "the A4 one"
    r = navctl(home, "ask", "Only choices?", "--choice", "x", "--no-link")
    assert r.returncode == 0 and TIP not in r.stderr
    r = navctl(home, "ask", "No buttons?", "--no-link")
    assert r.returncode == 0 and r.stdout.startswith("parked ") and r.stderr.strip() == TIP
    r = navctl(home, "ask", "Five?", "--pick", "e", *sum((["--choice", c] for c in "abcd"), []), "--no-link")
    assert r.returncode == 1 and "at most 4" in r.stderr
    assert len(json.loads(navctl(home, "list", "--json").stdout)["items"]) == 3


def test_rest_returns_the_pick(api_mod, home):
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/api/plugins/ha-sidebar-navigator")
    navctl(home, "ask", "Ship it?", "--pick", "Ship it", "--choice", "Hold it", "--no-link")
    (item,) = TestClient(app).get("/api/plugins/ha-sidebar-navigator/engine/items").json()["items"]
    assert item["pick"] == "Ship it" and item["choices"][0] == "Ship it"


def test_context_shows_the_pick(store_mod, clock):
    item = {"id": "abcd", "text": f"{Q} Which sheet?", "author": "agent", "kind": "question",
            "created": clock.t, "expires": None, "choices": ["A4", "A3"], "pick": "A4"}
    assert "Which sheet? [pick: A4]" in store_mod.render_context([item], clock.t)


# -- history: every way a question or approval closes ------------------------------------
def test_settled_by_navctl_rm_keeps_a_full_copy(home, store_mod):
    navctl(home, "ask", "Which org?", "--pick", "the-org", "--blocks", "the move", "--no-link")
    (q,) = json.loads(navctl(home, "list", "--json").stdout)["items"]
    assert navctl(home, "rm", q["id"]).returncode == 0
    (line,) = events(store_mod, home / "navigator-decisions" / "items.json")
    assert line["v"] == 1 and line["event"] == "closed" and line["how"] == "settled"
    assert line["item"] == q, "the history keeps the item exactly as it was when it closed"
    assert isinstance(line["t"], float)


def test_dropped_by_the_rest_delete(api_mod, home, store_mod):
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/api/plugins/ha-sidebar-navigator")
    client = TestClient(app)
    navctl(home, "ask", "Done with it?", "--no-link")
    (q,) = client.get("/api/plugins/ha-sidebar-navigator/engine/items").json()["items"]
    assert client.delete(f"/api/plugins/ha-sidebar-navigator/engine/items/{q['id']}").status_code == 200
    assert closed(store_mod, home / "navigator-decisions" / "items.json") == [("dropped", q["id"])]


def test_timed_out_is_recorded_once(pad, clock, store_mod):
    q = pad.add("short-lived?", kind="question", author="agent", ttl="1h")
    a = pad.add("Command: x", kind="approval", author="agent", ttl="1h")
    pad.add("a note", ttl="1h")
    clock.t += 3601
    assert pad.list() == []
    assert pad.list() == []  # the prune landed: no second event
    got = closed(store_mod, pad.path)
    assert sorted(got) == sorted([("timed_out", q["id"]), ("timed_out", a["id"])])
    line = next(e for e in events(store_mod, pad.path) if e["item"]["id"] == q["id"])
    assert line["item"]["expires"] == q["expires"] and line["t"] == clock.t


def test_capped_is_recorded(pad, store_mod):
    pad.path.parent.mkdir(parents=True)
    notes = [{"id": f"{i + 1:04x}", "text": f"n{i}", "author": "user", "created": 10.0 + i, "expires": None}
             for i in range(store_mod.MAX_ITEMS)]
    oldest = {"id": "ffff", "text": f"{Q} oldest question", "author": "agent", "kind": "question",
              "created": 1.0, "expires": None}
    pad.path.write_text(json.dumps({"items": notes + [oldest]}))
    assert len(pad.list()) == store_mod.MAX_ITEMS
    assert closed(store_mod, pad.path) == [("capped", "ffff")]


def test_replace_auto_records_replaced_and_cleared_by_reply(pad, store_mod):
    _, (first,) = pad.replace_auto("s1", ["First?"])
    _, (second,) = pad.replace_auto("s1", ["Second?"])
    pad.replace_auto("s1", [])
    assert closed(store_mod, pad.path) == [("replaced", first["id"]), ("cleared_by_reply", second["id"])]
    with pytest.raises(store_mod.StoreError):
        pad.replace_auto("s1", [], how="vanished")


def test_notes_never_reach_the_history(pad, clock, store_mod):
    a = pad.add("note one")
    pad.add("note two", ttl="1h")
    pad.delete(a["id"])
    clock.t += 3601
    assert pad.list() == []
    assert not store_mod.history_path(pad.path).exists()


def test_history_file_is_private_and_append_only(pad, store_mod):
    for text in ("one?", "two?"):
        pad.delete(pad.add(text, kind="question", author="agent")["id"])
    path = store_mod.history_path(pad.path)
    assert path.parent == pad.path.parent and path.name == "history.jsonl"
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert [e["item"]["text"] for e in events(store_mod, pad.path)] == [f"{Q} one?", f"{Q} two?"]


def test_a_broken_history_never_breaks_the_pad(pad, store_mod, caplog):
    q = pad.add("still deletable?", kind="question", author="agent")
    store_mod.history_path(pad.path).mkdir()  # cannot be opened for append
    with caplog.at_level(logging.WARNING):
        assert pad.delete(q["id"])["id"] == q["id"]
    assert pad.list() == []
    assert any("history" in r.getMessage() for r in caplog.records)


def test_a_failed_pad_write_logs_no_close(pad, store_mod, monkeypatch):
    """The history records only a change that landed: if the pad write fails, no line."""
    q = pad.add("will the write fail?", kind="question", author="agent")

    def broken_write(items):
        raise OSError("disk full")
    monkeypatch.setattr(pad, "_write", broken_write)
    with pytest.raises(OSError):
        pad.delete(q["id"])
    assert closed(store_mod, pad.path) == []
    monkeypatch.undo()
    assert [it["id"] for it in pad.list()] == [q["id"]], "the question is still on the pad"


def test_a_lone_surrogate_in_a_click_still_writes_its_line(pad, store_mod):
    """A typed answer can carry a lone surrogate (pasted text); the click line must not be lost."""
    q = pad.add("pasted text?", kind="question", author="agent")
    assert pad.record_click("Answer", q["id"], "pasted \ud800 text", session="s1", platform="desktop")
    (line,) = events(store_mod, pad.path)
    assert line["event"] == "click" and line["choice"].startswith("pasted")


def test_an_existing_loose_history_file_is_tightened(pad, store_mod):
    path = store_mod.history_path(pad.path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("")
    path.chmod(0o644)
    pad.delete(pad.add("tighten?", kind="question", author="agent")["id"])
    assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_history_rotates_over_the_size_cap(pad, store_mod, monkeypatch):
    monkeypatch.setattr(store_mod, "MAX_HISTORY_BYTES", 600)
    path = store_mod.history_path(pad.path)
    rotated = path.with_name(path.name + ".1")
    seen_rotations = 0
    for i in range(12):
        pad.delete(pad.add(f"question {i}?", kind="question", author="agent")["id"])
        if rotated.exists() and f"question {i}?" not in rotated.read_text():
            seen_rotations += 1
    assert rotated.exists() and seen_rotations >= 1
    assert path.stat().st_size <= 600 + 1000  # one more line at most after a rotation
    texts = [e["item"]["text"] for e in store_mod.read_history(path)]
    assert texts[0] == f"{Q} question 11?", "newest first, across the current and the rotated file"
    assert len(rotated.read_text().splitlines()) < 12, "an older .1 was replaced, not appended to"


def test_history_is_redacted_when_hermes_is_importable(pad, store_mod, monkeypatch):
    calls = []

    def fake_redact(text, force=False):
        calls.append(force)
        return text.replace("sk-DUMMY00", "sk-***")

    fake = types.ModuleType("agent.redact")
    fake.redact_sensitive_text = fake_redact
    monkeypatch.setitem(sys.modules, "agent", types.ModuleType("agent"))
    monkeypatch.setitem(sys.modules, "agent.redact", fake)
    monkeypatch.setattr(store_mod, "_REDACT", None)
    q = pad.add("key sk-DUMMY00?", kind="question", author="agent", pick="use sk-DUMMY00",
                choices=["no"], why="holds sk-DUMMY00")
    assert pad.record_click("Answer", q["id"], "paste sk-DUMMY00", session="s1", platform="desktop")
    pad.delete(q["id"])
    raw = store_mod.history_path(pad.path).read_text()
    assert "sk-DUMMY00" not in raw and raw.count("sk-***") >= 5
    assert calls and all(calls), "redaction is forced on"
    click, done = events(store_mod, pad.path)
    assert done["item"]["pick"] == done["item"]["choices"][0] == "use sk-***"
    assert click["choice"] == "paste sk-***"


def test_history_text_unchanged_without_hermes(pad, store_mod, monkeypatch):
    monkeypatch.setitem(sys.modules, "agent.redact", None)  # import fails, as under plain python3
    monkeypatch.setattr(store_mod, "_REDACT", None)
    pad.delete(pad.add("plain sk-SECRET?", kind="question", author="agent")["id"])
    assert events(store_mod, pad.path)[0]["item"]["text"] == f"{Q} plain sk-SECRET?"


# -- clicks: the user sent a Navigator button's message ------------------------------------
@pytest.fixture
def wired(plugin_mod, home, clock, monkeypatch, interactive, catching):
    path = home / "navigator-decisions" / "items.json"
    monkeypatch.setattr(plugin_mod, "_store", lambda: plugin_mod.nav_store.DecisionStore(path, clock=clock))
    monkeypatch.setattr(plugin_mod, "time", types.SimpleNamespace(time=clock))
    monkeypatch.setattr(plugin_mod.nav_links, "session_title", lambda db, s: None)
    monkeypatch.setattr(plugin_mod.nav_links, "current_turn_row", lambda db, s: 42)
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: None)
    store = plugin_mod.nav_store

    def clicks():
        return [e for e in events(store, path) if e["event"] == "click"]
    return types.SimpleNamespace(decisions=plugin_mod._store, clock=clock, clicks=clicks, path=path, store=store)


def _send(plugin_mod, text, platform="desktop", session="s1", parent=""):
    return plugin_mod.before_turn(platform=platform, session_id=session, parent_session_id=parent, user_message=text)


def test_each_click_kind_is_recorded_with_the_tail_stripped(plugin_mod, wired):
    q = wired.decisions().add("Which (big) one?", kind="question", author="agent", choices=["the big one", "no"],
                        pick="the big one", ref={"session": "s1", "row": 3})
    a = wired.decisions().add("Command: gh x", kind="approval", author="agent")
    _send(plugin_mod, f"Answer from Navigator [{q['id']}]: the big one (re: Which (big) one?)")
    _send(plugin_mod, f"Approved from Navigator [{a['id']}]: go ahead with the step that timed out: Command: gh x")
    _send(plugin_mod, f"Continue from Navigator [{q['id']}]: remind me why this matters (re: Which (big) one?)")
    _send(plugin_mod, [{"type": "text", "text": f"Answer from Navigator [{q['id']}]: my own words, sent as Something else"}])
    got = [(c["kind"], c["id"], c["choice"]) for c in wired.clicks()]
    assert got == [("Answer", q["id"], "the big one"), ("Approved", a["id"], None),
                   ("Continue", q["id"], None), ("Answer", q["id"], "my own words, sent as Something else")]
    first = wired.clicks()[0]
    assert first["session"] == "s1" and first["platform"] == "desktop" and first["v"] == 1
    assert first["item"] == q, "a copy of the live item as it was clicked"
    assert {it["id"] for it in wired.decisions().list()} == {q["id"], a["id"]}, "a click never closes the item"


def test_click_on_a_closed_item_keeps_the_choice_and_no_item(plugin_mod, wired):
    _send(plugin_mod, "Answer from Navigator [beef]: yes please (re: an old question (gone))")
    (c,) = wired.clicks()
    assert (c["id"], c["choice"], c["item"]) == ("beef", "yes please", None)


def test_hooks_name_how_caught_questions_closed(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I push it now?", platform="desktop")
    (first,) = wired.decisions().list(include_waiting=True)
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I tag it as well?", platform="desktop",
                               user_message="wait")
    (second,) = wired.decisions().list(include_waiting=True)
    _send(plugin_mod, "yes to both")
    assert closed(wired.store, wired.path) == [("replaced", first["id"]), ("cleared_by_reply", second["id"])]


def test_click_on_a_caught_question_is_recorded_before_the_reply_clears_it(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response="Done. Shall I push it now?", platform="desktop")
    wired.clock.t += QUIET + 1
    (q,) = wired.decisions().list()
    _send(plugin_mod, f"Answer from Navigator [{q['id']}]: yes (re: {q['text'][2:]})")
    (c,) = wired.clicks()
    assert c["item"]["id"] == q["id"] and c["choice"] == "yes"
    assert closed(wired.store, wired.path) == [("cleared_by_reply", q["id"])]


def test_ordinary_messages_and_notes_are_not_clicks(plugin_mod, wired):
    note = wired.decisions().add("a note")
    _send(plugin_mod, "hello there")
    _send(plugin_mod, "I said Answer from Navigator [abcd]: yes")  # must START with the marker
    _send(plugin_mod, f"Answer from Navigator [{note['id']}]: yes")
    assert wired.clicks() == []


@pytest.mark.parametrize("platform", ["cron", "curator", "subagent", "kanban", "oneshot", "webhook",
                                      "api_server", "api", "a2a", "msgraph_webhook", "batch", "tool"])
def test_no_click_from_background_or_one_shot_turns(plugin_mod, wired, platform):
    q = wired.decisions().add("Go?", kind="question", author="agent", pick="yes")
    _send(plugin_mod, f"Answer from Navigator [{q['id']}]: yes (re: Go?)", platform=platform)
    assert wired.clicks() == []


def test_no_click_from_a_one_shot_cli_turn(plugin_mod, wired, monkeypatch):
    """`hermes chat -q --resume <chat> "Answer from Navigator [ID]: …"` arrives as platform
    "cli"; Hermes marks the turn finite, and that must never count as the user's click."""
    q = wired.decisions().add("Go?", kind="question", author="agent", pick="yes")
    msg = f"Answer from Navigator [{q['id']}]: yes (re: Go?)"
    monkeypatch.setattr(plugin_mod, "_finite_turn", lambda: True)
    _send(plugin_mod, msg, platform="cli")
    assert wired.clicks() == []
    monkeypatch.setattr(plugin_mod, "_finite_turn", lambda: False)
    _send(plugin_mod, msg, platform="cli")
    assert len(wired.clicks()) == 1, "an interactive cli turn still counts"


def test_finite_turn_check_fails_closed(plugin_mod, monkeypatch):
    boom = types.ModuleType("gateway.session_finite")

    def is_finite_turn():
        raise RuntimeError("no turn context")
    boom.is_finite_turn = is_finite_turn
    monkeypatch.setitem(sys.modules, "gateway", types.ModuleType("gateway"))
    monkeypatch.setitem(sys.modules, "gateway.session_finite", boom)
    assert plugin_mod._finite_turn() is True
    monkeypatch.setitem(sys.modules, "gateway.session_finite", None)  # the Hermes internal is missing
    assert plugin_mod._finite_turn() is True, "a missing import fails closed: no click"


def test_no_click_from_a_child_turn(plugin_mod, wired):
    q = wired.decisions().add("Go?", kind="question", author="agent", pick="yes")
    msg = f"Approved from Navigator [{q['id']}]: go ahead"
    _send(plugin_mod, msg, parent="parent-1")
    assert plugin_mod.record_click(wired.decisions(), "desktop", "parent-1", "s1", msg) is None
    assert wired.clicks() == []
    assert plugin_mod.record_click(wired.decisions(), "desktop", "", "s1", msg) is True


def test_the_same_click_twice_is_one_click(plugin_mod, wired):
    q = wired.decisions().add("Go?", kind="question", author="agent", pick="yes", choices=["no"])
    msg = f"Answer from Navigator [{q['id']}]: yes (re: Go?)"
    _send(plugin_mod, msg)
    wired.clock.t += 30
    _send(plugin_mod, msg)
    _send(plugin_mod, f"Answer from Navigator [{q['id']}]: no (re: Go?)")
    _send(plugin_mod, msg, session="s2")
    assert [(c["choice"], c["session"]) for c in wired.clicks()] == [("yes", "s1"), ("no", "s1"), ("yes", "s2")]
    wired.clock.t += 61
    _send(plugin_mod, msg)
    assert len(wired.clicks()) == 4, "after the window it is a new click"


def test_parse_click_contract(plugin_mod):
    item = {"id": "ab12", "text": f"{Q} Pick (a) or (b)?"}
    assert plugin_mod.parse_click("Answer from Navigator [ab12]: (a) (re: Pick (a) or (b)?)", item) == ("Answer", "ab12", "(a)")
    typed = "Answer from Navigator [ab12]: neither (re: your earlier point)"
    assert plugin_mod.parse_click(typed, item) == ("Answer", "ab12", "neither (re: your earlier point)"), \
        "with the item live, only its own drafted tail is cut; the user's typed words stay"
    assert plugin_mod.parse_click("Answer from Navigator [ab12]: ", item) == ("Answer", "ab12", None)
    assert plugin_mod.parse_click("Continue from Navigator [ab12]: x (re: y)") == ("Continue", "ab12", None)
    assert plugin_mod.parse_click("Answer from Navigator [AB12]: x") is None
    assert plugin_mod.parse_click(None) is None


# -- navctl history -------------------------------------------------------------------------
LINE = re.compile(r"^\[([0-9a-f]{4,12})\] (settled|dropped|timed_out|capped|cleared_by_reply|replaced|Answer|Approved|Continue) "
                  r"\d{4}-\d{2}-\d{2} \d{2}:\d{2} (.*)$")


def test_navctl_history_lists_newest_first(home, store_mod):
    assert navctl(home, "history").stdout.strip() == "(no history yet)"
    path = home / "navigator-decisions" / "items.json"
    first = store_mod.DecisionStore(path).add("First decision?", kind="question", author="agent")
    navctl(home, "rm", first["id"])
    second = store_mod.DecisionStore(path).add("Second decision?", kind="question", author="agent", pick="yes")
    store_mod.DecisionStore(path).record_click("Answer", second["id"], "yes", session="s1", platform="desktop")
    navctl(home, "rm", second["id"])
    navctl(home, "rm", "--note", store_mod.DecisionStore(path).add("a note")["id"])
    lines = navctl(home, "history").stdout.strip().splitlines()
    parsed = [LINE.match(line).groups() for line in lines]
    assert parsed == [(second["id"], "settled", f"{Q} Second decision?"), (second["id"], "Answer", "yes"),
                      (first["id"], "settled", f"{Q} First decision?")]
    assert len(navctl(home, "history", "--limit", "1").stdout.strip().splitlines()) == 1
    data = json.loads(navctl(home, "history", "--json", "--limit", "2").stdout)
    assert [(e["event"], e.get("how") or e.get("kind")) for e in data["events"]] == [("closed", "settled"), ("click", "Answer")]
    assert navctl(home, "history", "--limit", "0").returncode == 2


def test_navctl_history_clips_long_text(home, store_mod):
    q = store_mod.DecisionStore(home / "navigator-decisions" / "items.json").add("x" * 500, kind="question", author="agent")
    navctl(home, "rm", q["id"])
    (line,) = navctl(home, "history").stdout.strip().splitlines()
    assert len(LINE.match(line).group(3)) <= 100
