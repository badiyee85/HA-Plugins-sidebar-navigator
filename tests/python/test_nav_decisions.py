"""Tests for the server half (read-only decisions view of the Pad)."""

import importlib.util
import json
import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2] / "desktop-plugin"
sys.path.insert(0, str(ROOT))
import nav_decisions as nd  # noqa: E402

NOW = 1_800_000_000.0
S1 = "local-" + "a" * 64
S2 = "local-" + "b" * 64


def item(id_, kind="question", created=NOW - 100, session=S1, **kw):
    base = {"id": id_, "kind": kind, "text": f"❓ q {id_}", "author": "helper", "created": created,
            "expires": NOW + 1000, "ref": {"session": session, "row": 5}, "choices": [], "pick": None}
    base.update(kw)
    return base


def write(home: Path, items=(), events=()):
    pad = home / "pad"
    pad.mkdir(parents=True, exist_ok=True)
    (pad / "pad.json").write_text(json.dumps({"version": 1, "items": list(items)}))
    with open(pad / "pad-history.jsonl", "w") as fh:
        for e in events:
            fh.write(json.dumps(e) + "\n")


def closed(it, how, t):
    return {"v": 1, "t": t, "event": "closed", "how": how, "item": it}


def click(id_, kind, t, choice=None, it=None):
    return {"v": 1, "t": t, "event": "click", "kind": kind, "id": id_, "choice": choice, "session": S1, "item": it}


def test_open_skips_notes_expired_and_quiet(tmp_path):
    write(tmp_path, [
        item("aaaa"),
        {"id": "bbbb", "kind": "note", "text": "a note", "created": NOW},
        item("cccc", expires=NOW - 1),
        item("dddd", show_after=NOW + 60),
        item("eeee", kind="approval", created=NOW - 500),
    ])
    p = nd.payload(home=tmp_path, now=NOW)
    assert [i["id"] for i in p["open"]] == ["eeee", "aaaa"], "approvals first, no note, no expired, no quiet"
    assert p["quiet"] == 1
    assert p["sessions"] == {S1: 2}


def test_pick_must_be_one_of_the_choices(tmp_path):
    write(tmp_path, [item("aaaa", choices=["Yes", "No"], pick="Yes"), item("bbbb", choices=["Yes"], pick="Maybe")])
    by_id = {i["id"]: i for i in nd.payload(home=tmp_path, now=NOW)["open"]}
    assert by_id["aaaa"]["pick"] == "Yes"
    assert by_id["bbbb"]["pick"] is None


def test_only_a_click_is_an_answer(tmp_path):
    a, b, c = item("aaaa"), item("bbbb"), item("cccc", kind="approval")
    write(tmp_path, [], [
        click("aaaa", "Answer", NOW - 50, "Yes", a), closed(a, "settled", NOW - 40),
        closed(b, "cleared_by_reply", NOW - 30),
        click("cccc", "Approved", NOW - 20, None, c), closed(c, "settled", NOW - 10),
    ])
    trail = nd.payload(home=tmp_path, now=NOW)["trail"]
    assert [(e["id"], e["outcome"]) for e in trail] == [("cccc", "approved"), ("bbbb", "replied"), ("aaaa", "answered")]
    assert trail[2]["clicks"][0]["choice"] == "Yes"


@pytest.mark.parametrize("how,label", [("settled", "settled"), ("dropped", "dismissed"), ("timed_out", "timed_out"),
                                       ("capped", "pushed_out"), ("replaced", "replaced"), ("cleared_by_reply", "replied")])
def test_every_close_has_its_own_label(tmp_path, how, label):
    write(tmp_path, [], [closed(item("aaaa"), how, NOW - 1)])
    assert nd.payload(home=tmp_path, now=NOW)["trail"][0]["outcome"] == label


def test_a_continue_click_is_not_an_answer(tmp_path):
    a = item("aaaa")
    write(tmp_path, [], [click("aaaa", "Continue", NOW - 5, None, a), closed(a, "settled", NOW - 1)])
    assert nd.payload(home=tmp_path, now=NOW)["trail"][0]["outcome"] == "settled"


def test_a_click_on_a_live_item_shows_on_the_open_item(tmp_path):
    a = item("aaaa")
    write(tmp_path, [a], [click("aaaa", "Answer", NOW - 5, "Yes", a)])
    p = nd.payload(home=tmp_path, now=NOW)
    assert p["open"][0]["clicks"][0]["choice"] == "Yes"
    assert p["trail"] == []


def test_a_reused_id_does_not_inherit_an_old_click(tmp_path):
    old = item("aaaa", created=NOW - 1000)
    new = item("aaaa", created=NOW - 100)
    write(tmp_path, [new], [click("aaaa", "Answer", NOW - 900, "Old", old), closed(old, "settled", NOW - 800)])
    p = nd.payload(home=tmp_path, now=NOW)
    assert p["trail"][0]["outcome"] == "answered"
    assert p["open"][0]["clicks"] == [], "the click belongs to the old item"


def test_a_stray_click_before_the_item_was_created_is_dropped(tmp_path):
    a = item("aaaa", created=NOW - 100)
    write(tmp_path, [], [click("aaaa", "Answer", NOW - 500, "Stray"), closed(a, "settled", NOW - 1)])
    assert nd.payload(home=tmp_path, now=NOW)["trail"][0]["outcome"] == "settled"


def test_bad_lines_and_bad_items_are_skipped(tmp_path):
    write(tmp_path, [item("aaaa"), item("NOTHEX"), "junk", {"kind": "question"}])
    (tmp_path / "pad" / "pad-history.jsonl").write_text("not json\n{}\n" + json.dumps(closed(item("bbbb"), "settled", NOW)) + "\n")
    p = nd.payload(home=tmp_path, now=NOW)
    assert [i["id"] for i in p["open"]] == ["aaaa"]
    assert [e["id"] for e in p["trail"]] == ["bbbb"]


def test_a_bad_ref_session_is_dropped(tmp_path):
    write(tmp_path, [item("aaaa", ref={"session": "../../etc", "row": -1})])
    it = nd.payload(home=tmp_path, now=NOW)["open"][0]
    assert it["session"] is None and it["row"] is None


def test_missing_files_give_an_empty_view(tmp_path):
    p = nd.payload(home=tmp_path, now=NOW)
    assert p["open"] == [] and p["trail"] == [] and p["pad_found"] is False and p["history_found"] is False


def test_text_is_capped(tmp_path):
    write(tmp_path, [item("aaaa", text="x" * 5000)])
    assert len(nd.payload(home=tmp_path, now=NOW)["open"][0]["text"]) == nd.MAX_TEXT


def test_limit_keeps_the_newest(tmp_path):
    events = [closed(item(f"{i:04x}"), "settled", NOW - 1000 + i) for i in range(10)]
    write(tmp_path, [], events)
    trail = nd.payload(home=tmp_path, now=NOW, limit=3)["trail"]
    assert [e["id"] for e in trail] == ["0009", "0008", "0007"]


def test_a_cut_first_line_of_a_big_history_is_skipped(tmp_path, monkeypatch):
    events = [closed(item(f"{i:04x}"), "settled", NOW - 1000 + i) for i in range(50)]
    write(tmp_path, [], events)
    size = (tmp_path / "pad" / "pad-history.jsonl").stat().st_size
    monkeypatch.setattr(nd, "HISTORY_TAIL_BYTES", size // 2)
    trail = nd.payload(home=tmp_path, now=NOW, limit=500)["trail"]
    assert 0 < len(trail) < 50 and trail[0]["id"] == f"{49:04x}"


def test_the_view_never_writes(tmp_path):
    a = item("aaaa")
    write(tmp_path, [a, item("bbbb", expires=NOW - 1)], [click("aaaa", "Answer", NOW - 5, "Yes", a)])
    files = sorted((tmp_path / "pad").iterdir())
    before = [(f.name, f.read_bytes(), f.stat().st_mtime_ns) for f in files]
    for _ in range(100):
        nd.payload(home=tmp_path, now=NOW)
    after = [(f.name, f.read_bytes(), f.stat().st_mtime_ns) for f in sorted((tmp_path / "pad").iterdir())]
    assert before == after


def test_the_api_module_loads_and_answers(tmp_path, monkeypatch):
    pytest.importorskip("fastapi")
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    write(tmp_path, [item("aaaa")])
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    spec = importlib.util.spec_from_file_location("nav_one_api", ROOT / "dashboard" / "plugin_api.py")
    api = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(api)
    app = FastAPI()
    app.include_router(api.router)
    client = TestClient(app)
    health = client.get("/health").json()
    assert {k: health[k] for k in ("ok", "api_version")} == {"ok": True, "api_version": 1}
    # Stage 3 adds the source-switch fields; no Hermes config here, so the engine reads as off.
    assert health["engine_active"] is False and health["pad_present"] is True
    body = client.get("/decisions").json()
    assert [i["id"] for i in body["open"]] == ["aaaa"]
    assert client.get("/decisions?limit=0").status_code == 422


# -- H4: the panel gets the full texts ------------------------------------------------------------
LONG = "Use the same long introduction for both of these dummy answers, which differ only at the very end of the text, " \
       "keep the current schedule and do NOT delete "


def test_a_long_answer_keeps_its_end_and_its_star(tmp_path):
    answers = [(LONG + "the old booking").ljust(200, "."), LONG + "the new booking"]
    write(tmp_path, [item("aaaa", choices=answers, pick=answers[0])])
    (shown,) = nd.payload(home=tmp_path, now=NOW)["open"]
    assert shown["choices"] == answers and shown["pick"] == answers[0] and len(answers[0]) == 200


def test_the_panel_limits_are_those_of_the_store():
    import nav_store
    assert (nd.MAX_TEXT, nd.MAX_CHOICE) == (nav_store.MAX_TEXT_CHARS, nav_store.MAX_CHOICE_CHARS) == (2000, 200)


def test_an_answer_to_a_long_question_is_recorded_without_the_question(tmp_path):
    """The button drafts the question text that the panel got; the engine takes exactly that text off again."""
    import nav_engine
    import nav_store
    store = nav_store.DecisionStore(tmp_path / "navigator-decisions" / "items.json")
    asked = store.add("Detail " * 70 + "- shall I go on?", author="agent", kind="question", pick="Yes")
    (shown,), _quiet = nd.read_open(store.path, asked["created"] + 1)
    draft = f"Answer from Navigator [{shown['id']}]: Yes (re: {shown['text'][2:]})"
    assert nav_engine.parse_click(draft, asked) == ("Answer", asked["id"], "Yes")


def test_a_long_typed_answer_shows_in_full_in_the_trail(tmp_path):
    a, typed = item("aaaa"), "word " * 200 + "end"
    write(tmp_path, [], [click("aaaa", "Answer", NOW - 5, typed, a), closed(a, "settled", NOW - 1)])
    assert nd.payload(home=tmp_path, now=NOW)["trail"][0]["clicks"][0]["choice"] == typed
