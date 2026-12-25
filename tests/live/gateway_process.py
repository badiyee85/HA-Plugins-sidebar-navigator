"""A real Hermes gateway process in a throwaway home, for the live tests. Only the model is a stand-in: a small
local server that this file starts. Dummy text only; nothing leaves the machine.

The process gets its own HOME, so it never sees the Hermes home of the user."""

import asyncio
import json
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SOURCE = Path(os.environ.get("HERMES_AGENT_DIR", Path.home() / ".hermes" / "hermes-agent"))


class ModelRefuses(Exception):
    """The stand-in model answers this request with an error."""


def scripted(messages):
    """For the tests of how a turn ends: the last message of the user "fail now" is refused, and "take your time"
    needs 15 seconds. Any other text: None."""
    text = next((str(m.get("content")) for m in reversed(messages) if m.get("role") == "user"), "")
    if "fail now" in text:
        raise ModelRefuses
    if "take your time" in text:
        time.sleep(15)
        return "Slow, but fine."
    return None


class Model(BaseHTTPRequestHandler):
    """Answers each request with ``server.answer(messages)``: a text, or (tool name, arguments)."""

    def log_message(self, *_args):
        pass

    def do_GET(self):
        self._send("application/json", json.dumps({"object": "list", "data": [{"id": "stand-in", "object": "model"}]}))

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        try:
            step = self.server.answer(body.get("messages") or [], bool(body.get("tools")))
        except ModelRefuses:
            self._send("application/json", json.dumps({"error": {"message": "Dummy refusal", "type": "invalid_request_error"}}), 400)
            return
        call = not isinstance(step, str)
        message = {"role": "assistant", "content": None if call else step}
        if call:
            message["tool_calls"] = [{"index": 0, "id": f"call_{os.urandom(4).hex()}", "type": "function",
                                      "function": {"name": step[0], "arguments": json.dumps(step[1])}}]
        finish = "tool_calls" if call else "stop"
        base = {"id": "x", "created": 1, "model": "stand-in"}
        usage = {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
        if body.get("stream"):
            chunks = [{**base, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": message, "finish_reason": None}]},
                      {**base, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": {}, "finish_reason": finish}], "usage": usage}]
            self._send("text/event-stream", "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n")
        else:
            self._send("application/json", json.dumps({**base, "object": "chat.completion", "usage": usage,
                                                       "choices": [{"index": 0, "message": message, "finish_reason": finish}]}))

    def _send(self, kind, text, status=200):
        data = text.encode()
        try:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass


def control(home, verb, params=None):
    """One request on the private socket of the gateway."""
    pointer = home / "gateway.sock.path"
    path = pointer.read_text(encoding="utf-8").strip() if pointer.exists() else str(home / "gateway.sock")
    with socket.socket(socket.AF_UNIX) as peer:
        peer.settimeout(5)
        peer.connect(path)
        peer.sendall(json.dumps({"protocol": 1, "id": 1, "verb": verb, "params": params or {}}).encode() + b"\n")
        with peer.makefile("rb") as stream:
            reply = json.loads(stream.readline())
    if not reply.get("ok"):
        raise RuntimeError(f"{verb}: {reply}")
    return reply["result"]


def seed(home, sessions):
    """Old chats, written to state.db as an older Hermes left them. Each: {id, at (seconds before now), source?, messages?,
    title?, cwd?, archived?, parent?, compressed?}."""
    from hermes_state import SessionDB
    db, now = SessionDB(db_path=home / "state.db"), time.time()
    for s in sessions:
        extra = {key: s[key] for key in ("cwd",) if s.get(key)}
        if s.get("parent"):
            extra["parent_session_id"] = s["parent"]
        db.create_session(s["id"], s.get("source", "cli"), model="stand-in", **extra)
        for i in range(s.get("messages", 2)):
            db.append_message(s["id"], "user" if i % 2 == 0 else "assistant", f"message {i} of {s['id']}")
        if s.get("title"):
            db.set_session_title(s["id"], s["title"])
    db.close()
    with sqlite3.connect(home / "state.db", timeout=20) as conn:
        for s in sessions:
            at = now - s["at"]
            conn.execute("UPDATE sessions SET started_at=?, last_activity_at=?, archived=? WHERE id=?",
                         (at, at, int(bool(s.get("archived"))), s["id"]))
            conn.execute("UPDATE messages SET timestamp=? WHERE session_id=?", (at, s["id"]))
            if s.get("compressed"):
                conn.execute("UPDATE sessions SET end_reason='compression', ended_at=? WHERE id=?", (at, s["id"]))
    conn.close()
    return {"seeded": len(sessions)}


class Refused(RuntimeError):
    """The gateway answered a request with an error; ``error`` is that answer."""

    def __init__(self, method, error):
        super().__init__(f"{method}: {error}")
        self.error = error


class Client:
    """One connection of a client, as Desktop, the TUI or the command line opens it."""

    def __init__(self, ws):
        self.ws, self._next, self._waiting = ws, 0, {}
        self.frames = []  # what this client heard: the start and the end of each turn, and session.info
        self._reader = asyncio.create_task(self._read())

    async def _read(self):
        async for raw in self.ws:
            frame = json.loads(raw)
            if frame.get("method") == "event" and frame["params"].get("type") in ("message.start", "message.complete", "session.info"):
                self.frames.append(frame["params"])
            waiter = self._waiting.pop(frame.get("id"), None)
            if waiter and not waiter.done():
                waiter.set_result(frame)

    async def call(self, method, **params):
        self._next += 1
        waiter = self._waiting[self._next] = asyncio.get_running_loop().create_future()
        await self.ws.send(json.dumps({"jsonrpc": "2.0", "id": self._next, "method": method, "params": params}))
        reply = await asyncio.wait_for(waiter, 60)
        if "error" in reply:
            raise Refused(method, reply["error"])
        return reply["result"]


class Gateway:
    def __init__(self, home, start):
        self.home, self._start = home, start
        self.process, self.identity = start()

    def stop(self):
        self.process.terminate()
        try:
            return self.process.wait(timeout=60)
        except subprocess.TimeoutExpired:
            self.process.kill()
            return self.process.wait(timeout=10)

    def restart(self):
        """The same home, a new process, as after an update. Every client must connect again."""
        self.stop()
        self.process, self.identity = self._start()

    async def connect(self, label=None):
        from websockets.asyncio.client import connect
        grant = control(self.home, "session-ticket", {"profile_id": str(self.home), "instance_id": self.identity["instance_id"],
                                                      "purpose": "interactive"})
        ws = await connect(self.identity["api_origin"].replace("http:", "ws:") + "/api/ws", max_queue=None,
                           subprotocols=["hermes-gateway-v1", "hermes-gateway-ticket." + grant["ticket"]])
        client = Client(ws)
        if label:
            await client.call("client.capabilities", client=label)
        return client


@contextmanager
def gateway(answer, config, plugins, prepare=lambda home: None):
    """Yield a running ``Gateway``. ``plugins``: {name: folder}. ``prepare`` gets the home before the start. The home
    is removed at the end."""
    work = Path(tempfile.mkdtemp(prefix="nav-gw-", dir=os.environ.get("TMPDIR")))
    home, user = work / "state", work / "user"
    home.mkdir(mode=0o700)
    user.mkdir()
    model = ThreadingHTTPServer(("127.0.0.1", 0), Model)
    model.answer = answer
    threading.Thread(target=model.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{model.server_port}/v1"
    (home / "plugins").mkdir()
    for name, folder in plugins.items():
        (home / "plugins" / name).symlink_to(folder)
    (home / "config.yaml").write_text(json.dumps({
        "gateway": {"multiplex_profiles": False}, "model": {"provider": "custom", "default": "stand-in", "base_url": url},
        "auxiliary": {"title_generation": {"enabled": False}}, "terminal": {"cwd": str(user)},
        "compression": {"enabled": False}, **config}))
    # A fresh list of models on the disk, so the first chat does not ask the network for one.
    (home / "models_dev_cache.json").write_text(json.dumps({"offline": {"id": "offline", "env": [], "models": {}}}))
    prepare(home)
    env = {key: os.environ[key] for key in ("PATH", "LANG", "TZ") if key in os.environ}
    env.update(HOME=str(user), HERMES_HOME=str(home), PYTHONPATH=str(SOURCE), OPENAI_API_KEY="dummy", OPENAI_BASE_URL=url,
               HERMES_DISABLE_LAZY_INSTALLS="1", PYTHONUNBUFFERED="1", PYTHONDONTWRITEBYTECODE="1")
    log = work / "gateway.log"
    processes = []

    def start():
        with log.open("w") as out:
            process = subprocess.Popen([sys.executable, "-m", "gateway.run"], cwd=SOURCE, env=env, stdin=subprocess.DEVNULL,
                                       stdout=out, stderr=subprocess.STDOUT)
        processes.append(process)
        identity, end = {}, time.monotonic() + 120
        while identity.get("state") != "ready":
            if process.poll() is not None or time.monotonic() > end:
                raise RuntimeError(f"the gateway did not start: {log.read_text(errors='replace')[-2000:]}")
            time.sleep(0.1)
            try:
                identity = control(home, "identify")
            except (OSError, ValueError, RuntimeError):
                pass
        return process, identity

    try:
        yield Gateway(home, start)
    finally:
        for process in processes:
            process.terminate()
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)
        model.shutdown()
        shutil.rmtree(work, ignore_errors=True)
