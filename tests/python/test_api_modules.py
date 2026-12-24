"""The REST API loads nav_store.py, nav_decisions.py and nav_links.py itself. Hermes replaces the plugin's files
while it runs and imports only the ``dashboard/`` part again, so the API must see a changed file, and two
requests at the same time must never get half a module."""

import importlib.util
import shutil
import sys
import threading
import time

import pytest

from conftest import PLUGIN_DIR


@pytest.fixture
def installed(tmp_path):
    """A copy of the plugin folder, as it is installed, that a test can update."""
    folder = tmp_path / "plugins" / "ha-sidebar-navigator"
    shutil.copytree(PLUGIN_DIR, folder, ignore=shutil.ignore_patterns("__pycache__"))
    return folder


@pytest.fixture
def mount(installed, home, monkeypatch):
    """The API as Hermes mounts it. The helper modules of another test must not answer."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    for name in [n for n in sys.modules if n.startswith("ha_sidebar_navigator_")]:
        monkeypatch.delitem(sys.modules, name)

    def run():
        spec = importlib.util.spec_from_file_location("nav_installed_api", installed / "dashboard" / "plugin_api.py")
        api = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(api)
        monkeypatch.setattr(api, "_changed", lambda: None)
        app = FastAPI()
        app.include_router(api.router)
        return api, TestClient(app, raise_server_exceptions=False)
    yield run
    for name in [n for n in sys.modules if n.startswith("ha_sidebar_navigator_")]:
        del sys.modules[name]


def edit(path, old, new):
    text = path.read_text(encoding="utf-8")
    assert old in text
    path.write_text(text.replace(old, new), encoding="utf-8")


def add(client):
    return client.post("/engine/items", json={"text": "x" * 2100}).status_code


def test_an_updated_store_file_is_used_at_the_next_request(installed, mount):
    _api, client = mount()
    assert add(client) == 400, "control: over the limit of this version"
    edit(installed / "nav_store.py", "MAX_TEXT_CHARS = 2000", "MAX_TEXT_CHARS = 3000")
    assert add(client) == 200


def test_a_new_api_file_gets_the_new_helpers(installed, mount):
    _api, client = mount()
    assert client.get("/health").status_code == 200
    for name in ("nav_store.py", "nav_decisions.py", "nav_links.py"):
        with open(installed / name, "a", encoding="utf-8") as fh:
            fh.write("\n\ndef new_in_this_version():\n    return 'yes'\n")
    api, _client = mount()  # Hermes imports dashboard/plugin_api.py again after an update
    assert [load().new_in_this_version() for load in (api._nav_store, api._decisions, api._nav_links)] == ["yes"] * 3


def test_a_file_that_is_half_copied_does_not_stop_the_api(installed, mount):
    _api, client = mount()
    store = installed / "nav_store.py"
    whole = store.read_text(encoding="utf-8")
    assert client.get("/engine/items").status_code == 200
    store.write_text(whole[: len(whole) // 2] + "\n(", encoding="utf-8")
    assert client.get("/engine/items").status_code == 200, "the version that works goes on"
    store.write_text(whole.replace("MAX_TEXT_CHARS = 2000", "MAX_TEXT_CHARS = 3000"), encoding="utf-8")
    assert add(client) == 200, "and the next request tries the file again"


def test_an_unchanged_file_is_loaded_once(mount):
    api, _client = mount()
    assert api._nav_store() is api._nav_store()


def test_the_hooks_do_not_share_the_modules_of_the_api(mount, store_mod):
    api, _client = mount()
    assert api._nav_store() is not store_mod and api._nav_store() not in sys.modules.values()


def test_two_first_requests_get_the_same_whole_module(installed, mount):
    edit(installed / "nav_store.py", "DEFAULT_TTL_SECONDS = 7 * 86400", "time.sleep(0.3)\nDEFAULT_TTL_SECONDS = 7 * 86400")
    api, _client = mount()
    answers = []

    def ask():
        try:
            store = api._nav_store()
            answers.append((store.engine_status is not None, store))
        except Exception as exc:
            answers.append((repr(exc), None))
    threads = [threading.Thread(target=ask) for _ in range(2)]
    threads[0].start()
    time.sleep(0.1)  # the first request is in the middle of the file now
    threads[1].start()
    [t.join() for t in threads]
    assert [ok for ok, _store in answers] == [True, True] and answers[0][1] is answers[1][1]


def test_health_is_no_answer_when_the_engine_state_cannot_be_read(installed, mount):
    """Desktop keeps a good answer until Refresh, so a guess must not look like one. After a 503 it asks again."""
    (installed / "nav_store.py").rename(installed / "away.py")
    _api, client = mount()
    assert client.get("/health").status_code == 503
    (installed / "away.py").rename(installed / "nav_store.py")
    health = client.get("/health")
    assert health.status_code == 200 and health.json()["engine_active"] is False
