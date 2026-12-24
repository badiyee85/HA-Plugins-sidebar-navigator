"""Runs the REAL `/api/profiles/sessions` handler over two seeded profiles.

Used only by tests/live-backend.test.mjs. This is the read behind
`host.listPersistedSessions(route, { profile: 'all' })`, which feeds "All agents, recent".
It seeds two profiles in the throwaway HERMES_HOME, resumes an OLD chat after a NEWER one
was created, then prints the handler's rows (id, profile, started_at, last_active,
message_count, source, archived) as JSON so the test can check the fields the plugin reads.
The host asks `order=created`; the handler is called the way the SDK does.
"""

import json
import os
import sys
import time
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, os.environ["HERMES_AGENT_DIR"])

home = Path(os.environ["HERMES_HOME"])
from hermes_state import SessionDB  # noqa: E402

for name in ("writer",):
    (home / "profiles" / name).mkdir(parents=True, exist_ok=True)


def seed(db_home: Path, rows, pinned_ids=()):
    old = os.environ["HERMES_HOME"]
    os.environ["HERMES_HOME"] = str(db_home)
    try:
        db = SessionDB()
        for sid, msgs in rows:
            db.create_session(sid, "desktop", model="test-model")
            for i in range(msgs):
                db.append_message(sid, "user" if i % 2 == 0 else "assistant", f"message {i} of {sid}")
            if sid in pinned_ids:
                db._store.sessions.set_pinned(sid, True)
            time.sleep(0.05)
        return db
    finally:
        os.environ["HERMES_HOME"] = old


seed(home, [("default-old", 2), ("default-new", 2)], pinned_ids=("default-old",))
writer_db = seed(home / "profiles" / "writer", [("writer-chat", 2)], pinned_ids=("writer-chat",))
# Resume the OLD default chat now: it was created first and is active last.
os.environ["HERMES_HOME"] = str(home)
resume_db = SessionDB()
time.sleep(0.05)
resume_db.append_message("default-old", "user", "back again")

from hermes_cli.web_routers import profiles as web  # noqa: E402

# Point the profile fan-out at the throwaway profiles only: enumeration reads the machine's
# real profile root, which a test must never touch.
web._profile_targets = lambda label: [("default", home), ("writer", home / "profiles" / "writer")]  # type: ignore[assignment]

request = SimpleNamespace(headers={}, query_params={}, scope={})
response = web.get_profiles_sessions(
    request,  # type: ignore[arg-type]
    limit=500, offset=0, min_messages=0, archived="exclude", order="created", profile="all",
    source=None, sources=None, exclude_sources=None, full=False, search=None, active_before=None,
    max_messages=None, exclude_pinned=False)
payload = json.loads(response.body if hasattr(response, "body") else json.dumps(response))
keep = ("id", "profile", "started_at", "last_active", "message_count", "source", "archived", "pinned")
print(json.dumps({
    "total": payload.get("total"),
    "errors": payload.get("errors"),
    "sessions": [{k: row.get(k) for k in keep} for row in payload["sessions"]],
}))
