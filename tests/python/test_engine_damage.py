"""Damaged files, a full disk and odd values never hide or lose what the store holds
(bug hunt M9, L1, L2, M10 and M11). Dummy data only."""

import errno
import json

import pytest


@pytest.fixture
def path(home):
    return home / "navigator-decisions" / "items.json"


@pytest.fixture
def store(store_mod, path, clock):
    return store_mod.DecisionStore(path, clock=clock)


@pytest.fixture
def client(api_mod, store_mod, home, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(api_mod, "_changed", lambda: None)
    app = FastAPI()
    app.include_router(api_mod.router)
    return TestClient(app, raise_server_exceptions=False)


def ask(store, text="Which sheet?", **kw):
    return store.add(text, author="agent", kind="question", **kw)


# -- M9: a full disk ---------------------------------------------------------------------------
def test_the_notes_show_when_an_item_expires_on_a_full_disk(store_mod, store, clock, monkeypatch):
    asked, kept = ask(store, ttl="1h"), store.add("kept", ttl="keep")
    clock.t += 7200
    real = store_mod.os.replace

    def full(src, dst):
        raise OSError(errno.ENOSPC, "No space left on device")
    monkeypatch.setattr(store_mod.os, "replace", full)
    for _ in range(3):
        assert [it["id"] for it in store.list()] == [kept["id"]]
    assert store.find_live(lambda it: it["text"] == "kept")["id"] == kept["id"]
    assert store_mod.read_history(store.history_path) == [], "the item is still in the file: no close yet"
    with pytest.raises(OSError):
        store.add("a new note")  # a change that did not land is never reported as done
    monkeypatch.setattr(store_mod.os, "replace", real)
    store.list()
    assert [(e["how"], e["item"]["id"]) for e in store_mod.read_history(store.history_path)] == [("timed_out", asked["id"])]


# -- L2: a torn history line -------------------------------------------------------------------
def test_the_close_after_a_torn_history_line_is_kept(store_mod, store):
    first, second = ask(store, "First one?"), ask(store, "Second one?")
    store.delete(first["id"])
    with open(store.history_path, "ab") as fh:
        fh.write(b'{"event": "closed", "how": "set')  # cut short by a full disk or a power cut
    store.delete(second["id"], how="dropped")
    assert [e["item"]["id"] for e in store_mod.read_history(store.history_path)] == [second["id"], first["id"]]
    assert b"\n\n" not in store.history_path.read_bytes()


# -- L1: the largest store ---------------------------------------------------------------------
@pytest.mark.parametrize("char", ["\U0001F600", "\x01"], ids=["emoji", "control character"])
def test_the_largest_store_that_the_engine_writes_is_read_again(store_mod, store, path, char):
    fill = lambda n, tail="": char * (n - len(tail)) + tail  # noqa: E731
    items = [{"id": f"{i:04x}", "text": "\u2753 " + fill(1996, "?"), "author": "agent", "kind": "question", "created": 1.0 + i,
              "expires": None, "why": fill(200), "choices": [fill(200, c) for c in "abcd"], "pick": fill(200, "a"),
              "replies": [{"n": n, "t": 1.0, "text": "\U0001F600" * 2000} for n in (1, 2, 3)]}
             for i in range(100)]
    with store._locked() as (live, _now):
        live.extend(store_mod._valid_item(it, set()) for it in items)
    assert path.stat().st_size > 3_000_000
    assert len(store.list()) == 100 and not list(path.parent.glob("*.corrupt-*"))


# -- M10: damaged lines and values -------------------------------------------------------------
DEEP = "[" * 200_000
HUGE = "1" + "0" * 400
ITEM = '{"id": "ab12", "kind": "question", "text": "%s", "choices": %s, "created": %s}'
LINE = '{"v": 1, "t": %s, "event": "closed", "how": "settled", "item": %s}'
BAD_LINES = {
    "choices are a number": LINE % (5, ITEM % ("x", 5, 1)),
    "choices are true": LINE % (5, ITEM % ("x", "true", 1)),
    "a huge number": LINE % (HUGE, ITEM % ("x", "[]", HUGE)),
    "infinity": LINE % (5, ITEM % ("x", "[]", "1e999")),
    "not a number": LINE % (5, ITEM % ("x", "[]", "NaN")),
    "half an emoji": LINE % (5, ITEM % ("cut \\ud83d", '["cut \\ud83d"]', 1)),
    "nested too deep": DEEP,
    "deep inside a line": LINE % (5, "[" * 5000 + "]" * 5000),
}


@pytest.mark.parametrize("line", BAD_LINES.values(), ids=BAD_LINES)
def test_one_bad_history_line_does_not_stop_decisions_or_the_history(client, store_mod, path, line):
    store = store_mod.DecisionStore(path)
    closed, still = ask(store, "Closed one?"), ask(store, "Open one?")
    store.delete(closed["id"])
    with open(store.history_path, "a", encoding="utf-8") as fh:
        fh.write(line + "\n")
    shown = client.get("/engine/decisions")
    assert shown.status_code == 200 and [it["id"] for it in shown.json()["open"]] == [still["id"]]
    assert closed["id"] in [it["id"] for it in shown.json()["trail"]]
    history = client.get("/engine/history")
    assert history.status_code == 200 and len(history.json()["events"]) >= 1
    store.record_click("Answer", still["id"], "yes", session="s1")  # reads the end of the history too
    assert len(client.get("/engine/decisions").json()["open"][0]["clicks"]) == 1


def test_a_store_file_that_is_nested_too_deep_is_set_aside(client, store, path):
    path.parent.mkdir(parents=True)
    path.write_text(DEEP)
    assert client.get("/engine/decisions").status_code == 200
    assert store.list() == [] and len(list(path.parent.glob("items.json.corrupt-*"))) == 1
    store.add("a fresh start")
    assert len(store.list()) == 1


@pytest.mark.parametrize("name", ["config.json", "engine-state.json"])
def test_other_files_that_are_nested_too_deep_read_as_damaged(store_mod, path, name):
    path.parent.mkdir(parents=True)
    (path.parent / name).write_text("[" * 60_000)
    assert store_mod.load_settings(path)["inject_notes"] is False
    assert store_mod.read_engine_state(path)["active"] is False


def test_an_item_with_a_huge_time_is_dropped_and_the_rest_stay(store, path):
    path.parent.mkdir(parents=True)
    path.write_text('{"items": [{"id": "aaaa", "text": "huge", "created": %s, "expires": null},'
                    '{"id": "bbbb", "text": "ok", "created": 1.0, "expires": null}]}' % HUGE)
    assert [it["id"] for it in store.list()] == ["bbbb"]


def test_choices_that_are_nested_too_deep_cost_only_the_choices(store, path):
    path.parent.mkdir(parents=True)
    path.write_text('{"items": [{"id": "aaaa", "text": "asked", "author": "agent", "kind": "question", "created": 1.0,'
                    ' "expires": null, "choices": [%s]}]}' % ("[" * 1500 + "]" * 1500))
    assert [(it["id"], it["choices"]) for it in store.list()] == [("aaaa", [])]


def test_half_an_emoji_is_refused_with_a_message(client, store_mod, path):
    note = client.post("/engine/items", json={"text": "whole \U0001F600"}).json()["item"]
    for answer in (client.post("/engine/items", content=b'{"text": "cut \\ud83d"}', headers={"content-type": "application/json"}),
                   client.patch(f"/engine/items/{note['id']}", content=b'{"text": "cut \\ud83d"}',
                                headers={"content-type": "application/json"})):
        assert answer.status_code == 400 and "half a character" in answer.json()["detail"]
    assert [it["text"] for it in client.get("/engine/items").json()["items"]] == ["whole \U0001F600"]
    for part in ({"choices": ["a \ud83d"]}, {"pick": "a \ud83d"}, {"why": "a \ud83d"}):
        with pytest.raises(store_mod.StoreError):
            ask(store_mod.DecisionStore(path), **part)


def test_a_stored_half_emoji_shows_mended_and_the_store_can_be_written(client, store, path):
    path.parent.mkdir(parents=True)
    path.write_text('{"items": [{"id": "aaaa", "text": "cut \\ud83d", "author": "agent", "kind": "question", "created": 1.0,'
                    ' "expires": null, "choices": ["yes \\ud83d", "no"], "pick": "yes \\ud83d", "why": "x \\ud83d"}]}')
    (item,) = client.get("/engine/items").json()["items"]
    assert (item["text"], item["choices"][0], item["pick"], item["why"]) == ("cut \ufffd", "yes \ufffd", "yes \ufffd", "x \ufffd")
    store.add("another")
    assert len(store.list()) == 2


def test_a_reply_with_half_an_emoji_is_still_caught(plugin_mod, store_mod, path, catching, interactive, monkeypatch):
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: None)
    plugin_mod.catch_questions(session_id="s1", assistant_response="Shall I go on \ud83d with it?", platform="desktop",
                               user_message="hi")
    plugin_mod.park_timeouts(tool_name="clarify", args={}, session_id="s1", result={
        "outcome": "timed_out", "responses": [{"question": "Which \ud83d one?", "status": "unanswered"}]})
    texts = {it["text"] for it in store_mod.DecisionStore(path).list(include_waiting=True)}
    assert texts == {"\u2753 Shall I go on \ufffd with it?", "\u2753 Which \ufffd one?"}


def test_navctl_history_shows_a_line_with_an_impossible_time(store_mod, path, capsys):
    import navctl
    store = store_mod.DecisionStore(path)
    store.delete(ask(store)["id"])
    with open(store.history_path, "a") as fh:
        fh.write('{"t": 1e300, "event": "closed", "how": "settled"}\n')
    assert navctl.main(["--path", str(path), "history"]) == 0
    assert "Which sheet?" in capsys.readouterr().out


def test_a_damaged_pad_file_does_not_stop_the_import(import_mod, store, home):
    (home / "pad").mkdir()
    (home / "pad" / "pad.json").write_text(DEEP)
    (home / "pad" / "pad-history.jsonl").write_text(DEEP + "\n" + LINE % (5, ITEM % ("x", "[]", 1)) + "\n")
    assert import_mod.import_pad(store, home=home)["events_added"] == 1


# -- M11: the agent's tool and the notes of the user -------------------------------------------
def test_the_tool_does_not_delete_a_note(plugin_mod, store_mod, path):
    store = store_mod.DecisionStore(path)
    note, asked = store.add("my private note", ttl="keep"), ask(store)

    def settle(item_id):
        return json.loads(plugin_mod.handle_tool({"action": "settle", "id": item_id}, session_id="s1"))
    refused, unknown = settle(note["id"]), settle("ffff")
    assert refused["error"].replace(note["id"], "ID") == unknown["error"].replace("ffff", "ID"), "it does not tell that the note exists"
    assert [it["id"] for it in store.list() if it["kind"] == "note"] == [note["id"]]
    assert settle(asked["id"])["ok"] is True
    assert store.delete(note["id"], how="dropped")["id"] == note["id"], "the user can"
