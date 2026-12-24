"""Stage 3 server routes: the /health source-switch fields, POST /engine/settings (consent
rules) and DELETE /engine/history (clear the trail)."""

import json
import os
import stat
import sys
import types

import pytest

ENGINE = "ha-sidebar-navigator"


def cfg(enabled, disabled=None):
    plugins = {"enabled": enabled}
    if disabled is not None:
        plugins["disabled"] = disabled
    return lambda: {"plugins": plugins}


@pytest.fixture
def changed(api_mod, monkeypatch):
    """Stand in for the desktop refresh event: inside a Hermes checkout the real one imports the
    gateway stack (which may relaunch the interpreter), so the tests record it instead."""
    sent = []
    monkeypatch.setattr(api_mod, "_changed", lambda: sent.append(1))
    return sent


@pytest.fixture
def client(api_mod, home, changed):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/p")
    return TestClient(app)


@pytest.fixture
def config(monkeypatch):
    """Stand in for Hermes' config API; returns a setter for the plugin lists."""
    fake = types.ModuleType("hermes_cli.config")
    fake.load_config = cfg([ENGINE])
    monkeypatch.setitem(sys.modules, "hermes_cli", types.ModuleType("hermes_cli"))
    monkeypatch.setitem(sys.modules, "hermes_cli.config", fake)

    def set_lists(enabled, disabled=None):
        fake.load_config = cfg(enabled, disabled)
    return set_lists


class Ctx:
    def __init__(self):
        self.hooks = []

    def register_hook(self, name, cb):
        self.hooks.append(name)

    def register_tool(self, **kw):
        pass

    def register_system_prompt_section(self, *a, **kw):
        pass


def store_path(home):
    return home / "navigator-decisions" / "items.json"


# -- /health ------------------------------------------------------------------------------------------
def test_health_keeps_its_fields_and_adds_the_engine_state(client, home):
    health = client.get("/p/health").json()
    assert health["ok"] is True and health["api_version"] == 1
    assert health["engine_active"] is False, "no Hermes config API here: fail safe"
    assert health["pad_present"] is False
    (home / "pad").mkdir()
    (home / "pad" / "pad.json").write_text("{}")
    assert client.get("/p/health").json()["pad_present"] is True
    assert not (home / "navigator-decisions").exists(), "a GET never creates the engine's folder"


def test_engine_active_only_after_register_wired_the_hooks(client, plugin_mod, home, config):
    assert client.get("/p/health").json()["engine_active"] is False, "config allows it, but register() never ran"
    done = plugin_mod.register(Ctx())
    assert done["refused"] is None and done["hooks"]
    assert client.get("/p/health").json()["engine_active"] is True
    mode = stat.S_IMODE(os.stat(home / "navigator-decisions" / "engine-state.json").st_mode)
    assert mode == 0o600


def test_engine_inactive_when_the_guard_refuses(client, plugin_mod, store_mod, home, config):
    config(["ha-pad", ENGINE])
    assert plugin_mod.register(Ctx())["refused"] == "ha-pad"
    assert client.get("/p/health").json()["engine_active"] is False
    assert not (home / "navigator-decisions").exists(), "a refusal never creates the folder"
    # A refusal after an earlier switch records the refusal (the folder exists by then).
    config([ENGINE])
    plugin_mod.register(Ctx())
    config(["ha-pad", ENGINE])
    plugin_mod.register(Ctx())
    assert store_mod.read_engine_state(store_path(home))["active"] is False
    assert client.get("/p/health").json()["engine_active"] is False


def test_the_running_preview_keeps_its_own_engine_state(client, plugin_mod, store_mod, home, config):
    """The 2.0.0 preview uses the same store folder. While it is enabled, this engine stays off and does
    not mark the preview's engine as stopped."""
    path = store_path(home)
    store_mod.DecisionStore(path).add("kept", ttl="keep")
    store_mod.write_engine_state(path, True, ["pre_llm_call"])
    before = store_mod.engine_state_path(path).read_bytes()
    config(["sidebar-navigator-v2forked", ENGINE])
    ctx = Ctx()
    assert plugin_mod.register(ctx)["refused"] == "sidebar-navigator-v2forked" and ctx.hooks == []
    assert store_mod.engine_state_path(path).read_bytes() == before
    assert client.get("/p/health").json()["engine_active"] is False, "but this plugin does not claim the engine"
    config([ENGINE], ["sidebar-navigator-v2forked"])
    plugin_mod.register(Ctx())
    assert client.get("/p/health").json()["engine_active"] is True
    assert [it["text"] for it in client.get("/p/engine/items").json()["items"]] == ["kept"], "the same store, not a copy"


def test_health_names_the_engine_that_keeps_this_one_off(client, home, config):
    for enabled, disabled, name in (([ENGINE], None, None), (["sidebar-navigator-v2forked", ENGINE], None, "sidebar-navigator-v2forked"),
                                    ([ENGINE, "ha-pad"], None, "ha-pad"), (["sidebar-navigator-v2forked", ENGINE], ["sidebar-navigator-v2forked"], None)):
        config(enabled, disabled)
        assert client.get("/p/health").json()["blocked_by"] == name


def test_engine_inactive_when_the_config_changes_after_register(client, plugin_mod, home, config):
    plugin_mod.register(Ctx())
    assert client.get("/p/health").json()["engine_active"] is True
    config(["ha-pad", ENGINE])  # Pad turned back on: its hooks may run again
    assert client.get("/p/health").json()["engine_active"] is False
    config([ENGINE], [ENGINE])  # this plugin disabled: its hooks are not running
    assert client.get("/p/health").json()["engine_active"] is False
    config([ENGINE])
    assert client.get("/p/health").json()["engine_active"] is True


@pytest.mark.parametrize("load", [
    lambda: None, lambda: {"plugins": {}}, lambda: {"plugins": {"enabled": ENGINE}},
    lambda: (_ for _ in ()).throw(OSError("config gone")),
])
def test_unreadable_config_is_inactive(store_mod, home, load):
    store_mod.write_engine_state(store_path(home), True, ["pre_llm_call"])
    assert store_mod.engine_status(store_path(home), (), load_config=load)["engine_active"] is False


def test_switch_reading_agrees_with_the_register_guard(store_mod, plugin_mod):
    for lists in ([ENGINE], ["ha-pad", ENGINE], ["ha-pad", ENGINE, "x"]):
        for disabled in (None, ["ha-pad"]):
            load = cfg(lists, disabled)
            assert store_mod.engine_switched_on(load) is (not plugin_mod.old_engine_enabled(load))


@pytest.mark.parametrize("raw", ['{"active": true, "hooks": []}', '{"active": "yes", "hooks": ["a"]}', "not json", "[]"])
def test_damaged_state_file_is_inactive(store_mod, home, raw):
    path = store_mod.engine_state_path(store_path(home))
    path.parent.mkdir(parents=True)
    path.write_text(raw)
    assert store_mod.read_engine_state(store_path(home))["active"] is False


def test_health_is_no_answer_when_the_status_raises(client, api_mod, monkeypatch):
    """It was a good answer that said "no engine", and Desktop kept it until Refresh."""
    monkeypatch.setattr(api_mod._nav_store(), "engine_status", lambda *a, **k: 1 / 0)
    assert client.get("/p/health").status_code == 503


# -- POST /engine/settings ----------------------------------------------------------------------------
def test_settings_on_needs_consent_true(client, store_mod, home):
    for body in ({"inject_notes": True}, {"inject_notes": True, "consent": False},
                 {"inject_notes": True, "consent": "yes"}, {"inject_notes": True, "consent": 1}):
        r = client.post("/p/engine/settings", json=body)
        assert r.status_code == 400 and "consent" in r.json()["detail"]
        assert client.get("/p/engine/settings").json()["settings"]["inject_notes"] is False
    assert client.post("/p/engine/settings", json={}).status_code == 400
    assert client.post("/p/engine/settings", json={"inject_notes": "on", "consent": True}).status_code == 400


def test_settings_on_writes_the_cli_consent_line_and_off_withdraws(client, store_mod, home):
    r = client.post("/p/engine/settings", json={"inject_notes": True, "consent": True})
    assert r.status_code == 200
    on = r.json()["settings"]
    assert on["inject_notes"] is True
    assert on["consent"].startswith("consented ") and on["consent"].endswith(f": {store_mod.CONSENT_TEXT}")
    raw = json.loads((home / "navigator-decisions" / "config.json").read_text())
    assert raw["consent"] == on["consent"], "the same line save_settings (the CLI path) writes"
    assert stat.S_IMODE(os.stat(home / "navigator-decisions" / "config.json").st_mode) == 0o600
    off = client.post("/p/engine/settings", json={"inject_notes": False}).json()["settings"]
    assert off["inject_notes"] is False and off["consent"].startswith("withdrawn ")
    assert client.get("/p/engine/settings").json()["settings"] == off


def test_a_hand_edit_of_the_flag_stays_off(client, home):
    folder = home / "navigator-decisions"
    folder.mkdir()
    (folder / "config.json").write_text(json.dumps({"inject_notes": True}))
    assert client.get("/p/engine/settings").json()["settings"]["inject_notes"] is False
    (folder / "config.json").write_text(json.dumps({"inject_notes": True, "consent": "withdrawn 2026-01-01T00:00:00Z"}))
    assert client.get("/p/engine/settings").json()["settings"]["inject_notes"] is False


def test_the_turn_hook_reads_the_setting_each_turn(client, plugin_mod, store_mod, home):
    """No restart needed for the notes themselves: before_turn reads config.json per turn."""
    store_mod.DecisionStore(store_path(home)).add("buy milk", ttl="1h")
    assert plugin_mod.before_turn(platform="cli", session_id="s1", user_message="hi") is None
    client.post("/p/engine/settings", json={"inject_notes": True, "consent": True})
    assert plugin_mod.before_turn(platform="cli", session_id="s1", user_message="hi") is None  # unlinked note: no chat sees it
    client.post("/p/engine/settings", json={"agent_scope": "all", "scope_consent": True})
    out = plugin_mod.before_turn(platform="cli", session_id="s1", user_message="hi")
    assert out and "buy milk" in out["context"]
    client.post("/p/engine/settings", json={"inject_notes": False})
    assert plugin_mod.before_turn(platform="cli", session_id="s1", user_message="hi") is None


# -- DELETE /engine/history ---------------------------------------------------------------------------
def test_clear_history_truncates_keeps_0600_and_records_nothing(client, store_mod, home):
    store = store_mod.DecisionStore(store_path(home))
    private = store.add("Private question?", kind="question", author="agent")
    store.delete(private["id"], how="settled")
    rotated = store.history_path.with_name(store_mod.HISTORY_NAME + ".1")
    rotated.write_text('{"v": 1, "event": "closed"}\n')
    os.chmod(rotated, 0o644)
    assert store.history_path.stat().st_size > 0
    r = client.delete("/p/engine/history")
    assert r.status_code == 200 and r.json() == {"cleared": True}
    for path in (store.history_path, rotated):
        assert path.exists() and path.stat().st_size == 0
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert client.get("/p/engine/history").json()["events"] == []
    assert client.get("/p/engine/decisions").json()["trail"] == []
    for f in (home / "navigator-decisions").iterdir():
        if f.is_file():
            assert b"Private question" not in f.read_bytes(), f"{f.name} still names the cleared question"


def test_clear_history_keeps_open_items_and_new_lines_follow(client, store_mod, home):
    store = store_mod.DecisionStore(store_path(home))
    keep = store.add("Still open?", kind="question", author="agent")
    store.delete(store.add("Old?", kind="question", author="agent")["id"], how="settled")
    client.delete("/p/engine/history")
    assert [i["id"] for i in client.get("/p/engine/decisions").json()["open"]] == [keep["id"]]
    store.delete(keep["id"], how="settled")
    events = client.get("/p/engine/history").json()["events"]
    assert len(events) == 1 and events[0]["how"] == "settled"


def test_clear_history_on_an_empty_engine_creates_nothing(client, home, changed):
    assert client.delete("/p/engine/history").json() == {"cleared": False}
    assert not (home / "navigator-decisions").exists()
    assert changed == [], "nothing changed: no refresh event"
    client.post("/p/engine/items", json={"text": "x"})
    changed.clear()
    client.delete("/p/engine/history")
    assert changed == [1], "a clear tells the desktop to refresh"
