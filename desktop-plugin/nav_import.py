"""One-way, read-only import of the old Pad store into the Navigator decision store.

Pad's files (``<hermes home>/pad/pad.json`` and ``pad-history.jsonl``, with its rotated
``.1``) are opened read-only and never written, created, moved or locked. What comes across:

* open items (notes, questions, approvals) come in as open, with their timers, links,
  choices and pick; each remembers where it came from (``origin``);
* every closed line and click line of Pad's history comes in as history (the same v1
  schema), so the past questions show as settled in the trail, each with the close
  reason Pad recorded. Nothing past is reopened.

The old store wrote two author names of its own. Only the agent parked questions and approvals
there, so every name on such an item becomes ``agent`` and every other name becomes ``user``.
Idempotent: every imported history line carries a key (a hash of the source line), and
every imported item carries its origin, so a second run adds nothing.
"""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
from typing import Optional

try:
    from . import nav_store
except ImportError:
    import nav_store  # type: ignore[no-redef]

SOURCE = "pad"
PAD_DIR = "pad"
PAD_NAME = "pad.json"
PAD_HISTORY = "pad-history.jsonl"
MAX_PAD_BYTES = 4_000_000
MAX_HISTORY_BYTES = 64 * 1024 * 1024


def pad_dir(home: Optional[os.PathLike | str] = None) -> Path:
    base = Path(home) if home else Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")
    return Path(os.path.expanduser(str(base))) / PAD_DIR


def _read_only_bytes(path: Path, cap: int) -> Optional[bytes]:
    """The file's bytes, opened read-only (``O_RDONLY``, no lock, no create). None if absent."""
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
    except (FileNotFoundError, NotADirectoryError, IsADirectoryError):
        return None
    with os.fdopen(fd, "rb") as fh:
        data = fh.read(cap + 1)
    return None if len(data) > cap else data


def _raw_items(folder: Path) -> list:
    data = _read_only_bytes(folder / PAD_NAME, MAX_PAD_BYTES)
    if data is None:
        return []
    try:
        raw = json.loads(data.decode("utf-8"))
    except nav_store.BAD_JSON:
        return []
    items = raw.get("items") if isinstance(raw, dict) else raw
    return items if isinstance(items, list) else []


def agent_names(folder: Path) -> set:
    """The old store's names for the agent: whoever parked a question or an approval, now or earlier."""
    seen = _raw_items(folder) + [event.get("item") for event in _raw_events(folder)]
    names = {item.get("author") for item in seen
             if isinstance(item, dict) and item.get("kind") in nav_store.HISTORY_KINDS}
    return ({name for name in names if isinstance(name, str)} | {"agent"}) - {"user"}


def _author(item: dict, agents: set) -> dict:
    out = dict(item)
    author = item.get("author")
    out["author"] = "agent" if isinstance(author, str) and author in agents else "user"
    return out


def read_pad_items(folder: Path, agents: set) -> list:
    out = []
    for item in _raw_items(folder):
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            continue
        created = item.get("created")
        mapped = _author(item, agents)
        mapped["origin"] = {"source": SOURCE, "id": item["id"], "created": created}
        out.append(mapped)
    return out


def _key(line: str) -> str:
    return hashlib.sha256(line.encode("utf-8", "backslashreplace")).hexdigest()[:24]


def _raw_events(folder: Path) -> list:
    """Pad's closed and click lines, oldest first (the rotated ``.1`` file first)."""
    events = []
    for name in (PAD_HISTORY + ".1", PAD_HISTORY):
        data = _read_only_bytes(folder / name, MAX_HISTORY_BYTES)
        if data is None:
            continue
        for line in data.decode("utf-8", errors="replace").split("\n"):
            line = line.strip()
            if not line:
                continue
            try:
                event = json.loads(line)
            except nav_store.BAD_JSON:
                continue
            if not isinstance(event, dict) or event.get("event") not in ("closed", "click"):
                continue
            if not nav_store._finite(event.get("t")):
                continue
            if event["event"] == "closed" and event.get("how") not in nav_store.CLOSE_HOWS:
                continue
            if event["event"] == "click" and event.get("kind") not in nav_store.CLICK_KINDS:
                continue
            events.append({**event, "import": {"source": SOURCE, "key": _key(line)}})
    return events


def read_pad_events(folder: Path, agents: set) -> list:
    """The same lines, with the authors mapped."""
    return [{**event, "item": _author(event["item"], agents)} if isinstance(event.get("item"), dict) else event
            for event in _raw_events(folder)]


def import_pad(store: nav_store.DecisionStore, home: Optional[os.PathLike | str] = None,
               folder: Optional[os.PathLike | str] = None) -> dict:
    """Import Pad's open items and history into ``store``. Returns the counts. Pad's files are
    only read. Running it again adds nothing."""
    source = Path(folder) if folder else pad_dir(home)
    if source.resolve() == store.path.parent.resolve():
        raise nav_store.StoreError("the import source is the store's own folder")
    agents = agent_names(source)
    counts = store.import_batch(read_pad_items(source, agents), read_pad_events(source, agents))
    counts["source_found"] = (source / PAD_NAME).exists() or (source / PAD_HISTORY).exists()
    return counts
