"""The REAL web app answers `GET /api/plugins/ha-sidebar-navigator/sessions/recent?profile=<name>` for that agent.

Used only by tests/live-backend.test.mjs. Navigator sends this request for another agent than the one in focus.
HOME and HERMES_HOME are both moved into the throwaway folder first, because Hermes finds the profiles from its
root. Three agents: `default` and `work` have this plugin switched on, `bare` has not. Prints the status and the
chats of each answer as JSON."""

import json
import os
import shutil
import sqlite3
import sys
import time
from pathlib import Path

TEMP = Path(os.environ["HERMES_HOME"]).resolve()
HOME = TEMP / ".hermes"
os.environ.update(HOME=str(TEMP), HERMES_HOME=str(HOME))
sys.path.insert(0, os.environ["HERMES_AGENT_DIR"])
PLUGIN = "ha-sidebar-navigator"
SOURCE = Path(__file__).resolve().parents[2] / "desktop-plugin"


def agent(home, enabled):
    home.mkdir(parents=True)
    if enabled:
        shutil.copytree(SOURCE, home / "plugins" / PLUGIN, ignore=shutil.ignore_patterns("__pycache__"))
    (home / "config.yaml").write_text(json.dumps({"plugins": {"enabled": [PLUGIN] if enabled else []}}))


def chat(home, session, created, active):
    from hermes_state import SessionDB
    db = SessionDB(db_path=home / "state.db")
    db.create_session(session, "cli", model="test-model")
    db.append_message(session, "user", "hello")
    db.close()
    with sqlite3.connect(home / "state.db") as conn:
        conn.execute("UPDATE sessions SET started_at=?, last_activity_at=? WHERE id=?", (created, active, session))
        conn.execute("UPDATE messages SET timestamp=? WHERE session_id=?", (active, session))


work, bare, now = HOME / "profiles" / "work", HOME / "profiles" / "bare", time.time()
agent(HOME, True)
agent(work, True)
agent(bare, False)

from hermes_constants import get_default_hermes_root  # noqa: E402

assert Path(get_default_hermes_root()).resolve() == HOME, "never the profiles of this machine"
chat(HOME, "own-chat", now - 50, now - 40)
chat(work, "old-work-chat", now - 90 * 86400, now - 5)
chat(bare, "bare-chat", now - 50, now - 40)

from hermes_cli.plugins import get_plugin_manager  # noqa: E402

get_plugin_manager().discover_and_load(force=True)
from hermes_cli import web_server  # noqa: E402
from starlette.testclient import TestClient  # noqa: E402

client = TestClient(web_server.app, base_url="http://127.0.0.1:9119", client=("127.0.0.1", 50000), raise_server_exceptions=False)
client.headers["X-Hermes-Session-Token"] = web_server._SESSION_TOKEN
out = {}
for name in json.loads(sys.argv[1]):
    answer = client.get(f"/api/plugins/{PLUGIN}{name}")
    rows = answer.json().get("sessions") if answer.status_code == 200 else None
    out[name] = {"status": answer.status_code, "chats": rows and [[row["profile"], row["id"]] for row in rows]}
print("\n" + json.dumps(out), flush=True)
os._exit(0)  # the plugin process of `work` ends with this one
