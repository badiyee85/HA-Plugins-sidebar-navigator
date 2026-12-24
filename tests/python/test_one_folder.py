"""One plugin folder holds the desktop half and the server half, as the plugin catalogue needs.

The last test runs the real `hermes plugins validate` on a copy of the folder, with a scratch
HERMES_HOME. It is skipped when no `hermes` command is found.
"""

import json
import os
import re
import shutil
import subprocess

import pytest

from conftest import PLUGIN_DIR

HERMES = shutil.which("hermes")


def test_the_folder_holds_both_halves():
    for name in ("plugin.yaml", "__init__.py", "nav_engine.py", "nav_store.py", "navctl.py",
                 "dashboard/manifest.json", "dashboard/plugin_api.py", "desktop/plugin.js"):
        assert (PLUGIN_DIR / name).is_file(), name


def test_there_is_one_manifest_and_one_plugin_name():
    manifests = [p for p in PLUGIN_DIR.parent.glob("*/plugin.yaml")]
    assert manifests == [PLUGIN_DIR / "plugin.yaml"], "a second plugin folder would be a second install"
    name = re.search(r"^name: (\S+)$", (PLUGIN_DIR / "plugin.yaml").read_text(), re.M).group(1)
    dashboard = json.loads((PLUGIN_DIR / "dashboard" / "manifest.json").read_text())
    desktop = re.search(r"^const ID = '([^']+)'$", (PLUGIN_DIR / "desktop" / "plugin.js").read_text(), re.M).group(1)
    engine = re.search(r'^PLUGIN_ID = "([^"]+)"$', (PLUGIN_DIR / "nav_engine.py").read_text(), re.M).group(1)
    store = re.search(r'^ENGINE_PLUGIN = "([^"]+)"$', (PLUGIN_DIR / "nav_store.py").read_text(), re.M).group(1)
    api = re.search(r'^PLUGIN_ID = "([^"]+)"$', (PLUGIN_DIR / "dashboard" / "plugin_api.py").read_text(), re.M).group(1)
    assert {dashboard["name"], desktop, engine, store, api} == {name}


@pytest.mark.skipif(HERMES is None, reason="no hermes command found")
def test_hermes_plugins_validate_passes_without_a_registration_warning(tmp_path):
    folder = tmp_path / "plugin"
    shutil.copytree(PLUGIN_DIR, folder, ignore=shutil.ignore_patterns("__pycache__"))
    home = tmp_path / "home"
    home.mkdir()
    env = {**os.environ, "HERMES_HOME": str(home), "PYTHONDONTWRITEBYTECODE": "1"}
    done = subprocess.run([HERMES, "plugins", "validate", str(folder)], capture_output=True, text=True, env=env, timeout=300)
    out = done.stdout + done.stderr
    assert done.returncode == 0 and "Validation passed" in out, out[-3000:]
    assert "did not register them" not in out, "the declared hooks and tool must match register()"
