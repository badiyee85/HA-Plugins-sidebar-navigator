"""Shared fixtures for the Python tests of the Navigator server half.

The engine modules are plain stdlib files in ``desktop-plugin/``; they are imported as
top-level modules (the way the CLI and the dashboard API load them).
"""

import importlib.util
import sys
import types
from pathlib import Path

import pytest

PLUGIN_DIR = Path(__file__).resolve().parents[2] / "desktop-plugin"
if str(PLUGIN_DIR) not in sys.path:
    sys.path.insert(0, str(PLUGIN_DIR))


def _load(name, path, package_dir=None):
    kwargs = {"submodule_search_locations": [str(package_dir)]} if package_dir else {}
    spec = importlib.util.spec_from_file_location(name, path, **kwargs)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="session")
def store_mod():
    import nav_store
    return nav_store


@pytest.fixture(scope="session")
def plugin_mod():
    import nav_engine
    return nav_engine


@pytest.fixture(scope="session")
def import_mod():
    import nav_import
    return nav_import


@pytest.fixture(scope="session")
def api_mod(store_mod):
    # The API loads its own copy of the store; give it the module object that the tests patch.
    api = _load("nav_one_engine_api", PLUGIN_DIR / "dashboard" / "plugin_api.py")
    api._loaded["nav_store.py"] = (api._stamp(PLUGIN_DIR / "nav_store.py"), store_mod)
    return api


@pytest.fixture(autouse=True)
def _never_the_real_home(tmp_path_factory, monkeypatch):
    """No test may read or write the user's own Hermes home, also when it forgets the ``home`` fixture."""
    monkeypatch.setenv("HERMES_HOME", str(tmp_path_factory.mktemp("no-home")))


class Clock:
    def __init__(self, t=1_800_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    return tmp_path


@pytest.fixture
def catching(home, store_mod):
    """The user switched question catching on (it is off by default)."""
    path = home / "navigator-decisions" / "items.json"
    store_mod.save_settings(path, catch_questions=True)
    return path


@pytest.fixture
def interactive(monkeypatch):
    """Stand in for Hermes' finite-turn check: this turn is an interactive chat turn.
    (Without Hermes the real check fails closed and records no click.)"""
    fake = types.ModuleType("gateway.session_finite")
    fake.is_finite_turn = lambda: False
    monkeypatch.setitem(sys.modules, "gateway", types.ModuleType("gateway"))
    monkeypatch.setitem(sys.modules, "gateway.session_finite", fake)
    return fake
