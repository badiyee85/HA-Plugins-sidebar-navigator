"""The server half as on native Windows, run in its own process by test_engine_lock.py.

There is no fcntl, no os.fchmod, and a folder cannot be opened. ``msvcrt.locking`` is a stand-in with
the rules of the real one: it locks bytes from the file position, and it fails with EACCES when they are held."""

import errno
import os
import sys
import threading
import types
from pathlib import Path

import fcntl as real

plugin, home = Path(sys.argv[1]), Path(sys.argv[2])
calls = []
fake = types.ModuleType("msvcrt")
fake.LK_NBLCK, fake.LK_UNLCK = 2, 0


def locking(fd, mode, count):
    assert os.lseek(fd, 0, os.SEEK_CUR) == 0 and count == 1, "always the same byte"
    calls.append(mode)
    try:
        real.flock(fd, real.LOCK_UN if mode == fake.LK_UNLCK else real.LOCK_EX | real.LOCK_NB)
    except OSError as exc:
        raise OSError(errno.EACCES, "Permission denied") from exc


fake.locking = locking
sys.modules["fcntl"] = None  # `import fcntl` fails, as on Windows
sys.modules["msvcrt"] = fake
del os.fchmod
open_file = os.open


def no_folders(path, flags, *args, **kwargs):
    if os.path.isdir(path):
        raise PermissionError(errno.EACCES, "Permission denied", str(path))
    return open_file(path, flags, *args, **kwargs)


os.open = no_folders
sys.path.insert(0, str(plugin))
import nav_engine  # noqa: E402
import nav_store  # noqa: E402

path = nav_store.default_store_path(home)


def add(name):
    for i in range(10):
        nav_store.DecisionStore(path).add(f"{name}{i}?", author="agent", kind="question")


threads = [threading.Thread(target=add, args=(name,)) for name in "abcd"]
[t.start() for t in threads]
[t.join() for t in threads]
store = nav_store.DecisionStore(path, lock_timeout=0.1)
assert len(store.list()) == 40, "the lock keeps every writer's item"
assert {fake.LK_NBLCK, fake.LK_UNLCK} == set(calls)
with nav_store.store_lock(path):
    try:
        store.list()
        raise SystemExit("a held lock was taken twice")
    except nav_store.StoreBusy:
        pass
store.delete(store.list()[0]["id"])
assert len(nav_store.read_history(store.history_path)) == 1 and store.clear_history() is True
nav_store.save_settings(path, catch_questions=True)
nav_engine.catch_questions(session_id="s1", assistant_response="Shall I go on with it?", platform="desktop", user_message="hi")
assert len(store.list(include_waiting=True)) == 40

import importlib.util  # noqa: E402

spec = importlib.util.spec_from_file_location("nav_api", plugin / "dashboard" / "plugin_api.py")
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)
assert len(api.engine_items()["items"]) == 39 and api.engine_add_item({"text": "a note"})["item"]["kind"] == "note"
print("works without fcntl")
