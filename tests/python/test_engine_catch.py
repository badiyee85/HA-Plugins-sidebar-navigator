"""v0.8: questions left at the end of a reply are caught, wait out a quiet window, and are
cleared when the user replies in that chat; parked questions say what they hold up."""

import json
import subprocess
import sys
import types

import pytest

from conftest import PLUGIN_DIR, _load

QUIET = 2 * 3600


@pytest.fixture(scope="module")
def questions_mod():
    return _load("nav_questions", PLUGIN_DIR / "nav_questions.py")


@pytest.fixture
def wired(plugin_mod, home, clock, monkeypatch, interactive, catching):
    """The plugin's hooks on a store in ``home`` whose clock the test controls."""
    path = home / "navigator-decisions" / "items.json"
    monkeypatch.setattr(plugin_mod, "_store", lambda: plugin_mod.nav_store.DecisionStore(path, clock=clock))
    monkeypatch.setattr(plugin_mod, "time", types.SimpleNamespace(time=clock))
    monkeypatch.setattr(plugin_mod.nav_links, "session_title", lambda db, s: "Plan the report")
    monkeypatch.setattr(plugin_mod.nav_links, "current_turn_row", lambda db, s: 42)
    events = []
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: events.append("changed"))
    return types.SimpleNamespace(decisions=plugin_mod._store, events=events, clock=clock)


# -- finding questions in a reply ---------------------------------------------------
def test_extracts_closing_questions_without_markup(questions_mod):
    reply = ("Docs updated.\n\n## Two questions\n"
             "1. **Q22:** By \"cost\", do you mean money or your scanning time?\n"
             "2. **Q35: How are the maps built?** (still the biggest open item)\n"
             "- plain bullet that is not a question\n")
    assert questions_mod.extract_questions(reply) == [
        'Q22: By "cost", do you mean money or your scanning time?',
        "Q35: How are the maps built?",
    ]


def test_code_quotes_headings_tables_and_short_lines_are_not_questions(questions_mod):
    reply = ("```\nwhy does this fail?\n```\n> Did you mean this?\n## Why does it break?\n"
             "| is it? | yes |\nReally?\nThe log says: is it on? It was.\n")
    assert questions_mod.extract_questions(reply) == []


def test_keeps_only_the_last_questions_and_no_duplicates(questions_mod):
    reply = "\n".join(f"Question number {i} for you?" for i in range(8)) + "\nQuestion number 7 for you?"
    found = questions_mod.extract_questions(reply)
    assert found == [f"Question number {i} for you?" for i in range(3, 8)]


def test_long_question_keeps_its_end(questions_mod):
    reply = "Background sentence. " * 40 + "Shall I go ahead with the move?"
    (q,) = questions_mod.extract_questions(reply)
    assert q.endswith("Shall I go ahead with the move?") and len(q) <= questions_mod.MAX_QUESTION_CHARS


def test_same_question_matches_a_reworded_copy(questions_mod):
    asked = "Demo Q21: What does the order number look like on your printed forms (how many characters)?"
    assert questions_mod.same_question("What does the order number look like on your printed forms?", asked)
    assert not questions_mod.same_question("Should I restart the laptop now?", asked)


# -- the store's quiet window -------------------------------------------------------
def test_caught_questions_wait_out_the_quiet_window(store_mod, tmp_path, clock):
    pad = store_mod.DecisionStore(tmp_path / "items.json", clock=clock)
    removed, added = pad.replace_auto("s1", ["Shall I go ahead?"], ref={"session": "s1", "row": 7})
    assert removed == [] and added[0]["auto"] and added[0]["text"].startswith(store_mod.QUESTION_MARK)
    assert pad.list() == [] and len(pad.list(include_waiting=True)) == 1
    clock.t += QUIET - 1
    assert pad.list() == []
    clock.t += 2
    (q,) = pad.list()
    assert q["kind"] == "question" and q["ref"] == {"session": "s1", "row": 7}


def test_replace_auto_only_touches_that_chats_caught_questions(store_mod, tmp_path, clock):
    pad = store_mod.DecisionStore(tmp_path / "items.json", clock=clock)
    manual = pad.add("Parked by hand?", author="agent", kind="question", ref={"session": "s1", "row": 1})
    pad.add("a note")
    pad.replace_auto("s2", ["Other chat question?"])
    pad.replace_auto("s1", ["First question here?"])
    removed, added = pad.replace_auto("s1", ["Second question here?"])
    assert [it["text"] for it in removed] == ["\u2753 First question here?"]
    texts = {it["text"] for it in pad.list(include_waiting=True)}
    assert texts == {manual["text"], "a note", "\u2753 Other chat question?", "\u2753 Second question here?"}
    removed, _ = pad.replace_auto("s1", [])
    assert len(removed) == 1 and len(pad.list(include_waiting=True)) == 3


def test_replace_auto_never_pushes_out_notes_when_full(store_mod, tmp_path, clock):
    pad = store_mod.DecisionStore(tmp_path / "items.json", clock=clock)
    for i in range(store_mod.MAX_ITEMS - 1):
        pad.add(f"note {i}")
    _, added = pad.replace_auto("s1", ["One fits?", "Two do not?"])
    assert len(added) == 1 and len(pad.list(include_waiting=True)) == store_mod.MAX_ITEMS


def test_replace_auto_refuses_a_ref_to_another_chat(store_mod, tmp_path, clock):
    pad = store_mod.DecisionStore(tmp_path / "items.json", clock=clock)
    with pytest.raises(store_mod.StoreError):
        pad.replace_auto("s1", ["x?"], ref={"session": "s2", "row": 1})
    with pytest.raises(store_mod.StoreError):
        pad.replace_auto("bad session id!", ["x?"])


def test_why_is_for_questions_only_and_editable(store_mod, tmp_path, clock):
    pad = store_mod.DecisionStore(tmp_path / "items.json", clock=clock)
    q = pad.add("Which sheet?", author="agent", kind="question", why="  the printable\n mock-ups ")
    assert q["why"] == "the printable mock-ups"
    with pytest.raises(store_mod.StoreError):
        pad.add("note", why="nothing")
    note = pad.add("note")
    with pytest.raises(store_mod.StoreError):
        pad.update(note["id"], why="nothing")
    assert pad.update(q["id"], why="")["why"] is None
    assert len(pad.update(q["id"], why="x" * 999)["why"]) == store_mod.MAX_WHY_CHARS


def test_untrusted_file_cannot_hide_notes_or_fake_caught_items(store_mod, tmp_path, clock):
    path = tmp_path / "items.json"
    base = {"created": clock.t, "expires": None}
    path.write_text(json.dumps({"items": [
        {**base, "id": "aaaa", "text": "note", "author": "user", "show_after": clock.t + 999, "auto": True, "why": "x"},
        {**base, "id": "bbbb", "text": "\u2753 q?", "author": "agent", "kind": "question", "auto": "yes",
         "show_after": "later", "why": 5},
    ]}))
    items = {it["id"]: it for it in store_mod.DecisionStore(path, clock=clock).list()}
    assert set(items) == {"aaaa", "bbbb"}, "a note is never hidden by a quiet window"
    assert items["aaaa"]["auto"] is False and items["aaaa"]["why"] is None and items["aaaa"]["show_after"] is None
    assert items["bbbb"]["auto"] is False and items["bbbb"]["why"] is None and items["bbbb"]["show_after"] is None


def test_context_says_what_a_question_holds_up(store_mod, clock):
    item = {"id": "abcd", "text": "\u2753 Which sheet?", "author": "agent", "kind": "question",
            "created": clock.t, "expires": None, "why": "the printable mock-ups"}
    out = store_mod.render_context([item], clock.t)
    assert "Which sheet? (holds up: the printable mock-ups)" in out


# -- the hooks ------------------------------------------------------------------------
REPLY = "Docs updated.\n\n1. **Q22:** Money or your scanning time?\n2. **Q17:** Copy the A–D sheet?\n"


def test_turn_end_catches_questions_hidden_until_the_chat_goes_quiet(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop")
    waiting = wired.decisions().list(include_waiting=True)
    assert sorted(it["text"] for it in waiting) == [
        "\u2753 Plan the report: Q17: Copy the A–D sheet?",
        "\u2753 Plan the report: Q22: Money or your scanning time?",
    ]
    assert all(it["auto"] and it["ref"] == {"session": "s1", "row": 42} for it in waiting)
    assert wired.decisions().list() == [] and plugin_mod.before_turn(platform="desktop", session_id="other") is None
    wired.clock.t += QUIET + 1
    assert len(wired.decisions().list()) == 2
    assert plugin_mod.before_turn(platform="desktop", session_id="other", user_message="hi") is None, \
        "note injection is off by default"
    plugin_mod.nav_store.save_settings(wired.decisions().path, inject_notes=True, consent=True)
    assert plugin_mod.before_turn(platform="desktop", session_id="other", user_message="hi") is None, \
        "chat s1's question stays out of chat other in the default scope"
    plugin_mod.nav_store.save_settings(wired.decisions().path, agent_scope="all", scope_consent=True)  # the old reach
    assert "Q22" in plugin_mod.before_turn(platform="desktop", session_id="other", user_message="hi")["context"]


def test_user_replying_in_that_chat_clears_them(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop")
    out = plugin_mod.before_turn(platform="desktop", session_id="s1", user_message="money, and yes copy it")
    assert wired.decisions().list(include_waiting=True) == []
    assert out is None, "nothing had reached Decisions yet, so there is nothing to tell the agent"


def test_replying_after_they_showed_tells_agent_what_was_cleared(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop")
    wired.clock.t += QUIET + 1
    out = plugin_mod.before_turn(platform="desktop", session_id="s1",
                                user_message=[{"type": "text", "text": "back"}, {"type": "image_url"}])
    assert wired.decisions().list(include_waiting=True) == []
    assert "Park again" in out["context"] and "Q22" in out["context"] and "Q17" in out["context"]
    assert wired.events, "the pane is told a visible question went away"


def test_background_notices_and_other_chats_do_not_clear_them(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop")
    plugin_mod.before_turn(platform="desktop", session_id="s1",
                          user_message="[IMPORTANT: Background process proc_1 exited (exit code 0).]")
    plugin_mod.before_turn(platform="desktop", session_id="s1", user_message=[
        {"type": "text", "text": "[IMPORTANT: Background process proc_2 exited (exit code 1).]"}])
    plugin_mod.before_turn(platform="desktop", session_id="s2", user_message="hello")
    plugin_mod.before_turn(platform="desktop", session_id="s1", parent_session_id="p", user_message="sub")
    assert len(wired.decisions().list(include_waiting=True)) == 2


def test_next_turn_replaces_the_previous_catch(plugin_mod, wired):
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop")
    plugin_mod.catch_questions(session_id="s1", assistant_response="Done. Shall I push it now?", platform="desktop",
                               user_message="money, copy it")
    (q,) = wired.decisions().list(include_waiting=True)
    assert q["text"].endswith("Done. Shall I push it now?")
    plugin_mod.catch_questions(session_id="s1", assistant_response="All done.", platform="desktop")
    assert len(wired.decisions().list(include_waiting=True)) == 1, "no known message of the user: nothing goes away"
    plugin_mod.catch_questions(session_id="s1", assistant_response="All done.", platform="desktop", user_message="yes")
    assert wired.decisions().list(include_waiting=True) == []


@pytest.mark.parametrize("platform", ["cron", "curator", "subagent", "kanban", "oneshot"])
def test_background_turns_are_never_caught(plugin_mod, wired, platform):
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform=platform)
    assert wired.decisions().list(include_waiting=True) == []


def test_catch_skips_what_agent_already_parked_by_hand(plugin_mod, wired):
    wired.decisions().add("Demo: Q22: money or your scanning time?", author="agent", kind="question")
    plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop")
    auto = [it["text"] for it in wired.decisions().list(include_waiting=True) if it["auto"]]
    assert auto == ["\u2753 Plan the report: Q17: Copy the A–D sheet?"]


def test_catch_never_raises(plugin_mod, monkeypatch, catching):
    def boom():
        raise OSError("disk gone")
    monkeypatch.setattr(plugin_mod, "_store", boom)
    assert plugin_mod.catch_questions(session_id="s1", assistant_response=REPLY, platform="desktop") is None
    assert plugin_mod.before_turn(platform="desktop", session_id="s1", user_message="hi") is None


def test_usage_note_teaches_blocks_and_continue(plugin_mod):
    usage = plugin_mod.USAGE
    assert "--blocks" in usage and "Continue from Navigator [ID]" in usage and "2 hours" in usage
    assert "holding_up" in usage and plugin_mod.TOOL_NAME in usage
    assert "from Scratchpad [ID]" in usage, "the agent is told old markers mean the same"


# -- navctl ----------------------------------------------------------------------------
def navctl(home, *args):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin"}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args],
                          capture_output=True, text=True, env=env)


def test_navctl_blocks_on_ask_and_edit(home):
    r = navctl(home, "ask", "Which sheet?", "--project", "Demo", "--blocks", "the mock-ups", "--no-link")
    assert r.returncode == 0 and "holds up: the mock-ups" in r.stdout
    (q,) = json.loads(navctl(home, "list", "--questions", "--json").stdout)["items"]
    assert q["why"] == "the mock-ups"
    assert navctl(home, "edit", q["id"], "--blocks", "printing").returncode == 0
    (q,) = json.loads(navctl(home, "list", "--json").stdout)["items"]
    assert q["why"] == "printing"


def test_navctl_list_waiting_shows_caught_questions(home, store_mod):
    store_mod.DecisionStore(home / "navigator-decisions" / "items.json").replace_auto("s1", ["Shall I go ahead?"])
    assert "(the store is empty)" in navctl(home, "list").stdout
    out = navctl(home, "list", "--questions", "--waiting").stdout
    assert "Shall I go ahead?" in out and "shows in" in out
