"""Tests for what the Navigator engine adds on top of the Pad port: the read-only importer,
the click markers (new and old form), the park tool, the injection setting and consent,
the double-catch guard, the own REST routes and the manifest."""

import json
import logging
import os
import re
import sqlite3
import shutil
import subprocess
import sys
import types
from pathlib import Path

import pytest

from conftest import PLUGIN_DIR

NOW = 1_800_000_000.0
Q = "\u2753"
REPO = PLUGIN_DIR.parent


def store_path(home):
    return home / "navigator-decisions" / "items.json"


# -- a Pad folder as the old plugin writes it --------------------------------------------------
def pad_item(id_, kind="question", author="helper", created=NOW - 100, **kw):
    base = {"id": id_, "text": f"{Q} q {id_}" if kind == "question" else f"note {id_}", "author": author,
            "kind": kind, "created": created, "expires": NOW + 86400, "ref": {"session": "s1", "row": 5},
            "choices": [], "pick": None, "why": None, "auto": False, "show_after": None}
    base.update(kw)
    return base


def write_pad(home, items=(), events=()):
    pad = home / "pad"
    pad.mkdir(parents=True, exist_ok=True)
    (pad / "pad.json").write_text(json.dumps({"version": 1, "items": list(items)}))
    with open(pad / "pad-history.jsonl", "w") as fh:
        for e in events:
            fh.write(json.dumps(e) + "\n")
    return pad


def closed_line(item, how, t):
    return {"v": 1, "t": t, "event": "closed", "how": how, "item": item}


def click_line(id_, kind, t, choice=None, item=None):
    return {"v": 1, "t": t, "event": "click", "kind": kind, "id": id_, "choice": choice, "session": "s1",
            "platform": "desktop", "item": item}


def snapshot(folder):
    return sorted((f.name, f.read_bytes(), f.stat().st_mtime_ns, f.stat().st_mode) for f in folder.iterdir())


@pytest.fixture
def store(store_mod, home, clock):
    return store_mod.DecisionStore(store_path(home), clock=clock)


def history(store_mod, store):
    return list(reversed(store_mod.read_history(store.history_path)))


# -- item 2: the read-only importer ------------------------------------------------------------
def test_import_brings_open_items_open_and_history_closed(import_mod, store_mod, store, home):
    old_q = pad_item("aaaa", created=NOW - 5000)
    write_pad(home, [pad_item("bbbb", choices=["Yes", "No"], pick="Yes", why="the release"),
                     pad_item("cccc", kind="note", author="person"),
                     pad_item("dddd", kind="approval")],
              [click_line("aaaa", "Answer", NOW - 4000, "Yes", old_q), closed_line(old_q, "cleared_by_reply", NOW - 3000)])
    counts = import_mod.import_pad(store, home=home)
    assert counts["open_added"] == 3 and counts["events_added"] == 2 and counts["source_found"] is True
    by_id = {it["id"]: it for it in store.list()}
    assert set(by_id) == {"bbbb", "cccc", "dddd"}, "free ids are kept, so old markers still match"
    assert by_id["bbbb"]["author"] == "agent" and by_id["bbbb"]["pick"] == "Yes" and by_id["bbbb"]["why"] == "the release"
    assert by_id["cccc"]["author"] == "user" and by_id["cccc"]["kind"] == "note"
    assert by_id["dddd"]["kind"] == "approval"
    assert by_id["bbbb"]["origin"] == {"source": "pad", "id": "bbbb", "created": NOW - 100}
    lines = history(store_mod, store)
    assert [(e["event"], e.get("how")) for e in lines] == [("click", None), ("closed", "cleared_by_reply")]
    assert lines[1]["item"]["author"] == "agent", "authors are mapped inside history copies too"
    assert all(e["import"]["source"] == "pad" for e in lines)


def test_import_is_idempotent(import_mod, store_mod, store, home):
    old = pad_item("aaaa", created=NOW - 5000)
    write_pad(home, [pad_item("bbbb"), pad_item("cccc", kind="note", author="person")],
              [closed_line(old, "settled", NOW - 3000)])
    import_mod.import_pad(store, home=home)
    own = store.path.parent
    before = snapshot(own)
    again = import_mod.import_pad(store, home=home)
    assert again["open_added"] == 0 and again["events_added"] == 0
    assert again["open_skipped"] == 2 and again["events_skipped"] == 1
    after = snapshot(own)
    assert [(n, b) for n, b, *_ in before] == [(n, b) for n, b, *_ in after], "a second run changes no byte"


def test_import_never_writes_pad_files(import_mod, store, home):
    pad = write_pad(home, [pad_item("bbbb"), pad_item("eeee", expires=NOW - 1)],
                    [closed_line(pad_item("aaaa"), "settled", NOW - 10)])
    os.chmod(pad / "pad.json", 0o444)
    os.chmod(pad / "pad-history.jsonl", 0o444)
    before = snapshot(pad)
    import_mod.import_pad(store, home=home)
    import_mod.import_pad(store, home=home)
    assert snapshot(pad) == before, "no write, no new file (no lock, no temp file), same mode"
    assert store.path.parent == home / "navigator-decisions" and store.path.parent != pad


def test_import_reads_the_rotated_history_first(import_mod, store_mod, store, home):
    pad = write_pad(home, [], [closed_line(pad_item("bbbb"), "settled", NOW - 10)])
    (pad / "pad-history.jsonl.1").write_text(json.dumps(closed_line(pad_item("aaaa"), "dropped", NOW - 900)) + "\n")
    import_mod.import_pad(store, home=home)
    assert [e["item"]["id"] for e in history(store_mod, store)] == ["aaaa", "bbbb"]


def test_import_skips_expired_bad_and_closed_items(import_mod, store, home):
    q = pad_item("bbbb")
    write_pad(home, [q, pad_item("cccc", expires=NOW - 1), {"id": "NOTHEX", "text": "x", "created": 1}, "junk"],
              [closed_line(q, "settled", NOW - 1)])
    counts = import_mod.import_pad(store, home=home)
    assert store.list() == [] and counts["open_added"] == 0


def test_an_item_settled_after_import_does_not_come_back(import_mod, store, home):
    write_pad(home, [pad_item("bbbb")])
    import_mod.import_pad(store, home=home)
    store.delete("bbbb", how="settled")
    assert import_mod.import_pad(store, home=home)["open_added"] == 0
    assert store.list() == []


def test_a_pad_close_after_import_closes_the_own_copy(import_mod, store_mod, store, home):
    q = pad_item("bbbb")
    write_pad(home, [q])
    import_mod.import_pad(store, home=home)
    write_pad(home, [], [closed_line(q, "settled", NOW - 1)])
    counts = import_mod.import_pad(store, home=home)
    assert counts["events_added"] == 1 and store.list() == []
    assert [e.get("how") for e in history(store_mod, store)] == ["settled"], "one close line, not two"


def test_a_taken_id_gets_a_new_one_and_keeps_its_origin(import_mod, store, home):
    mine = store.add("my own note")
    write_pad(home, [pad_item(mine["id"], kind="note", author="person", text="old note")])
    import_mod.import_pad(store, home=home)
    imported = [it for it in store.list() if it.get("origin")]
    assert len(imported) == 1 and imported[0]["id"] != mine["id"] and imported[0]["origin"]["id"] == mine["id"]


def test_import_with_no_pad_folder_adds_nothing(import_mod, store, home):
    counts = import_mod.import_pad(store, home=home)
    assert counts["open_added"] == 0 and counts["source_found"] is False
    assert not (home / "pad").exists(), "the importer never creates Pad's folder"


def test_import_refuses_its_own_folder(import_mod, store_mod, store):
    with pytest.raises(store_mod.StoreError):
        import_mod.import_pad(store, folder=store.path.parent)


def navctl(home, *args):
    env = {"HERMES_HOME": str(home), "PATH": "/usr/bin:/bin"}
    return subprocess.run([sys.executable, str(PLUGIN_DIR / "navctl.py"), *args],
                          capture_output=True, text=True, env=env, timeout=30)


def installed_navctl(tmp_path, where, linked=False, **extra):
    """Run navctl.py from a copy installed under `where`, as a user does from a plain terminal."""
    user = tmp_path / "user"
    (user / ".hermes").mkdir(parents=True)
    profile = user / ".hermes" / "profiles" / "work"
    profile.mkdir(parents=True)
    for folder in (user / ".hermes", profile):
        (folder / "config.yaml").write_text("plugins: {}\n")
    target = user / where / "plugins" / "ha-sidebar-navigator"
    target.parent.mkdir(parents=True)
    if linked:
        target.symlink_to(PLUGIN_DIR)
    else:
        shutil.copytree(PLUGIN_DIR, target, ignore=shutil.ignore_patterns("__pycache__"))
    env = {"HOME": str(user), "PATH": "/usr/bin:/bin", "PYTHONDONTWRITEBYTECODE": "1", **extra}
    done = subprocess.run([sys.executable, str(target / "navctl.py"), "settings", "--agent-tool", "off"],
                          capture_output=True, text=True, env=env, timeout=30)
    assert done.returncode == 0, done.stderr
    return user / ".hermes", profile


@pytest.mark.parametrize("linked", [False, True], ids=["copy", "link"])
def test_navctl_of_a_named_profile_changes_that_profile(tmp_path, linked):
    default, profile = installed_navctl(tmp_path, ".hermes/profiles/work", linked=linked)
    assert (profile / "navigator-decisions" / "config.json").is_file()
    assert not (default / "navigator-decisions").exists(), "the default profile must stay as it is"


def test_navctl_of_the_default_profile_changes_the_default(tmp_path):
    default, profile = installed_navctl(tmp_path, ".hermes")
    assert (default / "navigator-decisions" / "config.json").is_file()
    assert not (profile / "navigator-decisions").exists()


def test_a_set_hermes_home_still_wins(tmp_path):
    chosen = tmp_path / "chosen"
    default, profile = installed_navctl(tmp_path, ".hermes/profiles/work", HERMES_HOME=str(chosen))
    assert (chosen / "navigator-decisions" / "config.json").is_file()
    assert not (profile / "navigator-decisions").exists()


def test_the_help_names_the_import_command_and_its_real_folder(home, import_mod):
    first = navctl(home, "--help").stdout
    assert "import-pad" in first and "import-store" not in first + (PLUGIN_DIR / "navctl.py").read_text()
    text = " ".join(navctl(home, "import-pad", "--help").stdout.split())
    assert f"(default: $HERMES_HOME/{import_mod.pad_dir(home).relative_to(home)})" in text


def test_navctl_import_pad_twice(home):
    write_pad(home, [pad_item("bbbb")], [closed_line(pad_item("aaaa"), "settled", NOW - 1)])
    first = json.loads(navctl(home, "import-pad").stdout)
    second = json.loads(navctl(home, "import-pad").stdout)
    assert (first["open_added"], first["events_added"]) == (1, 1)
    assert (second["open_added"], second["events_added"]) == (0, 0)


# -- item 3: markers, new and old ------------------------------------------------------------
@pytest.fixture
def wired(plugin_mod, home, clock, monkeypatch, interactive, catching):
    path = store_path(home)
    monkeypatch.setattr(plugin_mod, "_store", lambda: plugin_mod.nav_store.DecisionStore(path, clock=clock))
    monkeypatch.setattr(plugin_mod, "time", types.SimpleNamespace(time=clock))
    monkeypatch.setattr(plugin_mod.nav_links, "session_title", lambda db, s: None)
    monkeypatch.setattr(plugin_mod.nav_links, "current_turn_row", lambda db, s: 42)
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: None)
    store = plugin_mod._store

    def clicks():
        return [e for e in plugin_mod.nav_store.read_history(plugin_mod.nav_store.history_path(path)) if e.get("event") == "click"][::-1]
    return types.SimpleNamespace(store=store, clicks=clicks, path=path)


def send(plugin_mod, text, platform="desktop", session="s1"):
    return plugin_mod.before_turn(platform=platform, session_id=session, user_message=text)


def test_both_marker_forms_parse(plugin_mod):
    assert plugin_mod.parse_click("Answer from Navigator [ab12]: yes") == ("Answer", "ab12", "yes")
    assert plugin_mod.parse_click("Answer from Scratchpad [ab12]: yes") == ("Answer", "ab12", "yes")
    assert plugin_mod.parse_marker("Approved from Scratchpad [ab12]") == ("Approved", "ab12", "Scratchpad")
    assert plugin_mod.parse_marker("Continue from Navigator [ab12]") == ("Continue", "ab12", "Navigator")
    assert plugin_mod.parse_click("Answer from Notepad [ab12]: yes") is None
    assert plugin_mod.click_message("Answer", "ab12", "yes") == "Answer from Navigator [ab12]: yes"
    assert plugin_mod.click_message("Approved", "ab12") == "Approved from Navigator [ab12]"


def test_new_and_old_markers_both_record_a_click(plugin_mod, wired):
    q = wired.store().add("Go?", kind="question", author="agent", pick="yes", choices=["no"])
    send(plugin_mod, f"Answer from Navigator [{q['id']}]: yes (re: Go?)")
    send(plugin_mod, f"Answer from Scratchpad [{q['id']}]: no (re: Go?)")
    assert [(c["id"], c["choice"]) for c in wired.clicks()] == [(q["id"], "yes"), (q["id"], "no")]


def test_an_old_marker_finds_an_imported_item_under_its_new_id(plugin_mod, import_mod, wired, home):
    mine = wired.store().add("Own?", kind="question", author="agent")
    write_pad(home, [pad_item(mine["id"], text=f"{Q} Old?")])
    import_mod.import_pad(wired.store(), home=home)
    (imported,) = [it for it in wired.store().list() if it.get("origin")]
    send(plugin_mod, f"Answer from Scratchpad [{mine['id']}]: sure (re: Old?)")
    (c,) = wired.clicks()
    assert c["id"] == imported["id"] and c["choice"] == "sure" and c["item"]["text"] == f"{Q} Old?"
    send(plugin_mod, f"Answer from Navigator [{mine['id']}]: own answer (re: Own?)")
    assert wired.clicks()[-1]["item"]["text"] == f"{Q} Own?", "the new form names the own id"


def test_no_click_and_no_crash_when_the_finite_turn_import_is_missing(plugin_mod, wired, monkeypatch):
    q = wired.store().add("Go?", kind="question", author="agent", pick="yes")
    monkeypatch.setitem(sys.modules, "gateway.session_finite", None)
    assert send(plugin_mod, f"Answer from Navigator [{q['id']}]: yes") is None
    assert wired.clicks() == [], "fail closed: no click recorded"
    assert [it["id"] for it in wired.store().list()] == [q["id"]]


NEUTRAL_FILES = ["nav_store.py", "nav_engine.py", "nav_import.py", "nav_links.py", "nav_questions.py",
                 "navctl.py", "__init__.py", "plugin.yaml", "dashboard/plugin_api.py"]
FORBIDDEN = re.compile(r"(?i)/home/|scratchpad page")


@pytest.mark.parametrize("name", NEUTRAL_FILES)
def test_engine_files_use_neutral_wording(name):
    text = (PLUGIN_DIR / name).read_text(encoding="utf-8")
    assert [line for line in text.splitlines() if FORBIDDEN.search(line)] == []


def test_no_private_name_in_the_plugin_the_tests_or_the_docs():
    """The list of private names lives outside the repository (git config guard.termsFile, one regular
    expression in its first line), so this file does not name them. Without that list the test is skipped."""
    found = subprocess.run(["git", "-C", str(REPO), "config", "--get", "guard.termsFile"], capture_output=True, text=True)
    terms = Path(os.path.expanduser(found.stdout.strip() or "/nonexistent"))
    if not terms.is_file():
        pytest.skip("no list of private names on this machine")
    private = re.compile(terms.read_text(encoding="utf-8").splitlines()[0], re.I)
    listed = subprocess.run(["git", "-C", str(REPO), "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True, check=True)
    hits = []
    for name in listed.stdout.split("\n"):
        path = REPO / name
        if name and path.is_file() and path.suffix != ".png":
            lines = path.read_text(encoding="utf-8").splitlines()
            hits += [f"{name}:{n}" for n, line in enumerate(lines, 1) if private.search(line)]
    assert hits == []


# -- item 4: the park tool (D1) ------------------------------------------------------------------
def tool(plugin_mod, **args):
    return json.loads(plugin_mod.handle_tool(args, session_id="s9"))


def test_tool_parks_a_question_with_pick_choices_reason_and_project(plugin_mod, wired):
    out = tool(plugin_mod, text="Which sheet?", pick="A4", choices=["A3", "Letter", "Legal"],
               holding_up="the print run", project="Demo")
    assert out["ok"] is True and out["choices"] == ["A4", "A3", "Letter", "Legal"] and out["pick"] == "A4"
    (item,) = wired.store().list()
    assert item["kind"] == "question" and item["author"] == "agent" and item["text"] == f"{Q} Demo: Which sheet?"
    assert item["why"] == "the print run" and item["ref"] == {"session": "s9", "row": 42}


def test_tool_refuses_more_than_three_extra_choices_and_bad_input(plugin_mod, wired):
    assert "error" in tool(plugin_mod, text="x?", pick="a", choices=["b", "c", "d", "e"])
    assert "error" in tool(plugin_mod, text="x?", choices=["a", "b", "c", "d"]), "at most 3 besides the pick"
    assert "error" in tool(plugin_mod, text="")
    assert "error" in tool(plugin_mod, action="explode")
    assert "error" in tool(plugin_mod, action="settle", id="beef")
    assert wired.store().list() == []


def test_tool_lists_and_settles(plugin_mod, store_mod, wired):
    parked = tool(plugin_mod, text="Ship it?", pick="yes")
    wired.store().add("a note")
    listed = tool(plugin_mod, action="list")["items"]
    assert [it["id"] for it in listed] == [parked["parked"]], "notes are not decisions"
    assert tool(plugin_mod, action="settle", id=parked["parked"]) == {"ok": True, "settled": parked["parked"]}
    (line,) = [e for e in store_mod.read_history(store_mod.history_path(wired.path)) if e["event"] == "closed"]
    assert line["how"] == "settled" and line["item"]["pick"] == "yes"


def test_tool_handler_takes_the_session_from_the_dispatcher_kwargs(plugin_mod):
    import inspect
    params = inspect.signature(plugin_mod.handle_tool).parameters
    assert "session_id" in params and any(p.kind is p.VAR_KEYWORD for p in params.values())
    schema = plugin_mod.TOOL_SCHEMA
    assert schema["name"] == plugin_mod.TOOL_NAME and schema["parameters"]["properties"]["choices"]["maxItems"] == 3


# -- item 5: injection setting and consent (D2) ---------------------------------------------------
def test_settings_default_off_and_consent_is_required(store_mod, home):
    path = store_path(home)
    assert store_mod.load_settings(path) == {"inject_notes": False, "agent_tool": True, "consent": None,
                                             "agent_scope": "session", "scope_consent": None, "catch_questions": False}
    with pytest.raises(store_mod.StoreError):
        store_mod.save_settings(path, inject_notes=True)
    assert store_mod.load_settings(path)["inject_notes"] is False
    on = store_mod.save_settings(path, inject_notes=True, consent=True, clock=lambda: NOW)
    assert on["inject_notes"] is True and on["consent"].startswith("consented 2027-") and "\n" not in on["consent"]
    assert store_mod.CONSENT_TEXT in on["consent"]
    assert oct(store_mod.config_path(path).stat().st_mode & 0o777) == "0o600"
    off = store_mod.save_settings(path, inject_notes=False, clock=lambda: NOW)
    assert off["inject_notes"] is False and off["consent"].startswith("withdrawn ")


def test_a_hand_edited_flag_without_consent_stays_off(store_mod, home):
    path = store_path(home)
    path.parent.mkdir(parents=True)
    store_mod.config_path(path).write_text(json.dumps({"inject_notes": True}))
    assert store_mod.load_settings(path)["inject_notes"] is False
    store_mod.config_path(path).write_text("{broken")
    assert store_mod.load_settings(path)["inject_notes"] is False


class Ctx:
    def __init__(self):
        self.hooks, self.tools, self.sections = [], [], {}

    def register_hook(self, name, fn):
        self.hooks.append(name)

    def register_tool(self, name, toolset, schema, handler, **kw):
        self.tools.append(name)

    def register_system_prompt_section(self, sid, content, **kw):
        self.sections[sid] = content


USAGE_CASES = [
    # (agent tool on, injection on, tool registered, usage section registered)
    dict(tool_on=True, inject_on=False, want_tool=True, want_usage=True),
    dict(tool_on=False, inject_on=False, want_tool=False, want_usage=False),
    dict(tool_on=False, inject_on=True, want_tool=False, want_usage=True),
    dict(tool_on=True, inject_on=True, want_tool=True, want_usage=True),
]


@pytest.mark.parametrize("tool_on,inject_on,want_tool,want_usage", [tuple(c.values()) for c in USAGE_CASES])
def test_usage_section_only_with_the_tool_or_injection(plugin_mod, store_mod, home, monkeypatch,
                                                       tool_on, inject_on, want_tool, want_usage):
    monkeypatch.setattr(plugin_mod, "old_engine_enabled", lambda: False)
    store_mod.save_settings(store_path(home), agent_tool=tool_on, inject_notes=inject_on, consent=inject_on)
    ctx = Ctx()
    plugin_mod.register(ctx)
    assert (plugin_mod.TOOL_NAME in ctx.tools) is want_tool
    assert (plugin_mod.USAGE_SECTION_ID in ctx.sections) is want_usage
    assert ctx.hooks == ["pre_llm_call", "post_tool_call", "post_tool_call", "post_llm_call"]
    usage = ctx.sections.get(plugin_mod.USAGE_SECTION_ID, "")
    assert (plugin_mod.TOOL_NAME in usage) is (want_usage and tool_on)
    assert ("Navigator notes" in usage) is inject_on


# -- item 6: the double-catch guard ------------------------------------------------------------------
def cfg(enabled, disabled=None):
    plugins = {"enabled": enabled}
    if disabled is not None:
        plugins["disabled"] = disabled
    return lambda: {"plugins": plugins}


@pytest.mark.parametrize("load,refused", [
    (cfg(["ha-pad", "ha-sidebar-navigator"]), True),
    (cfg(["ha-sidebar-navigator"]), False),
    (cfg(["ha-pad", "ha-sidebar-navigator"], ["ha-pad"]), False),
    (cfg(["sidebar-navigator-v2forked", "ha-sidebar-navigator"]), True),  # the 2.0.0 preview has the same engine
    (cfg(["sidebar-navigator-v2forked", "ha-sidebar-navigator"], ["sidebar-navigator-v2forked"]), False),
    (lambda: {"plugins": {}}, False),                    # no allow-list: Hermes loads no user plugin, so no old engine
    (lambda: {"plugins": {"enabled": "ha-pad"}}, True),  # malformed
    (lambda: None, True),
])
def test_old_engine_check(plugin_mod, load, refused):
    assert plugin_mod.old_engine_enabled(load) is refused


def test_old_engine_check_fails_safe_when_the_config_cannot_be_read(plugin_mod):
    def boom():
        raise OSError("config gone")
    assert plugin_mod.old_engine_enabled(boom) is True
    assert plugin_mod.old_engine_enabled() is True, "no Hermes config API here: refuse"


def test_no_hooks_while_ha_pad_is_enabled_and_one_log_line(plugin_mod, home, monkeypatch, caplog):
    fake = types.ModuleType("hermes_cli.config")
    fake.load_config = cfg(["ha-pad", "ha-sidebar-navigator"])
    monkeypatch.setitem(sys.modules, "hermes_cli", types.ModuleType("hermes_cli"))
    monkeypatch.setitem(sys.modules, "hermes_cli.config", fake)
    monkeypatch.setattr(plugin_mod, "_GUARD_LOGGED", False)
    caplog.set_level(logging.WARNING)
    for _ in range(3):
        ctx = Ctx()
        done = plugin_mod.register(ctx)
        assert done["refused"] == "ha-pad"
        assert ctx.hooks == [] and ctx.tools == [] and ctx.sections == {}
    assert sum("stays off" in r.getMessage() for r in caplog.records) == 1


def test_hooks_register_once_ha_pad_is_off(plugin_mod, home, monkeypatch):
    fake = types.ModuleType("hermes_cli.config")
    fake.load_config = cfg(["ha-sidebar-navigator"])
    monkeypatch.setitem(sys.modules, "hermes_cli", types.ModuleType("hermes_cli"))
    monkeypatch.setitem(sys.modules, "hermes_cli.config", fake)
    ctx = Ctx()
    done = plugin_mod.register(ctx)
    assert done["refused"] is None and ctx.hooks and ctx.tools == [plugin_mod.TOOL_NAME]


def test_the_package_register_delegates_to_the_engine(plugin_mod, monkeypatch):
    seen = []
    monkeypatch.setattr(plugin_mod, "register", lambda ctx: seen.append(ctx) or {"ok": 1})
    init = types.ModuleType("nav_pkg_init")
    exec(compile((PLUGIN_DIR / "__init__.py").read_text(), "init", "exec"), init.__dict__)
    assert init.register("CTX") == {"ok": 1} and seen == ["CTX"]


# -- item 7: REST routes for the own engine -----------------------------------------------------------
@pytest.fixture
def client(api_mod, home, monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app = FastAPI()
    app.include_router(api_mod.router, prefix="/p")
    return TestClient(app)


def test_engine_routes_serve_the_own_store_and_decisions_still_reads_pad(client, store_mod, home):
    write_pad(home, [pad_item("aaaa")])
    own = store_mod.DecisionStore(store_path(home))
    q = own.add("Own question?", kind="question", author="agent", pick="yes")
    own.delete(own.add("Gone?", kind="question", author="agent")["id"], how="settled")
    engine = client.get("/p/engine/decisions").json()
    assert [i["id"] for i in engine["open"]] == [q["id"]] and engine["source"] == "engine"
    assert [(t["outcome"], t["text"]) for t in engine["trail"]] == [("settled", f"{Q} Gone?")]
    pad_view = client.get("/p/decisions").json()
    assert [i["id"] for i in pad_view["open"]] == ["aaaa"], "the Pad view is unchanged"
    assert client.get("/p/engine/history?limit=5").json()["events"][0]["how"] == "settled"
    settings = client.get("/p/engine/settings").json()
    assert settings["settings"]["inject_notes"] is False and settings["consent_text"] == store_mod.CONSENT_TEXT


def test_engine_gets_never_create_the_folder(client, home):
    assert client.get("/p/engine/decisions").json()["open"] == []
    assert client.get("/p/engine/items").json()["items"] == []
    assert not (home / "navigator-decisions").exists()


def test_engine_routes_never_touch_pad_files(client, home):
    pad = write_pad(home, [pad_item("aaaa")])
    before = snapshot(pad)
    client.post("/p/engine/items", json={"text": "hello"})
    client.get("/p/engine/decisions")
    client.get("/p/decisions")
    assert snapshot(pad) == before


# -- item 8: the manifest matches what register() does ------------------------------------------------
def test_manifest_declares_the_hooks_and_the_tool(plugin_mod):
    text = (PLUGIN_DIR / "plugin.yaml").read_text()
    version = re.compile(r'^version: "?([^"\n]+?)"?$', re.M)
    dashboard = json.loads((PLUGIN_DIR / "dashboard" / "manifest.json").read_text())
    assert version.search(text).group(1) == dashboard["version"]  # both halves ship together
    hooks = re.search(r"provides_hooks:\n((?:  - .+\n)+)", text).group(1)
    tools = re.search(r"provides_tools:\n((?:  - .+\n)+)", text).group(1)
    assert re.findall(r"- (\S+)", hooks) == ["pre_llm_call", "post_tool_call", "post_llm_call"]
    assert re.findall(r"- (\S+)", tools) == [plugin_mod.TOOL_NAME]
    assert re.search(r"^capabilities: \[\]$", text, re.M)


def test_navctl_settings_needs_consent(home):
    r = navctl(home, "settings", "--inject-notes", "on")
    assert r.returncode == 1 and "consent" in r.stderr
    r = navctl(home, "settings", "--inject-notes", "on", "--consent")
    assert r.returncode == 0 and json.loads(r.stdout)["inject_notes"] is True


def test_state_db_link_for_a_parked_tool_question(plugin_mod, home, monkeypatch):
    db = home / "state.db"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT)")
    con.execute("CREATE TABLE sessions (id TEXT, title TEXT)")
    con.executemany("INSERT INTO messages VALUES (?,?,?,?)", [(7, "s9", "user", "hi"), (8, "s9", "assistant", "x?")])
    con.commit()
    con.close()
    monkeypatch.setattr(plugin_mod, "_broadcast", lambda: None)
    out = json.loads(plugin_mod.handle_tool({"text": "Linked?"}, session_id="s9"))
    (item,) = plugin_mod._store().list()
    assert out["ok"] and item["ref"] == {"session": "s9", "row": 7}
