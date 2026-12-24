"""JSON-lines bridge to the REAL Hermes gateway RPC handlers.

Used only by tests/live-backend.test.mjs. It points HERMES_HOME at a throwaway
directory (never the user's real one), seeds a few stored sessions, then answers
one JSON request per stdin line with the gateway's real `handle_request` result.

    {"id": 1, "method": "session.list", "params": {...}}
 -> {"id": 1, "response": {"jsonrpc": "2.0", "id": "1", "result": {...} | "error": {...}}}

Special methods (not part of Hermes): `__seed__` {sessions: [{id, title?, cwd?, messages?}]},
`__portal_calls__` {} -> {count}: Nous account refreshes since the bridge started,
`__running__` {session_id, running}: sets the gateway's own turn flag on a live runtime (no model runs),
`__lists__` {} -> {recent, archived}: ids in Desktop's two lists, read from the store the way they are,
`__row__` {session_id} -> {ended_at, end_reason, archived, hidden, pinned}: one stored chat, read the same way.
"""

import json
import os
import sys

# The gateway repoints sys.stdout (it owns that stream for its own protocol), so keep ours.
REPLY = sys.stdout

home = os.environ["HERMES_HOME"]  # set by the Node test to a temp dir
agent_dir = os.environ["HERMES_AGENT_DIR"]
sys.path.insert(0, agent_dir)

from hermes_state import SessionDB  # noqa: E402
import tui_gateway.server as server  # noqa: E402
import agent.account_usage_nous as nous_usage  # noqa: E402

# A signed-in Nous user pays one portal request each time Hermes refreshes the account usage.
# Count those refreshes (and never touch the network): `session.usage` makes one per call.
# Special method `__portal_calls__` reads the count, so a test can prove a code path makes none.
PORTAL_CALLS = {"count": 0}


def _counting_portal_fetch(*_args, **_kwargs):
    PORTAL_CALLS["count"] += 1
    raise RuntimeError("the live harness never reaches the Nous portal")


setattr(nous_usage, "_fetch_portal_account", _counting_portal_fetch)
setattr(nous_usage, "_nous_logged_in", lambda: True)


def seed(spec):
    db = SessionDB()
    for s in spec.get("sessions", []):
        kwargs = {}
        if s.get("cwd"):
            kwargs["cwd"] = s["cwd"]
        db.create_session(s["id"], "desktop", model="test-model", **kwargs)
        for i in range(s.get("messages", 2)):
            db.append_message(s["id"], "user" if i % 2 == 0 else "assistant", f"message {i} of {s['id']}")
        if s.get("title"):
            db.set_session_title(s["id"], s["title"])
        if s.get("pinned"):
            db._store.sessions.set_pinned(s["id"], True)
    # `touch`: ids that get one more message AFTER every session above exists, so their last
    # activity is newer than sessions that were created later.
    for sid in spec.get("touch", []):
        db.append_message(sid, "user", "back again")
    return {"seeded": len(spec.get("sessions", []))}


def set_running(spec):
    server._sessions[spec["session_id"]]["running"] = bool(spec["running"])
    return {"running": bool(spec["running"])}


def lists(_spec):
    db = SessionDB()
    recent, archived = (
        [row["id"] for row in db.list_sessions_rich(limit=500, include_archived=only, archived_only=only, include_hidden=False)]
        for only in (False, True)
    )
    return {"recent": recent, "archived": archived}


def stored_row(spec):
    row = SessionDB().get_session(spec["session_id"]) or {}
    flags = {key: bool(row.get(key)) for key in ("archived", "hidden", "pinned")}
    return {"ended_at": row.get("ended_at"), "end_reason": row.get("end_reason"), **flags}


SPECIAL = {"__running__": set_running, "__lists__": lists, "__row__": stored_row}


def flags(session_id):
    """The two stored flags of one chat, read from the throwaway database."""
    row = SessionDB().get_session(session_id) or {}
    return {"archived": bool(row.get("archived")), "hidden": bool(row.get("hidden"))}


def recent_rows():
    """Rows from the REAL recent-list handler (`archived=exclude`), limited to the throwaway home."""
    from pathlib import Path
    from types import SimpleNamespace

    from hermes_cli.web_routers import profiles as web

    web._profile_targets = lambda label: [("default", Path(home))]
    response = web.get_profiles_sessions(
        SimpleNamespace(headers={}, query_params={}, scope={}), limit=500, offset=0, min_messages=0, archived="exclude",
        order="recent", profile="all", source=None, sources=None, exclude_sources=None, full=False,
        search=None, active_before=None, max_messages=None, exclude_pinned=False)
    payload = json.loads(response.body) if hasattr(response, "body") else response
    return payload["sessions"]


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req = json.loads(line)
        try:
            if req["method"] == "__seed__":
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": seed(req.get("params", {}))}
            elif req["method"] in SPECIAL:
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": SPECIAL[req["method"]](req.get("params", {}))}
            elif req["method"] == "__portal_calls__":
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": dict(PORTAL_CALLS)}
            elif req["method"] == "__flags__":
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": flags(req["params"]["id"])}
            elif req["method"] == "__ended__":
                row = SessionDB().get_session(req["params"]["id"]) or {}
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": {"at": row.get("ended_at"), "reason": row.get("end_reason")}}
            elif req["method"] == "__recent__":
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": {"rows": recent_rows()}}
            elif req["method"] == "__set_running__":
                # Mark a live runtime as mid-turn, as the gateway does while a turn runs, so
                # `session.active_list` reports it `working` (no model call is made).
                with server._sessions_lock:
                    server._sessions[req["params"]["session_id"]]["running"] = bool(req["params"].get("running", True))
                response = {"jsonrpc": "2.0", "id": str(req["id"]), "result": {"ok": True}}
            else:
                response = server.handle_request(
                    {"jsonrpc": "2.0", "id": str(req["id"]), "method": req["method"], "params": req.get("params", {})}
                )
        except Exception as exc:  # surfaced to the test as a failure, never swallowed
            response = {"jsonrpc": "2.0", "id": str(req["id"]), "error": {"code": -1, "message": f"bridge exception: {exc!r}"}}
        REPLY.write(json.dumps({"id": req["id"], "response": response}, default=str) + "\n")
        REPLY.flush()


main()
