"""A read-only view of the decisions that the older Pad plugin keeps.

Pad (``ha-pad``) still owns the engine: it catches and parks questions, records clicks and
writes the history. This module only READS two of Pad's files and never writes anything:

* ``<hermes home>/pad/pad.json``           the open items (notes are skipped)
* ``<hermes home>/pad/pad-history.jsonl``  how each question or approval left the pad, and the
                                           Answer / Approved / Continue clicks (Pad v0.9.0+)

The result is one payload for the desktop half: what waits on the user now, and the trail of
what happened to the rest. A status is only what Pad recorded; nothing is inferred.
"""

from __future__ import annotations

import json
import math
import os
import re
import time
from pathlib import Path
from typing import Any

API_VERSION = 1
KINDS = ("question", "approval")
CLOSE_HOWS = ("settled", "dropped", "timed_out", "capped", "cleared_by_reply", "replaced")
CLICK_KINDS = ("Answer", "Approved", "Continue")
# The limits of the store (nav_store.MAX_TEXT_CHARS and MAX_CHOICE_CHARS). An answer button sends its text
# to the agent, and the trail compares the question text: a shorter limit here changes what the user says.
# The panel shortens on the screen only.
MAX_TEXT = 2000
MAX_CHOICE = 200
MAX_CHOICES = 6
MAX_PAD_BYTES = 5_000_000  # as nav_store.MAX_FILE_BYTES: the engine's store is read here too
HISTORY_TAIL_BYTES = 2_000_000
DEFAULT_LIMIT = 200
MAX_LIMIT = 500

_SESSION_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
_ID_RE = re.compile(r"^[0-9a-f]{4,12}$")
_BAD_JSON = (ValueError, RecursionError)  # a damaged text; one that is nested too deep


def hermes_home() -> Path:
    try:  # inside Hermes: the profile's own home
        from hermes_constants import get_hermes_home

        return Path(get_hermes_home())
    except Exception:
        return Path(os.path.expanduser(os.environ.get("HERMES_HOME") or "~/.hermes"))


def pad_paths(home: Path | str | None = None) -> tuple[Path, Path]:
    base = Path(os.path.expanduser(str(home))) if home else hermes_home()
    return base / "pad" / "pad.json", base / "pad" / "pad-history.jsonl"


def _num(value: Any) -> float | None:
    """A time as a finite float: an answer in JSON cannot carry NaN or an infinity."""
    try:
        number = float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else None
    except OverflowError:  # a whole number with hundreds of digits
        return None
    return number if number is not None and math.isfinite(number) else None


def _text(value: Any, cap: int = MAX_TEXT) -> str:
    """The text with half emojis (lone surrogates, which UTF-8 cannot carry) as U+FFFD."""
    if not isinstance(value, str):
        return ""
    return value[:cap].encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace")


def _ref(item: dict) -> tuple[str | None, int | None]:
    ref = item.get("ref") if isinstance(item.get("ref"), dict) else {}
    session = ref.get("session")
    session = session if isinstance(session, str) and _SESSION_RE.match(session) else None
    row = ref.get("row")
    row = row if isinstance(row, int) and not isinstance(row, bool) and row > 0 else None
    return session, row


def _replied_at(replies: Any) -> float | None:
    """When the user last wrote in the chat of an open question. The words stay in the store until it closes."""
    last = replies[-1] if isinstance(replies, list) and replies else None
    return _num(last.get("t")) if isinstance(last, dict) else None


def clean_item(item: Any) -> dict | None:
    """The fields the panel shows, type-checked. None for notes and malformed items."""
    if not isinstance(item, dict) or item.get("kind") not in KINDS:
        return None
    item_id = item.get("id")
    if not isinstance(item_id, str) or not _ID_RE.match(item_id):
        return None
    raw = item.get("choices")
    choices = [_text(c, MAX_CHOICE) for c in (raw if isinstance(raw, list) else []) if isinstance(c, str) and c.strip()][:MAX_CHOICES]
    pick = _text(item.get("pick"), MAX_CHOICE)
    pick = pick if pick and pick in choices else None
    session, row = _ref(item)
    return {
        "id": item_id,
        "kind": item["kind"],
        "text": _text(item.get("text")),
        "why": _text(item.get("why"), 200) or None,
        "choices": choices,
        "pick": pick,
        "session": session,
        "row": row,
        "auto": bool(item.get("auto")),
        "created": _num(item.get("created")),
        "expires": _num(item.get("expires")),
        "show_after": _num(item.get("show_after")),
        "replied_at": _replied_at(item.get("replies")),
    }


def read_open(pad_path: Path, now: float) -> tuple[list[dict], int]:
    """(open items the user can see now, count still inside Pad's quiet window). Read-only."""
    try:
        if pad_path.stat().st_size > MAX_PAD_BYTES:
            return [], 0
        raw = json.loads(pad_path.read_text(encoding="utf-8"))
    except (OSError, *_BAD_JSON):
        return [], 0
    items = raw.get("items") if isinstance(raw, dict) else None
    visible, quiet = [], 0
    for item in items if isinstance(items, list) else []:
        clean = clean_item(item)
        if clean is None:
            continue
        if clean["expires"] is not None and clean["expires"] <= now:
            continue  # Pad drops it on its next write; do not show a dead item
        if clean["show_after"] is not None and clean["show_after"] > now:
            quiet += 1
            continue
        visible.append(clean)
    # Approvals first (they block work), then newest first.
    visible.sort(key=lambda it: (it["kind"] != "approval", -(it["created"] or 0)))
    return visible, quiet


def read_events(history_path: Path) -> list[dict]:
    """Pad's history lines (oldest first), from the tail of the file. Bad lines are skipped."""
    try:
        with open(history_path, "rb") as fh:
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            fh.seek(max(0, size - HISTORY_TAIL_BYTES))
            data = fh.read()
    except OSError:
        return []
    lines = data.decode("utf-8", errors="replace").split("\n")  # not splitlines: see nav_store.read_history
    if size > HISTORY_TAIL_BYTES and lines:
        lines = lines[1:]  # the first line may be cut in half
    events = []
    for line in lines:
        try:
            event = json.loads(line)
        except _BAD_JSON:
            continue
        if isinstance(event, dict) and _num(event.get("t")) is not None and event.get("event") in ("closed", "click"):
            events.append(event)
    return events


def _click(event: dict) -> dict | None:
    kind, item_id = event.get("kind"), event.get("id")
    if kind not in CLICK_KINDS or not isinstance(item_id, str) or not _ID_RE.match(item_id):
        return None
    session = event.get("session") if isinstance(event.get("session"), str) and _SESSION_RE.match(event["session"]) else None
    return {"kind": kind, "choice": _text(event.get("choice")) or None, "t": _num(event["t"]), "session": session}


def _reply(event: dict) -> dict | None:
    """What the user wrote after the question: ``{"text", "t"}``. ``text`` is None when only the fact is kept."""
    reply = event.get("reply")
    t = _num(reply.get("t")) if isinstance(reply, dict) else None
    return None if t is None else {"text": _text(reply.get("text")) or None, "t": t}


def build_trail(events: list[dict], open_items: list[dict], limit: int) -> list[dict]:
    """One entry per closed question or approval, newest first, with the clicks that led to it.

    Open items get their clicks attached in place (``open_items[i]["clicks"]``). A click is
    matched to the item with the same id that was live at that time: Pad ids are 4 hex and can
    come back, so a click attaches to the next close of that id after it, else to the open item.
    """
    for item in open_items:
        item.setdefault("clicks", [])
    pending: dict[str, list[dict]] = {}
    trail: list[dict] = []
    for event in events:  # oldest first
        if event.get("event") == "click":
            click = _click(event)
            if click:
                pending.setdefault(event["id"], []).append(click)
            continue
        if event.get("how") not in CLOSE_HOWS:
            continue
        item = clean_item(event.get("item"))
        if item is None:
            continue
        clicks = [c for c in pending.pop(item["id"], []) if item["created"] is None or c["t"] >= item["created"]]
        reply = _reply(event)
        trail.append({**item, "how": event["how"], "closed": _num(event["t"]), "clicks": clicks, "reply": reply,
                      "answered": reply is not None and event.get("answered") is True})
    by_id = {item["id"]: item for item in open_items}
    for item_id, clicks in pending.items():
        item = by_id.get(item_id)
        if item is not None:
            item["clicks"].extend(c for c in clicks if item["created"] is None or c["t"] >= item["created"])
    trail.reverse()
    return trail[:limit]


def outcome(entry: dict) -> str:
    """A short, honest label. Only a click, or a reply that the agent marked, is an answer; any other reply is
    shown as a reply."""
    answers = [c for c in entry.get("clicks") or [] if c["kind"] == "Answer"]
    if answers or entry.get("answered"):
        return "answered"
    if any(c["kind"] == "Approved" for c in entry.get("clicks") or []):
        return "approved"
    return {"cleared_by_reply": "replied", "settled": "settled", "dropped": "dismissed",
            "timed_out": "timed_out", "capped": "pushed_out", "replaced": "replaced"}.get(entry.get("how"), "unknown")


def payload(home: Path | str | None = None, now: float | None = None, limit: int = DEFAULT_LIMIT) -> dict:
    now = time.time() if now is None else now
    limit = max(1, min(int(limit), MAX_LIMIT))
    pad_path, history_path = pad_paths(home)
    open_items, quiet = read_open(pad_path, now)
    trail = build_trail(read_events(history_path), open_items, limit)
    for entry in trail:
        entry["outcome"] = outcome(entry)
    sessions: dict[str, int] = {}
    for item in open_items:
        if item["session"]:
            sessions[item["session"]] = sessions.get(item["session"], 0) + 1
    return {
        "api_version": API_VERSION,
        "now": now,
        "pad_found": pad_path.exists(),
        "history_found": history_path.exists(),
        "open": open_items,
        "quiet": quiet,
        "trail": trail,
        "sessions": sessions,
    }
