"""Links from a stored item back to the chat turn it came from (read-only state.db lookups).

Stdlib only, shared by ``navctl.py``, the agent tool and the hooks. Ported from Pad. The
Desktop can only jump to user rows, so every helper returns the row id of the user's
message that opened a turn.
"""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path
from typing import Callable, Iterator, Optional


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


# Hermes starts some turns by itself: a process or a delegated task ended, a heartbeat, a loop or a goal
# goes on. The text of such a turn is stored as a user row and opens with one of these.
_AUTOMATIC_RE = re.compile(
    r"\[(?:IMPORTANT:|ASYNC DELEGATION|Background process |Heartbeat \u2014 recurring instruction"
    r"|/loop wakeup #|Continuing toward your standing goal|Checking the blocker on your paused goal\]"
    # After a restart. The note can hold a "]" (it names tool calls), so it is known by its opening.
    r"|System note: The previous turn was interrupted by (?![\s\S]{0,600}user's NEW message below))")
# The same opening for something the user did: a skill command, or a message in a chat that loads a skill.
_USER_SKILL_RE = re.compile(
    r'\[IMPORTANT: The (?:user has invoked the |user launched this CLI session with the |"[^"]*" skill is auto-loaded)')
_SYSTEM_NOTE_RE = re.compile(r"\[System note:[^\]]*\]\s*")  # Hermes puts it before a message of the user
# Hermes joins a message that waited with a result that came in the meantime, and labels each part. The user did write.
_MIXED_RE = re.compile(r"\[(?:User message|Internal notification, not user input)\]\n")
_NOTICE_END_RE = re.compile(r"\[INTERNAL NOTIFICATION [^\]]*\]\s*$")


def _without_notes(content: str) -> tuple[str, bool]:
    """(the text after the system notes that Hermes put before it, was there a note)."""
    text = content.lstrip()
    noted = False
    while note := _SYSTEM_NOTE_RE.match(text):
        text, noted = text[note.end():], True
    return text, noted


# Hermes and Desktop open everything that they write into a message with a bracket at the start of a line: a note, a
# skill, a file, a voice message, the parts of a batch, a round of a group chat. New kinds come with new versions, so
# no list of them is used: a text with such a line is not kept. The user loses the words of a reply like "[x] yes".
_LABEL_RE = re.compile(r"^[ \t]*(?:\[|\(The user sent )", re.MULTILINE)
# What the /blueprint command sends in the user's name: a template, with no bracket to tell it by.
_BLUEPRINT_RE = re.compile(r"Set up the '.*' automation for me \(automation blueprint ")
_ADDED_AFTER_RE = re.compile(r"\n(?:--- (?:Context Warnings|Attached Context) ---\n|\[Image attached at: )")
# What Hermes writes when the user sends a picture or a file and no words.
_CAPTIONS = ("What do you see in this image?", "What's in this attachment?")
_QUOTE_START, _QUOTE_END = "[Replying to", '"]\n\n'


def typed_words(content: str) -> Optional[str]:
    """What the user typed in a stored user message, without the parts that Hermes adds. None when there is
    nothing, or when the two cannot be told apart: a quoted reply of the agent is never the user's words."""
    text = content.lstrip()
    if text.startswith(_QUOTE_START):
        _quote, _end, text = text.partition(_QUOTE_END)
        if _QUOTE_END in text:
            return None
    text = _ADDED_AFTER_RE.split(text, maxsplit=1)[0].strip()
    if not text or text in _CAPTIONS or _LABEL_RE.search(text) or _BLUEPRINT_RE.match(text):
        return None
    return text


def is_real_user(content: str) -> bool:
    """False for a turn that Hermes started by itself (its text is stored as a user row)."""
    opening = content.lstrip()
    if _MIXED_RE.match(opening):
        return True
    if _AUTOMATIC_RE.match(opening) and not _USER_SKILL_RE.match(opening):
        return False  # before the notes are taken off: one of these openings is a note itself
    text, noted = _without_notes(content)
    if noted and not text:
        return False  # only a note of Hermes, for example after a restart
    if _USER_SKILL_RE.match(text):
        return True
    return not (_AUTOMATIC_RE.match(text) or _NOTICE_END_RE.search(text[-400:]))


def _newest_first(db, session: str, roles: tuple) -> Iterator[tuple]:
    """(row id, role, content) from the newest message back. The ids come first, and each text is read
    only when the caller gets to it: a long chat is hundreds of megabytes, and the answer is near its end."""
    marks = ",".join("?" * len(roles))
    ids = db.execute(f"SELECT id FROM messages WHERE session_id=? AND role IN ({marks}) ORDER BY id DESC",
                     (session, *roles))
    for (row_id,) in ids:
        row = db.execute("SELECT role, content FROM messages WHERE id=?", (row_id,)).fetchone()
        if row and isinstance(row[1], str) and row[1]:
            yield int(row_id), row[0], row[1]


def _look_back(db_path: Path, session: str, roles: tuple, find: Callable) -> Optional[int]:
    """``find(rows)`` over the messages of one chat, newest first; None when state.db cannot be read."""
    if not db_path.exists():
        return None
    try:
        db = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=2)
    except sqlite3.Error:
        return None
    try:
        return find(_newest_first(db, session, roles))
    except sqlite3.Error:
        return None
    finally:
        db.close()


def _turn_start(rows: Iterator[tuple]) -> Optional[int]:
    """The first row, going back, where the user spoke."""
    return next((row_id for row_id, role, content in rows if role == "user" and is_real_user(content)), None)


def question_row(db_path: Path, session: str, quote: Optional[str] = None) -> Optional[int]:
    """The turn where a question was asked.

    With ``quote``: the last assistant reply containing it. Without: the last assistant
    reply with a '?' that the user already replied after (that is what makes it unanswered).
    """
    needle = _norm(quote) if quote else None

    def find(rows):
        replied = False
        for _row_id, role, content in rows:
            if role == "user":
                replied = replied or is_real_user(content)
            elif (replied and "?" in content) if needle is None else (needle in _norm(content)):
                return _turn_start(rows)  # the same iterator: it goes on from this reply
        return None

    return _look_back(db_path, session, ("user", "assistant"), find)


def current_turn_row(db_path: Path, session: str) -> Optional[int]:
    """The turn happening now (used by the hooks while a tool call is running)."""
    return _look_back(db_path, session, ("user",), _turn_start)


def session_title(db_path: Path, session: str) -> Optional[str]:
    if not db_path.exists():
        return None
    try:
        db = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=2)
        try:
            row = db.execute("SELECT title FROM sessions WHERE id=?", (session,)).fetchone()
        finally:
            db.close()
    except sqlite3.Error:
        return None
    title = (row[0] or "").strip() if row else ""
    return " ".join(title.split())[:80] or None


def chat_exists(db_path: Path, session: str) -> Optional[bool]:
    """True when ``state.db`` has a session row with this id, False when it has none, None when the
    chat list cannot be read (no file, not a database). A note is tied to a chat only on True."""
    if not session or not db_path.exists():
        return None
    try:
        db = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=2)
        try:
            row = db.execute("SELECT 1 FROM sessions WHERE id=?", (session,)).fetchone()
        finally:
            db.close()
    except sqlite3.Error:
        return None
    return row is not None


def _is_fork(child: dict, parent: str) -> bool:
    """Is this child of ``parent`` another chat (a branch, a delegated chat, a reset, a tool run) and not its
    continuation? The rule of Hermes: such a child names that parent in one of these marks. A continuation can
    inherit a mark, which then names an older chat. Marks that cannot be read: nobody can tell, so it is a fork."""
    if child.get("source") == "tool":
        return True
    try:
        marks = json.loads(child.get("model_config") or "{}") or {}
        return any(marks.get(mark) == parent for mark in ("_branched_from", "_delegate_from", "_reset_from"))
    except (ValueError, TypeError, AttributeError, RecursionError):
        return True


MAX_LINEAGE = 64  # a compaction chain is short; the cap only stops a damaged loop


def session_lineage(db_path: Path, session: str) -> list:
    """``session`` first, then the chats it continues: when Hermes compacts a chat it starts a child
    session, and the parent row ends with ``end_reason = 'compression'``. An item parked before the
    compaction still names the parent, so it still belongs to this chat. A branch of a chat that was compacted
    later has the same parent row, but it is another chat (``_is_fork``). Read-only; with no readable
    state.db the answer is just ``[session]``."""
    chats = [session]
    if not session or not db_path.exists():
        return chats
    try:
        db = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=2)
    except sqlite3.Error:
        return chats
    try:
        current = session
        for _ in range(MAX_LINEAGE):
            found = db.execute(  # c.*: an older Hermes does not have every column that _is_fork reads
                "SELECT c.parent_session_id, p.end_reason, c.* FROM sessions c "
                "LEFT JOIN sessions p ON p.id = c.parent_session_id WHERE c.id=?", (current,))
            row = found.fetchone()
            if not row or not row[0] or row[1] != "compression" or row[0] in chats:
                break
            if _is_fork(dict(zip([column[0] for column in found.description[2:]], row[2:])), row[0]):
                break
            chats.append(row[0])
            current = row[0]
    except sqlite3.Error:
        pass
    finally:
        db.close()
    return chats
