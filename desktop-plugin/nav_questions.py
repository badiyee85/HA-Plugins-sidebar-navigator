"""Find the questions an agent left at the end of a reply (stdlib only). Ported from Pad.

Used by the turn-end hook: when a chat stops on the agent's question and the user never
comes back to it, the question must not be lost. This only reads the reply's text; whether
a question is still open is decided later (the user replying in that chat clears it).
"""

from __future__ import annotations

import re

MAX_QUESTIONS = 5        # per reply; the last ones are kept (closing questions matter most)
MAX_QUESTION_CHARS = 400
MIN_QUESTION_CHARS = 12

_FENCE_RE = re.compile(r"^\s*(```|~~~)")
_BULLET_RE = re.compile(r"^\s*(?:[-*+•]|\d{1,2}[.)]|\([a-z0-9]\))\s+")
_MARKUP_RE = re.compile(r"(\*\*|__|`)")
# After the last '?', only closing markup or a short aside may follow:
# "**Q35: How are the maps built?** (still the biggest open item)".
_TAIL_RE = re.compile(r"^[\s*_`'\"”’)\]]*(?:\([^()]{0,80}\))?[\s.]*$")
_SENTENCE_END_RE = re.compile(r"(?<=[.!?:])\s+(?=[A-Z*(\"'])")


def _clean(line: str) -> str:
    line = _BULLET_RE.sub("", line, count=1)
    line = _MARKUP_RE.sub("", line)
    return " ".join(line.split())


def _clip(question: str) -> str:
    """Keep long lines readable: drop leading sentences until it fits."""
    if len(question) <= MAX_QUESTION_CHARS:
        return question
    parts = _SENTENCE_END_RE.split(question)
    while len(parts) > 1 and len(" ".join(parts)) > MAX_QUESTION_CHARS:
        parts.pop(0)
    text = " ".join(parts)
    return text if len(text) <= MAX_QUESTION_CHARS else "…" + text[-(MAX_QUESTION_CHARS - 1):]


def extract_questions(reply: str, limit: int = MAX_QUESTIONS) -> list[str]:
    """Question lines in ``reply``, oldest first, at most ``limit`` (the last ones).

    A question line ends with '?' (closing markup or a short aside after it is fine).
    Code blocks, quotes, headings and table rows are never questions.
    """
    if not isinstance(reply, str) or "?" not in reply:
        return []
    found: list[str] = []
    in_code = False
    for raw in reply.splitlines():
        if _FENCE_RE.match(raw):
            in_code = not in_code
            continue
        stripped = raw.strip()
        if in_code or not stripped or stripped[0] in ">#|":
            continue
        cut = stripped.rfind("?")
        if cut < 0 or not _TAIL_RE.match(stripped[cut + 1:]):
            continue
        question = _clean(stripped[: cut + 1])
        if len(question) < MIN_QUESTION_CHARS:
            continue
        question = _clip(question)
        if question not in found:
            found.append(question)
    return found[-limit:] if limit > 0 else []


def _words(text: str) -> set:
    return set(re.findall(r"\w+", text.lower()))


def same_question(a: str, b: str) -> bool:
    """True when ``b`` is a parked copy of ``a`` or the other way round: each word of the shorter text is
    in the longer one, and it is not much shorter. One different word is a different question ("Deploy
    to staging?" and "Deploy to production?"): to keep a copy too many is better than to lose one."""
    small, big = sorted((_words(a), _words(b)), key=len)
    return bool(small) and small <= big and 2 * len(small) >= len(big)
