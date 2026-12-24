"""The trail keeps what the user wrote after a question.

Real hooks, tool, command line and REST routes on a store in a temporary home. Dummy text only."""

import json
import sqlite3
import subprocess
import sys
import time
import types

import pytest

from conftest import PLUGIN_DIR

SECRET = "dummy-secret-0000"
NOTICE = "[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: true\nOutput:\n]"
MARK = "\u2026 [shortened]"
DESKTOP = {"name": "hermes-desktop", "version": "2.1.0", "kind": "desktop"}  # what the real Desktop says it is


@pytest.fixture
def chat(plugin_mod, store_mod, api_mod, home, interactive, catching, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: None)
    turn = {"client": dict(DESKTOP)}
    surface = types.ModuleType("gateway.session_surface")
    surface._surface_turn = types.SimpleNamespace(get=lambda: turn)
    monkeypatch.setitem(sys.modules, "gateway.session_surface", surface)
    signals = types.SimpleNamespace(turn_client=lambda: dict(DESKTOP))
    monkeypatch.setattr(plugin_mod, "_CTX", signals)
    monkeypatch.setattr(api_mod, "_changed", lambda: None)
    # Stand in for Hermes' redactor, which is not importable here.
    monkeypatch.setattr(store_mod, "_REDACT", lambda text, **_kw: text.replace(SECRET, "***"))
    app = FastAPI()
    app.include_router(api_mod.router)
    rest = TestClient(app)

    def say(message, session="s1", platform="desktop", row=(), **kw):
        history = [{"role": "assistant", "content": "earlier"}, {"role": "user", "content": message, **dict(row)}]
        out = plugin_mod.before_turn(**{"platform": platform, "session_id": session, "user_message": message,
                                        "conversation_history": history, **kw})
        return (out or {}).get("context", "")

    def tool(session="s1", **args):
        return json.loads(plugin_mod.handle_tool(args, session_id=session))

    def park(text, session="s1", **kw):
        return tool(session, text=text, **kw)["parked"]

    def shown():
        return rest.get("/engine/decisions").json()

    def trail(item_id):
        return next(e for e in shown()["trail"] if e["id"] == item_id)

    def words(item_id):
        return (trail(item_id).get("reply") or {}).get("text")

    def catch(**setting):
        store_mod.save_settings(catching, **setting)
    return types.SimpleNamespace(say=say, tool=tool, park=park, shown=shown, trail=trail, words=words, catch=catch, signals=signals,
                                 rest=rest, store=plugin_mod._store, home=home, path=catching, turn=turn)


def navctl(home, *args, session=None):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin", **({"HERMES_SESSION_ID": session} if session else {})}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args], capture_output=True, text=True, env=env, timeout=30)


# -- 1. the words stay, however the question closes ----------------------------------------------
CLOSES = {
    "settled": lambda chat, item: chat.tool(action="settle", id=item),
    "navctl": lambda chat, item: navctl(chat.home, "rm", item),
    "dropped": lambda chat, item: chat.rest.delete(f"/engine/items/{item}"),
}


@pytest.mark.parametrize("close", CLOSES.values(), ids=CLOSES)
def test_the_next_message_of_the_user_stays_with_a_closed_question(chat, close):
    item = chat.park("Which sheet do we print?")
    chat.say("The A4 one,\nplease.")
    close(chat, item)
    entry = chat.trail(item)
    assert entry["reply"]["text"] == "The A4 one,\nplease." and entry["reply"]["t"] >= entry["created"]
    assert entry["outcome"] != "answered", "nobody said that this message was the answer"


def test_the_words_stay_when_the_timer_runs_out(chat, store_mod):
    old = store_mod.DecisionStore(chat.path, clock=lambda: time.time() - 7200)
    item = old.add("Short one?", author="agent", kind="question", ttl="1h", ref={"session": "s1", "row": None})["id"]
    old.note_reply(["s1"], "in a minute")
    assert chat.words(item) == "in a minute" and chat.trail(item)["how"] == "timed_out"


def test_a_caught_question_that_a_reply_clears_keeps_that_reply(chat, plugin_mod):
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I deploy the demo app now?", platform="desktop", user_message="hi")
    chat.say("not today")
    (entry,) = chat.shown()["trail"]
    assert (entry["how"], entry["reply"]["text"], entry["outcome"]) == ("cleared_by_reply", "not today", "replied")


def test_the_first_message_after_the_question_is_the_next_message(chat):
    item = chat.park("Which sheet?")
    for i in range(1, 9):
        chat.say(f"message {i}")
    chat.tool(action="settle", id=item)
    assert chat.words(item) == "message 1"


def test_no_reply_after_the_question_leaves_no_words(chat):
    chat.say("this one came before the question")
    item = chat.park("Which sheet?")
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is None and chat.trail(item)["outcome"] == "settled"


def test_a_reply_reaches_only_the_questions_of_its_chat(chat):
    here, there = chat.park("Which sheet?"), chat.park("Which room?", session="s2")
    assert navctl(chat.home, "ask", "Which day?", "--no-link").returncode == 0
    nowhere = next(it["id"] for it in chat.store().list() if it["ref"] is None)
    chat.say("A4")
    for item in (here, there, nowhere):
        chat.tool(action="settle", id=item)
    assert [chat.words(i) for i in (here, there, nowhere)] == ["A4", None, None]


def test_a_reply_after_a_compaction_belongs_to_the_question_before_it(chat):
    with sqlite3.connect(chat.home / "state.db") as db:
        db.execute("CREATE TABLE sessions(id TEXT, title TEXT, parent_session_id TEXT, end_reason TEXT)")
        db.execute("CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT)")
        db.executemany("INSERT INTO sessions VALUES(?, NULL, ?, ?)", [("s1", None, "compression"), ("new", "s1", None)])
    db.close()
    item = chat.park("Which sheet?")
    chat.say("A4", session="new")
    chat.tool("new", action="settle", id=item)
    assert chat.words(item) == "A4"


FORKS = {"branch": {"_branched_from": "s1"}, "delegated chat": {"_delegate_from": "s1"}, "reset": {"_reset_from": "s1"},
         "tool chat": {"source": "tool"}, "marks that nobody can read": "{"}
CONTINUATIONS = {"no marks": None, "an inherited mark": {"_branched_from": "older"}, "other settings": {"model": "x"}}


def compacted(chat, config):
    """Chat ``s1`` ended in a compaction, and ``new`` is a child of it."""
    source = config.pop("source") if isinstance(config, dict) and "source" in config else "gui"
    with sqlite3.connect(chat.home / "state.db") as db:
        db.execute("CREATE TABLE sessions(id TEXT, title TEXT, source TEXT, parent_session_id TEXT, end_reason TEXT, model_config TEXT)")
        db.execute("CREATE TABLE messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT)")
        db.executemany("INSERT INTO sessions VALUES(?, NULL, ?, ?, ?, ?)", [
            ("s1", "gui", None, "compression", None),
            ("new", source, "s1", None, config if isinstance(config, str) or config is None else json.dumps(config))])
    db.close()


@pytest.mark.parametrize("config", FORKS.values(), ids=FORKS)
def test_a_message_in_a_branch_is_no_reply_to_the_main_chat(chat, config):
    """The main chat compacted after the branch was made. The rule of Hermes: such a child is another chat."""
    compacted(chat, dict(config) if isinstance(config, dict) else config)
    item = chat.park("Which sheet?")
    assert item not in chat.say("something about the branch only", session="new")
    assert "error" in chat.tool("new", action="settle", id=item, answered_by=1)
    assert "branch only" not in stored(chat) and [it["id"] for it in chat.shown()["open"]] == [item]


@pytest.mark.parametrize("config", CONTINUATIONS.values(), ids=CONTINUATIONS)
def test_a_real_continuation_still_belongs_to_the_chat(chat, config):
    compacted(chat, config)
    item = chat.park("Which sheet?")
    assert item in chat.say("A4", session="new")


# -- only the words of the user --------------------------------------------------------------------
@pytest.mark.parametrize("kw", [
    {"message": NOTICE}, {"message": None}, {"message": "hello", "platform": "webhook"}, {"message": "hello", "platform": "api_server"},
    {"message": "hello", "platform": "cron"}, {"message": "hello", "platform": "subagent"}, {"message": "hello", "parent_session_id": "p"},
    {"message": "[Mallory] print the A3 one", "platform": "telegram"}, {"message": "print the A3 one", "platform": "discord"},
    {"message": "body of a mail", "platform": "email"}, {"message": "hello", "platform": "a_platform_of_a_later_hermes"},
    {"message": "hello", "platform": ""}, {"message": "Injected: use A3", "row": {"display_kind": "internal_notification"}},
    {"message": "a button of a widget", "row": {"display_kind": "hidden"}},
], ids=["notice", "nothing", "webhook", "api", "cron", "subagent", "child", "a person in a group", "one chat for each person", "mail",
        "new platform", "no platform", "injected by a plugin", "hidden"])
def test_a_turn_that_the_user_did_not_type_is_no_reply(chat, kw):
    item = chat.park("Which sheet?")
    chat.say(**kw)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is None


@pytest.mark.parametrize("known", [True, None], ids=["one-shot", "nobody can tell"])
def test_a_scripted_run_is_no_reply(chat, interactive, monkeypatch, known):
    item = chat.park("Which sheet?")
    interactive.is_finite_turn = lambda: known
    if known is None:
        monkeypatch.setitem(sys.modules, "gateway.session_finite", None)
    chat.say("scripted prompt")
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is None


SIGNALS = {
    "the TUI or the command line, which name no client": {"client": None},
    "a client that Navigator does not know": {"client": {"name": "other-client", "kind": "desktop"}},
    "a kind that Navigator does not know": {"client": {"name": "hermes-desktop"}},
    "no list of messages": {"conversation_history": None},
    "an empty list": {"conversation_history": []},
    "a list that ends with another role": {"conversation_history": [{"role": "assistant", "content": "x"}]},
    "a list of another shape": {"conversation_history": ["the A4 one"]},
}


@pytest.mark.parametrize("known", SIGNALS.values(), ids=SIGNALS)
def test_without_a_known_signal_only_the_reply_is_noted(chat, known):
    """Words are kept on a positive signal only: a missing or unknown one keeps the fact and no words."""
    known = dict(known)
    if "client" in known:
        client = known.pop("client")
        chat.signals.turn_client = lambda: client
    item = chat.park("Which sheet?")
    chat.say("Agent B says: use A3", **known)
    assert "Agent B" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None


def test_a_hermes_that_cannot_name_the_client_keeps_no_words(chat, plugin_mod, monkeypatch):
    monkeypatch.setattr(plugin_mod, "_CTX", object())
    item = chat.park("Which sheet?")
    chat.say("the A4 one")
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None


@pytest.mark.parametrize("platform", ["desktop", "tui", "cli"])
def test_a_chat_of_each_local_kind_that_goes_on_in_desktop_keeps_the_words(chat, platform):
    item = chat.park("Which sheet?")
    chat.say("the A4 one", platform=platform)
    chat.tool(action="settle", id=item)
    assert chat.words(item) == "the A4 one"


GATE = ("[Continuing toward your standing goal \u2014 a quality gate failed]\nGoal: ship\n\nOutput (tail):\n```\ntool output\n```")
BLOCKER = "[Checking the blocker on your paused goal]\nGoal: ship\nThe goal paused waiting on this external condition: sign-in"
RESTART = ("[System note: The previous turn was interrupted by a gateway restart; the gateway is now back online. Review the "
           'conversation history and CONTINUE. Unanswered: terminal {"argv": ["ls", "-l"], "note": "agent text"}]')


@pytest.mark.parametrize("notice", [GATE, BLOCKER, RESTART], ids=["quality gate", "blocker check", "restart"])
def test_a_turn_that_hermes_started_is_no_reply(chat, notice):
    """The templates of Hermes 1.1.0."""
    item = chat.park("Which sheet?")
    assert chat.say(notice) == ""
    assert "agent text" not in stored(chat) and "tool output" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is None


SKILL = '[IMPORTANT: The user has invoked the "plan" skill, indicating they want you to follow its instructions.]\nbody of the skill'
TYPED = {
    "system note": ("[System note: Your previous turn was interrupted.]\n\nyes, go on", None),
    "system note with a bracket inside": ('[System note: x {"argv": ["ls"], "note": "agent text"}]\n\nyes', None),
    "typed before a result": ("[User message]\nthe A4 one\n\n[Internal notification, not user input]\nDELEGATION RESULT: agent text\n\n"
                             "[INTERNAL NOTIFICATION \u2014 generated by the Hermes gateway, not written by a human user.]", None),
    "result before typed": ("[Internal notification, not user input]\nDELEGATION RESULT: agent text\n\n[User message]\nthe A4 one", None),
    "group round": ('[Group chat: "Demo"] You are @one, one participant in a group chat with @two and the user.\n  @two: use A3', None),
    "voice message": ('"the A4 one"\n[User sent audio: /tmp/a.ogg]', None),
    "caption of Hermes": ("What do you see in this image?\n\n[Image attached at: /tmp/a.png]", None),
    "caption of Hermes for a file": ("What's in this attachment?", None),
    "placeholder of Hermes": ("(The user sent a message with no text content)", None),
    "quoted message": ('[Replying to your previous message: "Shall I?\nOr not?"]\n\nyes', "yes"),
    "quote with an end inside": ('[Replying to: "a "x"]\n\nb"]\n\nyes', None),
    "skill": (SKILL, None),
    "attached file": ("use this\n\n--- Attached Context ---\n\ntext of the file", "use this"),
    "image path": ("this one\n\n[Image attached at: /tmp/a.png]", "this one"),
    "described image": ("[The user sent an image~ Here's what I can see:\na cat]\nthis one", None),
    "image only": ([{"type": "image_url"}], None),
    "parts": ([{"type": "text", "text": "this one"}, {"type": "image_url"}], "this one"),
    "a bracket": ("[draft] yes", None),
    "a bracket later in the line": ("yes [draft]\n- [ ] one", "yes [draft]\n- [ ] one"),
    "half an emoji": ("yes \ud83d", "yes \ufffd"),
    "control characters": ("yes\x00\x1b[0m,\tdo\nit", "yes[0m,\tdo\nit"),
}


@pytest.mark.parametrize("message, want", TYPED.values(), ids=TYPED)
def test_only_what_the_user_typed_is_kept(chat, message, want):
    item = chat.park("Which sheet?")
    chat.say(message)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is not None, "the user did reply"
    assert chat.words(item) == want


def test_the_text_of_a_button_is_not_the_users_own_message(chat):
    """A click names one question. The other open question of the chat got no reply."""
    clicked, other = chat.park("Ship it?", pick="yes"), chat.park("Which sheet?")
    chat.say(f"Answer from Navigator [{clicked}]: yes (re: Ship it?)")
    assert navctl(chat.home, "rm", clicked, other).returncode == 0
    assert chat.trail(clicked)["outcome"] == "answered" and chat.trail(clicked)["clicks"][0]["choice"] == "yes"
    assert chat.trail(clicked)["reply"] is None and chat.trail(other)["reply"] is None


# -- secrets, length, the switch, clear trail ------------------------------------------------------
def stored(chat):
    return "".join(f.read_text(errors="replace") for f in chat.path.parent.iterdir() if f.is_file())


def test_a_reply_that_looks_like_a_secret_is_not_stored(chat):
    item = chat.park("Which key?")
    chat.say(f"use {SECRET} for it")
    assert SECRET not in stored(chat) and "for it" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None


MENTIONS = ["the password is Dummy-Pass-99", "Passwords: a, b", "my passphrase", "the passcode", "pwd: x", "my bank PIN is 482913", "use pin 4829",
            "a one-time code", "the one time password", "OTP 55", "my 2FA", "the verification code", "the code is 123456", "123456 is the code",
            "token is 9f8e7d6c", "the accessToken", "my API key", "use this key: abc", "the apikey", "SSH_KEY=x", "the secret is x",
            "my credentials"]
NO_MENTION = ["the A4 one", "the monkey on the keyboard", "keynote", "spinning", "opinion", "use code page 12", "encode it", "yes, all 2000 of them"]


@pytest.mark.parametrize("message", MENTIONS)
def test_a_reply_that_mentions_a_secret_is_not_stored(chat, message):
    item = chat.park("How do I sign in?")
    chat.say(message)
    assert message not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None


@pytest.mark.parametrize("message", NO_MENTION)
def test_other_words_are_no_mention_of_a_secret(chat, message):
    item = chat.park("Which one?")
    chat.say(message)
    chat.tool(action="settle", id=item)
    assert chat.words(item) == message


def test_the_check_of_hermes_also_looks_for_a_login_in_an_address(chat, store_mod, monkeypatch):
    """Hermes leaves these alone unless the caller asks."""
    monkeypatch.setattr(store_mod, "_REDACT", lambda text, force=False, redact_url_credentials=False:
                        text.replace("Dummy0", "***") if force and redact_url_credentials else text)
    item = chat.park("Which page?")
    chat.say("https://example.com/x?sig=Dummy0")
    assert "Dummy0" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.words(item) is None


def test_a_button_text_that_the_user_changed_is_checked_too(chat):
    item = chat.park("How do I sign in?", pick="with the key")
    chat.say(f"Answer from Navigator [{item}]: with the key (re: How do I sign in?)")
    assert chat.shown()["open"][0]["clicks"][-1]["choice"] == "with the key", "the text of a button is not the user's secret"
    chat.say(f"Answer from Navigator [{item}]: the password is Dummy-Pass-99")
    assert "Dummy-Pass-99" not in stored(chat)
    assert [c["choice"] for c in chat.shown()["open"][0]["clicks"]] == ["with the key", None], "that the user answered stays"


def test_a_message_is_not_checked_when_no_question_is_open(chat, store_mod, monkeypatch):
    """The check of a large paste takes seconds. A chat with no open question must not wait for it."""
    checked = []
    monkeypatch.setattr(store_mod, "_REDACT", lambda text, **_kw: checked.append(text) or text)
    chat.park("Which room?", session="s2")
    chat.store().add("a private note", ref={"session": "s1", "row": None})
    chat.say("a large paste")
    assert checked == []
    chat.park("Which sheet?")
    chat.say("the A4 one")
    assert checked == ["the A4 one"], "control"


def test_many_empty_lines_do_not_slow_the_turn(chat):
    chat.park("Which sheet?")
    started = time.monotonic()
    chat.say("a" + "\n" * 60_000 + "b")
    assert time.monotonic() - started < 5


def test_a_secret_past_the_cut_also_counts(chat):
    item = chat.park("Which key?")
    chat.say("x" * 3000 + SECRET)
    chat.tool(action="settle", id=item)
    assert chat.words(item) is None


@pytest.mark.parametrize("guard", ["missing", "fails"])
def test_no_words_are_stored_when_nobody_can_look_for_a_secret(chat, store_mod, monkeypatch, guard):
    def broken(*_a, **_k):
        raise RuntimeError("no guard")
    monkeypatch.setattr(store_mod, "_REDACT", False if guard == "missing" else broken)
    item = chat.park("Which key?")
    chat.say("the blue one")
    assert "the blue one" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"]


def test_a_long_reply_is_shortened_with_a_mark(chat):
    item = chat.park("Which sheet?")
    chat.say("w" * 2001)
    chat.tool(action="settle", id=item)
    assert len(chat.words(item)) <= 2000 and chat.words(item).startswith("www") and chat.words(item).endswith(MARK)
    fits = chat.park("And now?")
    chat.say("w" * 2000)
    chat.tool(action="settle", id=fits)
    assert chat.words(fits) == "w" * 2000


def test_a_long_answer_of_a_click_is_shortened_with_a_mark(chat):
    item = chat.park("Which sheet?")
    chat.say(f"Answer from Navigator [{item}]: " + "w" * 2500)
    (click,) = chat.shown()["open"][0]["clicks"]
    assert len(click["choice"]) <= 2000 and click["choice"].endswith(MARK)


def test_nothing_is_stored_while_catching_is_off(chat):
    chat.catch(catch_questions=False)
    item = chat.park("Which sheet?")
    chat.say("words of the user")
    assert "words of the user" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is None


def test_the_switch_that_goes_off_in_the_middle_of_a_hook_wins(chat, plugin_mod, monkeypatch):
    item = chat.park("Which sheet?")
    monkeypatch.setattr(plugin_mod.nav_links, "typed_words", lambda text: chat.catch(catch_questions=False) or text)
    chat.say("words of the user")
    assert "words of the user" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"] is None


def test_switching_off_forgets_the_words_of_open_questions(chat):
    item = chat.park("Which sheet?")
    chat.say("words of the user")
    assert "words of the user" in stored(chat), "control"
    chat.catch(agent_tool=True)
    assert "words of the user" in stored(chat), "control: another setting forgets nothing"
    chat.catch(catch_questions=False)
    assert "words of the user" not in stored(chat)
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None, "that the user replied stays true"


def test_clear_trail_removes_the_replies_too(chat):
    closed, still = chat.park("Which sheet?"), chat.park("Which room?")
    chat.say("words of the user")
    chat.tool(action="settle", id=closed)
    assert stored(chat).count("words of the user") == 2, "control: one closed, one open"
    assert chat.rest.delete("/engine/history").json() == {"cleared": True}
    assert "words of the user" not in stored(chat) and [it["id"] for it in chat.shown()["open"]] == [still]


def set_aside(chat):
    """The store file is damaged while it holds words, and the next access sets it aside."""
    chat.park("Which sheet?")
    chat.say("words of the user")
    chat.path.write_text(chat.path.read_text()[:-3])
    assert chat.shown()["open"] == [] and "words of the user" in stored(chat), "control: they are in the file that was set aside"


def test_clear_trail_removes_a_damaged_file_that_was_set_aside(chat):
    set_aside(chat)
    assert chat.rest.delete("/engine/history").json() == {"cleared": True}
    assert "words of the user" not in stored(chat)


def test_switching_off_never_deletes_the_only_copy_of_a_damaged_store(chat):
    set_aside(chat)
    assert not chat.path.exists(), "control: there is no store file now"
    chat.catch(catch_questions=False)
    assert "words of the user" in stored(chat), "a switch must not destroy notes; Clear trail asks first and may"


def test_switching_off_on_a_damaged_store_keeps_the_copy_it_has_just_set_aside(chat):
    chat.park("Which sheet?")
    chat.say("words of the user")
    chat.path.write_text(chat.path.read_text()[:-3])
    chat.catch(catch_questions=False)
    assert "words of the user" in stored(chat)


def test_the_wording_of_a_voice_call_is_not_the_users_words(chat):
    item = chat.park("Which sheet?")
    chat.turn["surface"] = "voice-live"
    chat.say("Print the poster on A3 paper, as the user requested.")
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None, "that the user replied stays true"
    assert "as the user requested" not in stored(chat)


def test_a_turn_with_another_surface_keeps_the_words(chat):
    item = chat.park("Which sheet?")
    chat.turn["surface"] = "hud"
    chat.say("the A4 one")
    chat.tool(action="settle", id=item)
    assert chat.words(item) == "the A4 one"


@pytest.mark.parametrize("module", [None, types.ModuleType("gateway.session_surface")], ids=["missing", "changed"])
def test_a_hermes_that_cannot_tell_the_surface_keeps_no_words(chat, monkeypatch, module):
    item = chat.park("Which sheet?")
    monkeypatch.setitem(sys.modules, "gateway.session_surface", module)
    chat.say("the A4 one")
    chat.tool(action="settle", id=item)
    assert chat.trail(item)["reply"]["t"] and chat.words(item) is None


def test_the_template_of_a_blueprint_command_is_not_the_users_words(chat):
    item = chat.park("Which sheet?")
    chat.say("Set up the 'Morning briefing' automation for me (automation blueprint 'morning'). A daily summary.\n\n"
             "Ask me for each of these, one at a time.")
    chat.tool(action="settle", id=item)
    assert chat.words(item) is None


def test_switching_off_with_a_full_disk_says_that_the_words_are_still_there(chat, store_mod, monkeypatch):
    chat.park("Which sheet?")
    chat.say("words of the user")
    real = store_mod._write_private

    def full(path, text):
        if path.name == "items.json":
            raise OSError(28, "No space left on device")
        return real(path, text)
    monkeypatch.setattr(store_mod, "_write_private", full)
    answer = chat.rest.post("/engine/settings", json={"catch_questions": False})
    assert answer.status_code == 400 and "could not be removed" in answer.json()["detail"]
    assert store_mod.load_settings(chat.path)["catch_questions"] is False, "nothing new is read"
    monkeypatch.setattr(store_mod, "_write_private", real)
    assert chat.rest.post("/engine/settings", json={"catch_questions": False}).status_code == 200
    assert "words of the user" not in stored(chat)


@pytest.mark.parametrize("mark", ["\u2028", "\u2029", "\x85"], ids=["U+2028", "U+2029", "U+0085"])
def test_a_pasted_line_separator_does_not_hide_the_closed_question(chat, mark):
    item = chat.park("Which sheet?")
    chat.say(f"one{mark}two")
    chat.tool(action="settle", id=item)
    assert chat.words(item) == f"one{mark}two"
    assert [e["item"]["id"] for e in chat.rest.get("/engine/history").json()["events"]] == [item]
    assert item in navctl(chat.home, "history").stdout


def test_a_repeated_click_with_a_line_separator_is_one_click(chat):
    item = chat.park("Which sheet?")
    for _ in range(2):
        chat.say(f"Answer from Navigator [{item}]: one\u2028two")
    assert len(chat.shown()["open"][0]["clicks"]) == 1


def test_the_import_reads_a_line_with_a_line_separator(chat, import_mod, tmp_path):
    old = tmp_path / "old"
    old.mkdir()
    item = {"id": "cd34", "text": "\u2753 one\u2028two?", "author": "agent", "kind": "question", "created": 1.0, "expires": None}
    (old / "pad-history.jsonl").write_text(json.dumps({"v": 1, "t": 5.0, "event": "closed", "how": "settled", "item": item},
                                                      ensure_ascii=False) + "\n", encoding="utf-8")
    assert import_mod.import_pad(chat.store(), folder=old)["events_added"] == 1


# -- old files, damaged files, other readers -------------------------------------------------------
def test_old_store_files_stay_readable_and_get_no_answer(chat):
    old = {"id": "ab12", "text": "\u2753 Old one?", "author": "agent", "kind": "question", "created": 1.0, "expires": None,
           "ref": {"session": "s1", "row": None}}
    chat.path.write_text(json.dumps({"version": 1, "items": [old]}))
    chat.path.with_name("history.jsonl").write_text(json.dumps(
        {"v": 1, "t": 5.0, "event": "closed", "how": "settled", "item": {**old, "id": "cd34"}}) + "\n")
    assert chat.trail("cd34")["reply"] is None and chat.trail("cd34")["outcome"] == "settled"
    chat.say("A4")
    chat.tool(action="settle", id="ab12")
    assert chat.words("ab12") == "A4"


@pytest.mark.parametrize("bad", [5, "x", [5], [{}], [{"n": True, "t": 1, "text": "x"}], [{"n": 1, "t": "x", "text": "x"}],
                                 [{"n": 1, "t": 1e999, "text": "x"}], [{"n": 1, "t": 1, "text": 5}]])
def test_damaged_replies_do_not_cost_the_question(chat, bad):
    item = chat.park("Which sheet?")
    raw = json.loads(chat.path.read_text())
    raw["items"][0]["replies"] = bad
    chat.path.write_text(json.dumps(raw))
    assert [it["id"] for it in chat.shown()["open"]] == [item]
    chat.say("A4")
    chat.tool(action="settle", id=item)
    assert chat.words(item) == "A4"
    with open(chat.path.with_name("history.jsonl"), "a") as fh:
        for reply in (5, [], {"text": 5}, {"text": "x", "t": "x"}):
            fh.write(json.dumps({"v": 1, "t": 9.0, "event": "closed", "how": "settled", "reply": reply,
                                 "item": {"id": "ef56", "kind": "question", "text": "x", "created": 1.0}}) + "\n")
    assert chat.rest.get("/engine/decisions").status_code == 200 and navctl(chat.home, "history").returncode == 0


def test_the_words_show_only_after_the_close(chat):
    """An open question gives no chat text to the lists that an agent of another chat can read."""
    item = chat.park("Which sheet?")
    chat.say("words of the user")
    lists = [json.dumps(chat.tool(action="list")), chat.rest.get("/engine/items").text, navctl(chat.home, "list", "--json").stdout,
             json.dumps(chat.shown())]
    assert all("Which sheet?" in text and "words of the user" not in text for text in lists)
    chat.tool(action="settle", id=item)
    assert "next message: words of the user" in navctl(chat.home, "history").stdout


# -- two processes ---------------------------------------------------------------------------------
WRITER = """
import sys
sys.path.insert(0, sys.argv[1])
import nav_store
nav_store._REDACT = lambda text, **_kw: text
store = nav_store.DecisionStore(sys.argv[2])
for i in range(20):
    store.note_reply(["s1"], f"{sys.argv[3]} {i}")
"""


def test_two_processes_that_write_replies_lose_none(chat, tmp_path):
    item = chat.park("Which sheet?")
    script = tmp_path / "writer.py"
    script.write_text(WRITER)
    runs = [subprocess.Popen([sys.executable, str(script), str(PLUGIN_DIR), str(chat.path), name]) for name in ("one", "two")]
    assert [run.wait(timeout=60) for run in runs] == [0, 0]
    (live,) = [it for it in chat.store().list() if it["id"] == item]
    assert live["replied"] == 40, "each reply got its own number"
    kept = json.loads(chat.path.read_text())["items"][0]["replies"]
    assert [r["n"] for r in kept] == [1, 39, 40], "the first one and the newest ones"


# -- 2. the agent marks which reply answered -------------------------------------------------------
def test_the_marked_reply_shows_as_the_answer(chat):
    """The trace of the plan: ask, reply, settle, then the trail shows the words of the user."""
    item = chat.park("Which sheet?")
    note = chat.say("the A4 one")
    assert f"[{item}] reply 1: " in note and "Which sheet?" in note and "the A4 one" not in note
    assert chat.tool(action="settle", id=item, answered_by=1) == {"ok": True, "settled": item}
    entry = chat.trail(item)
    assert (entry["outcome"], entry["answered"], entry["reply"]["text"]) == ("answered", True, "the A4 one")


def test_a_reply_that_is_not_marked_is_never_the_answer(chat):
    item = chat.park("Which sheet?")
    chat.say("what is the weather?")
    chat.tool(action="settle", id=item)
    entry = chat.trail(item)
    assert (entry["outcome"], entry["answered"], entry["reply"]["text"]) == ("settled", False, "what is the weather?")


def test_the_mark_names_an_earlier_reply(chat):
    """The agent works for a turn before it settles. The newest message is then not the answer."""
    item = chat.park("Which sheet?")
    chat.say("first something else")
    chat.say("now: the A4 one")
    assert "reply 3" in chat.say("and fix the title too")
    chat.tool(action="settle", id=item, answered_by=2)
    assert chat.words(item) == "now: the A4 one"


def test_one_reply_and_several_open_questions(chat):
    first, second, third = (chat.park(q) for q in ("Ship it?", "Which sheet?", "Which room?"))
    note = chat.say("yes to the first")
    assert all(f"[{item}] reply 1: " in note for item in (first, second, third))
    chat.tool(action="settle", id=first, answered_by=1)
    assert chat.trail(first)["outcome"] == "answered"
    assert sorted(it["id"] for it in chat.shown()["open"]) == sorted([second, third]), "a reply alone closes nothing"
    note = chat.say("A4 for the sheet")
    assert first not in note and f"[{second}] reply 2: " in note


@pytest.mark.parametrize("number", [2, 0, -1, True, "1", 1.0, [1]])
def test_a_reply_that_does_not_exist_cannot_be_the_answer(chat, number):
    item = chat.park("Which sheet?")
    chat.say("the A4 one")
    out = chat.tool(action="settle", id=item, answered_by=number)
    assert "without answered_by" in out["error"] and [it["id"] for it in chat.shown()["open"]] == [item]
    assert chat.tool(action="settle", id=item)["ok"] is True


def test_a_mark_with_no_reply_after_the_question_is_refused(chat):
    chat.say("this came before the question")
    item = chat.park("Which sheet?")
    assert "error" in chat.tool(action="settle", id=item, answered_by=1)
    assert chat.shown()["trail"] == [] and len(chat.shown()["open"]) == 1


def test_only_the_agent_of_the_chat_marks_an_answer(chat):
    item = chat.park("Which sheet?")
    chat.say("the A4 one")
    assert "without answered_by" in chat.tool("s2", action="settle", id=item, answered_by=1)["error"]
    assert navctl(chat.home, "rm", item, "--answered-by", "1", session="s2").returncode == 1
    assert chat.tool("s2", action="settle", id=item)["ok"] is True, "another chat may still settle it"
    assert chat.trail(item)["outcome"] == "settled"


def test_the_command_line_needs_a_chat_id_to_mark_an_answer(chat):
    item = chat.park("Which sheet?")
    chat.say("the A4 one")
    refused = navctl(chat.home, "rm", item, "--answered-by", "1")
    assert refused.returncode == 1 and "HERMES_SESSION_ID" in refused.stderr and len(chat.shown()["open"]) == 1
    assert navctl(chat.home, "rm", item).returncode == 0, "without a mark it still closes"


def test_the_store_refuses_a_mark_when_the_caller_does_not_know_its_chat(chat, store_mod):
    item = chat.park("Which sheet?")
    chat.say("the A4 one")
    with pytest.raises(store_mod.StoreError, match="without answered_by"):
        chat.store().delete(item, answered_by=1)


def test_the_agent_cannot_give_the_words(chat):
    item = chat.park("Which sheet?")
    chat.say("the A4 one")
    chat.tool(action="settle", id=item, answered_by=1, answer="A3, of course", text="A3, of course", reply="A3, of course")
    assert chat.words(item) == "the A4 one" and "A3" not in stored(chat)


def test_the_command_line_marks_an_answer(chat):
    item, other = chat.park("Which sheet?"), chat.park("Which room?")
    chat.say("the A4 one")
    assert "the user replied, reply 1" in navctl(chat.home, "list").stdout
    refused = navctl(chat.home, "rm", item, other, "--answered-by", "1", session="s1")
    assert refused.returncode == 2 and len(chat.shown()["open"]) == 2, "one mark is for one question"
    assert navctl(chat.home, "rm", item, "--answered-by", "1", session="s1").returncode == 0
    assert chat.trail(item)["outcome"] == "answered" and chat.words(item) == "the A4 one"
    assert "you answered: the A4 one" in navctl(chat.home, "history").stdout


def test_a_click_keeps_its_words_when_the_agent_settles(chat):
    item = chat.park("Ship it?", pick="yes")
    assert chat.say(f"Answer from Navigator [{item}]: yes (re: Ship it?)") == "", "the message itself names the question"
    chat.say("and fix the title")
    chat.tool(action="settle", id=item)
    entry = chat.trail(item)
    assert (entry["outcome"], entry["answered"], entry["clicks"][-1]["choice"]) == ("answered", False, "yes")


def test_a_withheld_answer_is_marked_without_words(chat):
    item = chat.park("Which key?")
    assert "reply 1" in chat.say(f"use {SECRET}")
    chat.tool(action="settle", id=item, answered_by=1)
    assert chat.trail(item)["outcome"] == "answered" and chat.words(item) is None


def test_a_mark_in_a_damaged_line_needs_a_reply(chat):
    chat.path.with_name("history.jsonl").write_text(json.dumps(
        {"v": 1, "t": 9.0, "event": "closed", "how": "settled", "answered": True,
         "item": {"id": "ef56", "kind": "question", "text": "x", "created": 1.0}}) + "\n")
    assert chat.trail("ef56")["outcome"] == "settled"


# -- the note of a turn ----------------------------------------------------------------------------
def test_the_note_shows_only_where_a_question_is_open_and_the_user_typed(chat, store_mod):
    chat.store().add("a private note of the user", ref={"session": "s1", "row": None})
    assert chat.say("hello") == "", "a note is no question"
    item = chat.park("Which sheet?")
    assert chat.say("hello", session="s2") == "" and chat.say(NOTICE) == "" and chat.say("hi", platform="webhook") == ""
    assert item in chat.say("hello") and "private note" not in chat.say("hello")
    assert chat.say(NOTICE) == "" and chat.say("Answer from Navigator [abcd]: yes") == "", "an earlier reply is no reason for a note"
    chat.catch(agent_tool=False)
    assert chat.say("hello") == ""
    chat.catch(agent_tool=True, catch_questions=False)
    assert chat.say("hello") == ""


def test_the_number_in_the_note_is_the_number_of_this_message(chat, plugin_mod, monkeypatch):
    """Another turn of the same chat writes its reply between the two steps of this hook."""
    item = chat.park("Which sheet?")
    real, other = plugin_mod.clear_caught, []

    def meanwhile(store, *args):
        if not other:
            other.append(True)
            store.note_reply(["s1"], "a message of another turn")
        return real(store, *args)
    monkeypatch.setattr(plugin_mod, "clear_caught", meanwhile)
    assert f"[{item}] reply 1: " in chat.say("the A4 one")


def test_the_note_names_no_question_that_waits_or_was_cleared(chat, plugin_mod):
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I deploy the demo app now?", platform="desktop", user_message="hi")
    item = chat.park("Which sheet?")
    note = chat.say("hello")
    assert item in note and "deploy" not in note


def test_the_note_stays_short(chat):
    for i in range(12):
        chat.park(f"Question {i}: " + "long words " * 150)
    note = chat.say("hello")
    assert len(note) < 1200 and note.count("] reply 1: ") == 5 and "7 more" in note and "\n\n" not in note


def test_the_list_of_the_tool_gives_the_number_of_the_newest_reply(chat):
    chat.park("Which sheet?")
    assert chat.tool(action="list")["items"][0]["replied"] is None
    chat.say("one")
    chat.say("two")
    assert chat.tool(action="list")["items"][0]["replied"] == 2


def test_a_note_about_cleared_questions_and_one_about_open_ones_fit_together(chat, store_mod):
    old = store_mod.DecisionStore(chat.path, clock=lambda: time.time() - 3 * 3600)
    old.replace_auto("s1", ["Shall I deploy it?"])
    item = chat.park("Which sheet?")
    note = chat.say("hello")
    assert "Shall I deploy it?" in note.split("\n\n")[0] and item in note.split("\n\n")[1]


# -- 3. an open question that got a reply ----------------------------------------------------------
def test_an_open_question_says_when_the_user_replied_after_it(chat):
    chat.say("before the question")
    asked, other = chat.park("Which sheet?"), chat.park("Which room?", session="s2")
    before = {it["id"]: it["replied_at"] for it in chat.shown()["open"]}
    assert before == {asked: None, other: None}
    chat.say("one")
    chat.say("two")
    after = {it["id"]: it for it in chat.shown()["open"]}
    newest = json.loads(chat.path.read_text())["items"][0]["replies"][-1]["t"]
    assert after[asked]["replied_at"] == newest and after[other]["replied_at"] is None
    assert chat.rest.delete(f"/engine/items/{asked}").status_code == 200
    entry = chat.trail(asked)
    assert (entry["how"], entry["outcome"], entry["reply"]["text"]) == ("dropped", "dismissed", "one")
