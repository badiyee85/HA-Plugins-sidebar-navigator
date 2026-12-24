"""The lock of the store: a bounded wait, a system without fcntl, and the settings under it
(bug hunt L3, M8 and M4)."""

import json
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from conftest import PLUGIN_DIR


@pytest.fixture
def path(home):
    return home / "navigator-decisions" / "items.json"


@pytest.fixture
def held(path):
    """Another process holds the lock of the store for ``seconds``: ``held(1.5)``."""
    holders = []

    def hold(seconds):
        code = path.parent.parent / "hold.py"
        code.write_text("import fcntl, sys, time\n"
                        "with open(sys.argv[1], 'a+') as f:\n"
                        "    fcntl.flock(f, fcntl.LOCK_EX)\n"
                        "    print('held', flush=True)\n"
                        "    time.sleep(float(sys.argv[2]))\n")
        holder = subprocess.Popen([sys.executable, str(code), f"{path}.lock", str(seconds)], stdout=subprocess.PIPE, text=True)
        holders.append(holder)
        assert holder.stdout.readline() == "held\n"
    yield hold
    for holder in holders:
        holder.kill()
        holder.wait()
        holder.stdout.close()


# -- L3: a held lock ---------------------------------------------------------------------------
def test_a_held_lock_does_not_stop_a_chat_turn(plugin_mod, store_mod, home, path, catching, interactive, held):
    store_mod.save_settings(path, inject_notes=True, consent=True)
    item = store_mod.DecisionStore(path).add("Go?", author="agent", kind="question", ref={"session": "s1", "row": None})
    held(6)
    start = time.monotonic()
    out = plugin_mod.before_turn(platform="desktop", session_id="s1", user_message=f"Answer from Navigator [{item['id']}]: yes")
    took = time.monotonic() - start
    assert out is None and took < 4, f"the turn waited {took:.1f} s; it may wait once, not at each step"


def test_a_busy_store_is_said_and_nothing_changes(plugin_mod, store_mod, home, path, held, monkeypatch):
    store_mod.DecisionStore(path).add("a note")
    before = path.read_bytes()
    monkeypatch.setattr(plugin_mod, "HOOK_LOCK_SECONDS", 0.1, raising=False)
    held(3)
    answer = json.loads(plugin_mod.handle_tool({"text": "Which sheet?"}, session_id="s1"))
    assert "in use" in answer["error"] and path.read_bytes() == before


def test_rest_answers_503_while_the_store_is_busy(api_mod, store_mod, home, path, held, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    monkeypatch.setattr(api_mod, "_changed", lambda: None)
    store = store_mod.DecisionStore(path)
    note = store.add("a note")
    store.add("Which sheet?", author="agent", kind="question")
    monkeypatch.setattr(api_mod, "_store", lambda: store_mod.DecisionStore(path, lock_timeout=0.05))
    app = FastAPI()
    app.include_router(api_mod.router)
    client = TestClient(app)
    held(4)
    assert client.get("/engine/items").status_code == 503
    assert client.post("/engine/items", json={"text": "x"}).status_code == 503
    assert client.patch(f"/engine/items/{note['id']}", json={"text": "x"}).status_code == 503
    assert client.delete(f"/engine/items/{note['id']}").status_code == 503
    assert client.delete("/engine/history").status_code == 503
    shown = client.get("/engine/decisions")
    assert shown.status_code == 200 and len(shown.json()["open"]) == 1, "this read needs no lock"


# -- M8: native Windows ------------------------------------------------------------------------
def test_the_server_half_works_without_fcntl(tmp_path):
    script = Path(__file__).with_name("windows_stand_in.py")
    done = subprocess.run([sys.executable, str(script), str(PLUGIN_DIR), str(tmp_path)], capture_output=True, text=True,
                          env={"HERMES_HOME": str(tmp_path), "PATH": "/usr/bin:/bin", "PYTHONDONTWRITEBYTECODE": "1"}, timeout=120)
    assert done.stdout.strip() == "works without fcntl", done.stderr[-2000:]


def test_a_module_that_fails_to_load_is_not_kept(api_mod, tmp_path, monkeypatch):
    (tmp_path / "broken.py").write_text("ready = 1\nraise RuntimeError('no')\n")
    monkeypatch.setattr(api_mod, "__file__", str(tmp_path / "dashboard" / "plugin_api.py"))
    for _ in range(2):
        with pytest.raises(RuntimeError):
            api_mod._load("broken.py")


# -- M4: the settings --------------------------------------------------------------------------
def test_a_withdrawn_consent_does_not_come_back(store_mod, path, monkeypatch):
    """One caller has read the settings, and the user withdraws the consent before that caller writes."""
    store_mod.save_settings(path, inject_notes=True, consent=True)
    real, withdrawals = store_mod.load_settings, []

    def load(store_path):
        out = real(store_path)
        if not withdrawals:
            withdrawals.append(threading.Thread(target=store_mod.save_settings, args=(path,), kwargs={"inject_notes": False}))
            withdrawals[0].start()
            withdrawals[0].join(0.5)  # without a lock it is done in this window, and then undone
        return out
    monkeypatch.setattr(store_mod, "load_settings", load)
    store_mod.save_settings(path, agent_tool=False)
    withdrawals[0].join()
    out = real(path)
    assert out["inject_notes"] is False and out["consent"].startswith("withdrawn ") and out["agent_tool"] is False


def test_many_threads_can_save_settings(store_mod, path):
    failed = []

    def spin(change):
        for _ in range(40):
            try:
                store_mod.save_settings(path, **change)
            except Exception as exc:
                failed.append(repr(exc))
    changes = ({"inject_notes": False}, {"agent_scope": "session"}, {"agent_tool": True}, {"catch_questions": True})
    threads = [threading.Thread(target=spin, args=(change,)) for change in changes]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert failed == [] and store_mod.load_settings(path)["catch_questions"] is True
    assert sorted(p.name for p in path.parent.iterdir()) == ["config.json", "items.json.lock"], "no temporary file is left"


def test_a_failed_write_leaves_no_temporary_file(store_mod, path, monkeypatch):
    store_mod.save_settings(path, agent_tool=False)
    before = (path.parent / "config.json").read_bytes()

    def full(fd):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(store_mod.os, "fsync", full)
    with pytest.raises(OSError):
        store_mod.save_settings(path, agent_tool=True)
    assert (path.parent / "config.json").read_bytes() == before
    assert not list(path.parent.glob(".*.tmp"))


def test_register_survives_a_busy_store(plugin_mod, store_mod, path, monkeypatch):
    """The catching setting is then written at the next access."""
    monkeypatch.setattr(store_mod, "store_lock", lambda *a, **k: (_ for _ in ()).throw(store_mod.StoreBusy("in use")))
    store_mod.pin_catch_setting(path)
    assert not (path.parent / "config.json").exists()
    monkeypatch.undo()
    store_mod.DecisionStore(path).add("first")
    assert json.loads((path.parent / "config.json").read_text())["catch_questions"] is False
