"""The row lookups read only what they need (bug hunt L5). Dummy chats in a temporary state.db."""

import sqlite3
import tracemalloc

import pytest

NOTICE = "[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: true\nOutput:\n]"


@pytest.fixture
def chat(home):
    """Write one chat: ``chat([(role, content), ...])`` gives the path of state.db. Row ids start at 1."""
    def write(rows, session="s1"):
        path = home / "state.db"
        with sqlite3.connect(path) as db:
            db.execute("CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT)")
            db.executemany("INSERT INTO messages(session_id, role, content) VALUES(?,?,?)", [(session, r, c) for r, c in rows])
        db.close()
        return path
    return write


@pytest.fixture
def links(plugin_mod):
    return plugin_mod.nav_links


def test_the_hook_does_not_read_a_whole_long_chat(links, chat):
    path = chat([("user" if i % 2 == 0 else "assistant", "x" * 100_000) for i in range(300)])
    tracemalloc.start()
    try:
        assert links.current_turn_row(path, "s1") == 299
        _now, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert peak < 3_000_000, f"{peak} bytes for one row of a 30 MB chat"


def test_current_turn_row_skips_notices_other_chats_and_rows_without_text(links, chat):
    chat([("user", "first"), ("assistant", "ok"), ("user", "second"), ("assistant", "done"), ("user", NOTICE)])
    path = chat([("user", "another chat")], session="s2")
    with sqlite3.connect(path) as db:
        db.execute("INSERT INTO messages(session_id, role, content) VALUES('s1', 'user', NULL)")
        db.execute("INSERT INTO messages(session_id, role, content) VALUES('s1', 'user', '')")
    db.close()
    assert links.current_turn_row(path, "s1") == 3
    assert links.current_turn_row(path, "nobody") is None


def test_question_row_finds_the_asking_turn_as_before(links, chat):
    path = chat([("user", "plan it"), ("assistant", "Shall  I deploy\nit?"), ("user", "later"),
                 ("assistant", "Fine."), ("user", "status"), ("assistant", "Is this the end?")])
    assert links.question_row(path, "s1") == 1, "the last question that the user already wrote after"
    assert links.question_row(path, "s1", "shall i DEPLOY it") == 1
    assert links.question_row(path, "s1", "is this the end") == 5
    assert links.question_row(path, "s1", "never said") is None


def test_a_missing_or_foreign_database_gives_no_row(links, home):
    assert links.current_turn_row(home / "state.db", "s1") is None
    (home / "state.db").write_text("not a database")
    assert links.current_turn_row(home / "state.db", "s1") is None
    assert links.question_row(home / "state.db", "s1") is None
