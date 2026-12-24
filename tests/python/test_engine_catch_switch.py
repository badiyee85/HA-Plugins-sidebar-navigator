"""Question catching reads chat text. It is off until the user switches it on, with one setting for
the desktop, the REST API and navctl. A store that the 2.0.0 preview already filled keeps it on."""

import json
import subprocess
import sys
import time
import types

import pytest

from conftest import PLUGIN_DIR

BLOCKED = "BLOCKED: Command timed out without user response. The user has not consented."
CLARIFY = json.dumps({"outcome": "timed_out", "responses": [{"question": "Which one?", "status": "unanswered"}]})


READS = []


def _spy(name):
    def method(self, *args):
        READS.append(name)  # recorded, not raised: a hook swallows every exception
        return getattr(str, name)(self, *args)
    return method


class Trap(str):
    """Chat text that records every look at it."""

    lstrip, strip, split, splitlines = _spy("lstrip"), _spy("strip"), _spy("split"), _spy("splitlines")
    startswith, __contains__, __str__ = _spy("startswith"), _spy("__contains__"), _spy("__str__")


def store_path(home):
    return home / "navigator-decisions" / "items.json"


def navctl(home, *args):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin"}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args],
                          capture_output=True, text=True, env=env, timeout=30)


@pytest.fixture
def hooks(plugin_mod, home, monkeypatch, interactive):
    """One full turn through every hook: a question at the end, a reply to a button, two timeouts."""
    sent = []
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: sent.append(1))

    def turn(question="Shall I go ahead with it?", message="hello", blocked=BLOCKED, clarify=CLARIFY):
        plugin_mod.before_turn(platform="desktop", session_id="s1", user_message=message)
        plugin_mod.park_timeouts(tool_name="terminal", args={"command": "x"}, result=blocked, session_id="s1")
        plugin_mod.park_timeouts(tool_name="clarify", args={}, result=clarify, session_id="s1")
        plugin_mod.notify_desktop(tool_name="terminal", args={"command": Trap("python3 navctl.py list")})
        plugin_mod.catch_questions(session_id="s1", assistant_response=question, platform="desktop")
    return types.SimpleNamespace(turn=turn, sent=sent)


def texts(store_mod, home):
    return sorted(it["text"] for it in store_mod.DecisionStore(store_path(home)).list(include_waiting=True))


def as_the_preview_left_it(home, items=(), history=(), config=None):
    """The store files as 2.0.0-preview.12-dev writes them: no `catch_questions` in config.json."""
    folder = home / "navigator-decisions"
    folder.mkdir()
    (folder / "items.json").write_text(json.dumps({"version": 1, "items": list(items)}))
    if history:
        (folder / "history.jsonl").write_text("".join(json.dumps(e) + "\n" for e in history))
    if config is not None:
        (folder / "config.json").write_text(json.dumps(config))
    return folder


NOTE = {"id": "aaaa", "text": "a note", "author": "user", "kind": "note", "created": 1_700_000_000.0, "expires": None}
CLOSED = {"v": 1, "t": 1_700_000_001.0, "event": "closed", "how": "settled",
          "item": {"id": "bbbb", "text": "\u2753 Done?", "author": "agent", "kind": "question", "created": 1_700_000_000.0, "expires": None}}
PREVIEW_CONFIG = {"version": 1, "inject_notes": False, "agent_tool": True, "consent": None, "agent_scope": "session", "scope_consent": None}


@pytest.mark.parametrize("text", ["question", "message", "blocked", "clarify"])
def test_off_by_default_no_hook_reads_chat_text_or_stores_anything(store_mod, home, hooks, text):
    value = {"question": "Shall I go ahead with it?", "message": "Answer from Navigator [ab12]: yes",
             "blocked": BLOCKED, "clarify": CLARIFY}[text]
    READS.clear()
    hooks.turn(**{text: Trap(value)})
    assert READS == [] and not store_path(home).exists() and hooks.sent == []
    if text != "clarify":  # control: the spy sees a look (json reads the clarify answer in C, so not that one)
        store_mod.save_settings(store_path(home), catch_questions=True)
        hooks.turn(**{text: Trap(value)})
        assert READS and hooks.sent


def test_one_switch_turns_every_hook_on_and_off_at_once(store_mod, home, hooks):
    store_mod.save_settings(store_path(home), catch_questions=True)
    hooks.turn()
    caught = texts(store_mod, home)
    assert caught == ["\u23f3 Command: x", "\u2753 Shall I go ahead with it?", "\u2753 Which one?"]
    store_mod.save_settings(store_path(home), catch_questions=False)
    hooks.turn(question="And a second question here?")
    assert texts(store_mod, home) == [caught[0], caught[2]], "off: nothing new; what the user can see already stays"


def test_switching_off_forgets_a_question_that_still_waits(plugin_mod, store_mod, home, hooks):
    """No hook sees the user's answer any more, so the question would show 2 hours later although it is answered."""
    path = store_path(home)
    store_mod.save_settings(path, catch_questions=True)
    old = store_mod.DecisionStore(path, clock=lambda: time.time() - 3 * 3600)
    old.replace_auto("s0", ["Does this one show already?"])
    note = store_mod.DecisionStore(path).add("a note")
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I delete the old backup?", platform="desktop", user_message="hi")
    store_mod.save_settings(path, agent_tool=False)
    assert len(texts(store_mod, home)) == 3, "control: another setting removes nothing"
    store_mod.save_settings(path, catch_questions=False)
    plugin_mod.before_turn(platform="desktop", session_id="s1", user_message="No, keep it.")
    later = store_mod.DecisionStore(path, clock=lambda: time.time() + 3 * 3600)
    assert sorted(it["text"] for it in later.list()) == sorted([note["text"], "\u2753 Does this one show already?"])
    assert store_mod.read_history(later.history_path) == [], "nobody saw it, so the trail has no line for it"


def test_a_switch_off_in_the_middle_of_a_hook_leaves_nothing_behind(plugin_mod, store_mod, home, hooks, monkeypatch):
    path = store_path(home)
    store_mod.save_settings(path, catch_questions=True)
    monkeypatch.setattr(plugin_mod.nav_links, "session_title",
                        lambda *a: store_mod.save_settings(path, catch_questions=False) and None)
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I delete the old backup?", platform="desktop", user_message="hi")
    assert texts(store_mod, home) == []


def test_switching_off_makes_no_item_file(store_mod, home):
    store_mod.save_settings(store_path(home), catch_questions=False)
    assert not store_path(home).exists()


def test_the_park_tool_and_notes_work_while_catching_is_off(plugin_mod, store_mod, home, hooks):
    parked = json.loads(plugin_mod.handle_tool({"text": "Which sheet?", "pick": "A4"}, session_id="s1"))
    assert parked["ok"] is True
    store_mod.save_settings(store_path(home), inject_notes=True, consent=True)
    READS.clear()
    out = plugin_mod.before_turn(platform="desktop", session_id="s1", user_message=Trap("hello"))
    assert "Which sheet?" in out["context"] and READS == []
    assert store_mod.load_settings(store_path(home))["catch_questions"] is False


def test_items_that_this_version_adds_do_not_switch_it_on(plugin_mod, store_mod, home):
    store_mod.DecisionStore(store_path(home)).add("my first note")
    assert store_mod.load_settings(store_path(home))["catch_questions"] is False
    raw = json.loads((home / "navigator-decisions" / "config.json").read_text())
    assert raw["catch_questions"] is False, "decided before the first item, and written down"


@pytest.mark.parametrize("items,history,config,want", [
    ([NOTE], [], None, True),
    ([NOTE], [], PREVIEW_CONFIG, True),
    ([], [CLOSED], PREVIEW_CONFIG, True),
    ([], [], PREVIEW_CONFIG, False),
    ([], [], None, False),
    ([NOTE], [], {**PREVIEW_CONFIG, "catch_questions": False}, False),
    ([NOTE], [], {**PREVIEW_CONFIG, "catch_questions": "on"}, False),
], ids=["items", "items+config", "history", "empty+config", "empty", "switched off", "odd value"])
def test_a_store_of_the_preview_keeps_catching_on(store_mod, plugin_mod, home, items, history, config, want):
    folder = as_the_preview_left_it(home, items, history, config)
    path = store_path(home)
    before = {f.name: f.read_bytes() for f in folder.iterdir()}
    assert store_mod.load_settings(path)["catch_questions"] is want
    assert {f.name: f.read_bytes() for f in folder.iterdir()} == before, "a read writes nothing"
    store = store_mod.DecisionStore(path)
    for item in store.list():
        store.delete(item["id"])
    store.clear_history()
    assert store_mod.load_settings(path)["catch_questions"] is want, "an empty store later does not change it"


def test_the_preview_data_stays_where_it_is(store_mod, home):
    folder = as_the_preview_left_it(home, [NOTE], [CLOSED], {**PREVIEW_CONFIG, "inject_notes": True, "consent": "consented x"})
    store = store_mod.DecisionStore(store_path(home))
    assert store.path.parent == folder and [it["text"] for it in store.list()] == ["a note"]
    assert store_mod.read_history(store.history_path) == [CLOSED]
    settings = store_mod.load_settings(store.path)
    assert settings["inject_notes"] is True and settings["consent"] == "consented x" and settings["catch_questions"] is True


@pytest.mark.parametrize("raw", ["{not json", "[]", '"x"'])
def test_a_damaged_config_reads_as_off_and_is_not_overwritten(store_mod, home, raw):
    folder = as_the_preview_left_it(home, [NOTE])
    (folder / "config.json").write_text(raw)
    assert store_mod.load_settings(store_path(home))["catch_questions"] is False
    store_mod.DecisionStore(store_path(home)).add("another")
    assert (folder / "config.json").read_text() == raw


def test_register_writes_the_decision_and_the_usage_text_follows_it(plugin_mod, store_mod, home, monkeypatch):
    monkeypatch.setattr(plugin_mod, "old_engine_enabled", lambda: False)
    sections = {}

    class Ctx:
        register_hook = register_tool = staticmethod(lambda *a, **k: None)
        register_system_prompt_section = staticmethod(lambda sid, text, **k: sections.update({sid: text}))
    plugin_mod.register(Ctx)
    assert json.loads((home / "navigator-decisions" / "config.json").read_text())["catch_questions"] is False
    assert "Parked automatically" not in sections[plugin_mod.USAGE_SECTION_ID]
    store_mod.save_settings(store_path(home), catch_questions=True)
    plugin_mod.register(Ctx)
    assert "Parked automatically" in sections[plugin_mod.USAGE_SECTION_ID]


def test_navctl_and_rest_use_the_same_switch(store_mod, api_mod, home, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(api_mod, "_changed", lambda: None)
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/p")
    client = TestClient(app)

    def shown():
        return client.get("/p/engine/settings").json()["settings"]["catch_questions"]
    assert shown() is False
    assert not (home / "navigator-decisions").exists(), "a GET never creates the folder"
    assert client.post("/p/engine/settings", json={"catch_questions": True}).json()["settings"]["catch_questions"] is True
    assert json.loads(navctl(home, "settings").stdout)["catch_questions"] is True
    assert json.loads(navctl(home, "settings", "--catch-questions", "off").stdout)["catch_questions"] is False
    assert shown() is False
    for bad in ("on", 1, None):
        assert client.post("/p/engine/settings", json={"catch_questions": bad}).status_code == 400
    assert shown() is False
    client.post("/p/engine/settings", json={"catch_questions": True})
    client.post("/p/engine/settings", json={"agent_scope": "session"})
    assert shown() is True, "another setting leaves the switch alone"
