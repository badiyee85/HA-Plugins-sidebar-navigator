"""Sidebar Navigator, server half: REST API under /api/plugins/ha-sidebar-navigator/.

GET /health     -> {"ok": true, "api_version": 1, "engine_active": bool, "pad_present": bool,
                    "blocked_by": the enabled older engine that keeps this one off, or null}
                   engine_active: register() wired the engine's hooks and the plugin config
                   still lets the engine run (the desktop then reads /engine/decisions).
                   503 when that cannot be read: the desktop keeps a good answer, so a guess is none.
GET /decisions  -> nav_decisions.payload(): Pad's open questions and approvals, and the trail.
                   Reads Pad's files only. Unchanged until the switch.

The engine's own store (``<hermes home>/navigator-decisions/``), under /engine:
GET    /engine/decisions       open questions and approvals and the trail, same shape as /decisions
GET    /engine/items           every live item (notes too)
POST   /engine/items           add a note as the user ({"text", "ttl"?, "session"?}): "session" ties the
                               note to one chat (an id in this profile's state.db); none or null = private
PATCH  /engine/items/{id}      change text and/or timer; "session" re-links a note, null unlinks it
DELETE /engine/items/{id}      Done / Dismiss (recorded as "dropped")
GET    /engine/history         history lines, newest first
GET    /engine/settings        the engine settings (note injection, agent tool, consent line)
POST   /engine/settings        {"catch_questions": bool}: may the hooks read chat text (off by default)
                               {"inject_notes": bool, "consent": true}: on needs consent:true
                               (writes the same consent line as the CLI); off writes "withdrawn"
DELETE /engine/history         clear the trail (truncate in place, mode 0600, nothing recorded)

Recent chats (read only):
GET    /sessions/recent        chats of the profile that the request is for (never of another one), newest
                               activity first, with automatic runs removed BEFORE the limit:
                               {"sessions", "total", "errors", "limit"}. The rows have the shape of
                               core's /api/profiles/sessions?profile=<name>.
                               501 {"code": "recent_unsupported"} when this Hermes has no such reader.

Sync handlers (FastAPI runs them in its thread pool). No route writes Pad's files.
"""

from __future__ import annotations

import importlib.util
import logging
import threading
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query

router = APIRouter()
logger = logging.getLogger(__name__)

# The helper files beside ``dashboard/``. Hermes puts a new version of the plugin in place while it runs, and
# then imports only this file again. So each request looks at the helper file, and a changed one is loaded
# again. The modules live here and not in ``sys.modules``: the hooks have their own copies, and Hermes
# replaces those. The lock keeps a second request away from a module that is only half loaded.
_loaded: dict[str, tuple] = {}  # file name -> (stamp of the file, module)
_load_lock = threading.Lock()


def _stamp(path: Path) -> tuple:
    stat = path.stat()
    return stat.st_mtime_ns, stat.st_ctime_ns, stat.st_size


def _load(filename: str):
    path = Path(__file__).resolve().parent.parent / filename
    with _load_lock:
        kept, module = _loaded.get(filename, (None, None))
        try:
            stamp = _stamp(path)
            if module is not None and stamp == kept:
                return module
            spec = importlib.util.spec_from_file_location(f"ha_sidebar_navigator_{path.stem}", path)
            if spec is None or spec.loader is None:
                raise ImportError(f"cannot load {path}")
            fresh = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(fresh)
        except Exception as exc:
            if module is None:
                raise
            # An update that is half copied: the old version answers, and the next request tries again.
            logger.warning("navigator: could not load the new %s: %s", filename, exc)
            return module
        _loaded[filename] = (stamp, fresh)
        return fresh


def _decisions():
    return _load("nav_decisions.py")


def _nav_store():
    return _load("nav_store.py")


def _nav_links():
    return _load("nav_links.py")


@router.get("/health")
def health():
    try:
        return {"ok": True, "api_version": _decisions().API_VERSION,
                **_nav_store().engine_status(_store().path, _decisions().pad_paths())}
    except Exception as exc:  # no answer: the desktop uses the Pad path for this read and asks again
        logger.warning("navigator: could not read the engine state: %s", exc)
        raise HTTPException(status_code=503, detail="the state of the decision engine cannot be read; try again") from exc


@router.get("/decisions")
def decisions(limit: int = Query(200, ge=1, le=500)):
    return _decisions().payload(limit=limit)


# -- recent chats (read only) -----------------------------------------------------
# The desktop SDK's persisted-session read cannot leave automatic runs out, so cron and one-shot
# runs take places in its 500-row window. This route reads the same chats without them.
#
# One profile only. Hermes may admit a client for one profile, and it checks the profile that a request
# NAMES; it cannot know what a plugin reads after that (in a plugin host, not even the plugin can tell what the
# client may see). So the route never reads another profile than the one Hermes bound to the request.
RECENT_LIMIT = 500
# The same sources the All agents list leaves out (workers, tool runs, one-shot runs, cron).
RECENT_HIDDEN_SOURCES = ("kanban", "tool", "oneshot", "cron")
RECENT_ACTIVE_SECONDS = 300  # core's own rule for "is_active"


def _storage():
    """Hermes' documented storage interface, or None in a Hermes that does not have it."""
    try:
        import persistence_assembly
        from persistence.conversation import sessions
    except ImportError:
        return None
    return persistence_assembly, sessions


def _recent_row(entry, profile: str, now: float) -> dict:
    """One list row as core's own aggregate read gives it."""
    row = entry.as_list_row()
    for heavy in ("system_prompt", "model_config"):
        row.pop(heavy, None)
    active = row.get("last_active") or row.get("started_at") or 0
    row.update(profile=profile, is_default_profile=profile == "default", archived=bool(row.get("archived")),
               pinned=bool(row.get("pinned")),
               is_active=row.get("ended_at") is None and now - active < RECENT_ACTIVE_SECONDS)
    return row


@router.get("/sessions/recent")
def recent_sessions(limit: int = Query(RECENT_LIMIT, ge=1, le=RECENT_LIMIT)):
    storage = _storage()
    try:
        assembly, api = storage or (None, None)
        filters = {"exclude_sources": RECENT_HIDDEN_SOURCES, "min_message_count": 1, "include_hidden": False}
        query = api.SessionQuery(**filters, include_pinned=True, order=api.SessionOrder.LAST_ACTIVE)
        count = api.SessionCountQuery(**filters, exclude_children=True)
        window, scope = api.SessionWindow(limit=limit), assembly.profile_scope()  # the profile of this request
    except (AttributeError, TypeError) as exc:  # no such interface, or not the one this route was written for
        raise HTTPException(status_code=501, detail={"code": "recent_unsupported",
                                                     "message": "this Hermes has no storage reader for recent chats"}) from exc
    out = {"sessions": [], "total": 0, "errors": [], "limit": limit}
    try:
        if assembly.store_exists(scope):
            with assembly.open_persistence_reader(scope.profile_dir) as reader:
                entries = reader.sessions.list_sessions(query, window, compact_rows=True)
                out["total"] = reader.sessions.count_sessions(count)
                now = time.time()
                rows = [_recent_row(entry, scope.name, now) for entry in entries]
            # The pinned chats past the limit come last; put them in their place in time.
            out["sessions"] = sorted(rows, key=lambda r: r.get("last_active") or r.get("started_at") or 0, reverse=True)
    except Exception as exc:  # the desktop then keeps its own list; the reason stays in the server log
        logger.warning("navigator: could not read the recent chats: %s", exc)
        out.update(sessions=[], total=None, errors=[{"profile": scope.name, "error": "Could not read the session store."}])
    return out


# -- the engine's own store -------------------------------------------------------
PLUGIN_ID = "ha-sidebar-navigator"
CHANGED_EVENT = "decisions-changed"


def _store():
    nav_store = _nav_store()
    return nav_store.DecisionStore(nav_store.default_store_path(_decisions().hermes_home()))


def _changed() -> None:
    try:
        from hermes_cli.plugin_events import broadcast_plugin_event
        broadcast_plugin_event(PLUGIN_ID, CHANGED_EVENT, {})
    except Exception:
        pass


def _body(body) -> dict:
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="expected a JSON object")
    return body


def _refused(exc) -> HTTPException:
    """The store's refusal as an answer: 503 = busy, try again; 404 = no such item; 400 = a bad request."""
    nav_store = _nav_store()
    status = 503 if isinstance(exc, nav_store.StoreBusy) else 404 if isinstance(exc, nav_store.StoreNotFound) else 400
    return HTTPException(status_code=status, detail=str(exc))


def _ttl(body: dict):
    if "ttl" not in body:
        return _nav_store().DEFAULT
    if body["ttl"] is None:
        raise HTTPException(status_code=400, detail="ttl must be 1h, 1d, 7d, keep, … (not null)")
    return body["ttl"]


def engine_payload(store, now: float, limit: int) -> dict:
    """The /decisions payload, built from the engine's own files with the same reader."""
    nd = _decisions()
    open_items, quiet = nd.read_open(store.path, now)
    trail = nd.build_trail(nd.read_events(store.history_path), open_items, limit)
    for entry in trail:
        entry["outcome"] = nd.outcome(entry)
    sessions: dict[str, int] = {}
    for item in open_items:
        if item["session"]:
            sessions[item["session"]] = sessions.get(item["session"], 0) + 1
    return {"api_version": nd.API_VERSION, "source": "engine", "now": now, "store_found": store.path.exists(),
            "history_found": store.history_path.exists(), "open": open_items, "quiet": quiet,
            "trail": trail, "sessions": sessions}


@router.get("/engine/decisions")
def engine_decisions(limit: int = Query(200, ge=1, le=500)):
    store = _store()
    if store.path.exists():  # a GET never creates the engine's folder
        try:
            store.list(include_waiting=True)  # prune expired items first, so their closes are in the trail
        except _nav_store().StoreBusy:
            pass  # the read below needs no lock, and it leaves expired items out
    return engine_payload(store, time.time(), limit)


@router.get("/engine/items")
def engine_items():
    nav_store = _nav_store()
    store = _store()
    try:
        items = store.list() if store.path.exists() else []
    except nav_store.StoreError as exc:
        raise _refused(exc) from exc
    return {"items": items, "now": time.time(),
            "default_ttl": nav_store.DEFAULT_TTL_SECONDS, "max_text": nav_store.MAX_TEXT_CHARS}


def _note_link(store, session):
    """The ref for a note the user ties to one chat, or None (no chat: the note stays private).
    The id must name a chat in this profile's state.db: the same id the turn hook gets."""
    if session is None:
        return None
    nav_store = _nav_store()
    try:
        ref = nav_store.clean_ref({"session": session, "row": None})
    except nav_store.StoreError as exc:
        raise HTTPException(status_code=400, detail=f"session must be a chat id: {exc}") from exc
    found = _nav_links().chat_exists(store.path.parent.parent / "state.db", ref["session"])
    if found is None:
        raise HTTPException(status_code=400, detail="the chat list cannot be read, so the note cannot be tied to a chat")
    if not found:
        raise HTTPException(status_code=400, detail="no chat with that id")
    return ref


@router.post("/engine/items")
def engine_add_item(body: dict):
    body = _body(body)
    nav_store = _nav_store()
    store = _store()
    ref = _note_link(store, body.get("session"))
    try:
        item = store.add(body.get("text"), ttl=_ttl(body), author="user", ref=ref)
    except nav_store.StoreError as exc:
        raise _refused(exc) from exc
    _changed()
    return {"item": item}


@router.patch("/engine/items/{item_id}")
def engine_update_item(item_id: str, body: dict):
    body = _body(body)
    nav_store = _nav_store()
    if "text" not in body and "ttl" not in body and "session" not in body:
        raise HTTPException(status_code=400, detail="nothing to change")
    if "text" in body and body["text"] is None:
        raise HTTPException(status_code=400, detail="text must be a string (not null)")
    store = _store()
    ref = _note_link(store, body["session"]) if "session" in body else nav_store.DEFAULT
    try:
        item = store.update(item_id, text=body.get("text"), ttl=_ttl(body), ref=ref)
    except nav_store.StoreError as exc:
        raise _refused(exc) from exc
    _changed()
    return {"item": item}


@router.delete("/engine/items/{item_id}")
def engine_delete_item(item_id: str):
    nav_store = _nav_store()
    try:
        item = _store().delete(item_id, how="dropped")  # the user pressed Done / Dismiss
    except nav_store.StoreError as exc:
        raise _refused(exc) from exc
    _changed()
    return {"deleted": item["id"]}


@router.get("/engine/history")
def engine_history(limit: int = Query(200, ge=1, le=500)):
    nav_store = _nav_store()
    events = []
    for event in nav_store.read_history(_store().history_path, limit=limit):
        try:
            events.append(nav_store.plain_json(event))
        except RecursionError:
            continue  # nested too deep for an answer
    return {"events": events}


@router.get("/engine/settings")
def engine_settings():
    nav_store = _nav_store()
    return {"settings": nav_store.load_settings(_store().path), "consent_text": nav_store.CONSENT_TEXT,
            "scope_consent_text": nav_store.SCOPE_CONSENT_TEXT}


@router.post("/engine/settings")
def engine_change_settings(body: dict):
    """Question catching, note injection and the reach of what the agent sees. Injection on needs ``consent: true`` and
    scope ``all`` needs ``scope_consent: true`` (the user confirmed the dialog); a call without it
    is refused and the setting stays as it was. Scope ``session`` (the default) needs no consent."""
    body = _body(body)
    nav_store = _nav_store()
    if not {"inject_notes", "agent_scope", "catch_questions"} & body.keys():
        raise HTTPException(status_code=400, detail="nothing to change (catch_questions, inject_notes, agent_scope)")
    if "catch_questions" in body and not isinstance(body["catch_questions"], bool):
        raise HTTPException(status_code=400, detail="catch_questions must be true or false")
    if "agent_scope" in body and body["agent_scope"] not in nav_store.SCOPE_MODES:
        raise HTTPException(status_code=400, detail=f"agent_scope must be one of {nav_store.SCOPE_MODES}")
    try:
        settings = nav_store.save_settings(_store().path, inject_notes=body.get("inject_notes"),
                                           consent=body.get("consent") is True,
                                           agent_scope=body.get("agent_scope"),
                                           scope_consent=body.get("scope_consent") is True,
                                           catch_questions=body.get("catch_questions"))
    except nav_store.StoreError as exc:
        raise _refused(exc) from exc
    return {"settings": settings, "consent_text": nav_store.CONSENT_TEXT, "scope_consent_text": nav_store.SCOPE_CONSENT_TEXT}


@router.delete("/engine/history")
def engine_clear_history():
    try:
        cleared = _store().clear_history()
    except _nav_store().StoreError as exc:
        raise _refused(exc) from exc
    if cleared:
        _changed()
    return {"cleared": cleared}
