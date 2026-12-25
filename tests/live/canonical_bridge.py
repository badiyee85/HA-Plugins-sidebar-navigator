"""JSON-lines bridge to a REAL shared (canonical) gateway process, for tests/live-backend.test.mjs.

gateway_process.py starts the gateway in a throwaway home with a stand-in model. This file connects to it as Desktop
does and answers one JSON request for each stdin line (in parallel, as the socket does):

    {"id": 1, "method": "session.list", "params": {...}}  ->  {"id": 1, "response": {"result": ...} | {"error": ...}}

Methods that are not part of Hermes:
  __http__  {path}: GET on the web app of the same gateway, with the one-use ticket that a local Desktop gets
  __seed__  {sessions: [{id, source?, messages?, title?, at, cwd?, archived?, parent?, compressed?}]}: old chats, written
            to state.db as an older Hermes left them (`at`: seconds before now)
  __chat__  {text, turns?}: a new chat with that many finished turns; it stays open -> {id}
  __turn__  {session_id, text}: one more turn, to its end
  __start__ {session_id, text}: sends a message and does not wait. The text "delete the dummy" makes the stand-in model
            ask for a dangerous dummy command (it deletes the folder navigator-dummy in the throwaway home)
            "start a helper" makes it start one background subagent, which needs about 6 seconds
  __dummy__ {make?}: makes that folder, or tells if it is there -> {there}
  __close__ {session_id}: the last window leaves the chat, and it is closed
  __other__ {method, params}: a request from a second client, on its own connection
  __frames__ {client?, info?}: the message.start and message.complete frames (`info`: the session.info frames) that the
            client `desktop` or `other` got since the last call. The texts "take your time" and "fail now": see gateway_process.scripted
  __restart__ {}: a new gateway process in the same home; both clients connect again
  __shutdown__ {}: asks the gateway process to stop, as a service manager does, and waits for its end
  __rows__  {}: what state.db holds of each chat: {id: {end_reason, archived, title, cwd, messages, parent}}
Dummy text only.
"""

import asyncio
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), os.environ["HERMES_AGENT_DIR"]]
import gateway_process  # noqa: E402

REPLY = sys.stdout
PLUGIN = "ha-sidebar-navigator"
WITH_PLUGIN = "--no-server-half" not in sys.argv


def rows(home):
    with sqlite3.connect(home / "state.db", timeout=20) as conn:
        found = conn.execute("SELECT id, end_reason, archived, title, cwd, message_count, parent_session_id FROM sessions").fetchall()
    conn.close()
    return {r[0]: dict(zip(("end_reason", "archived", "title", "cwd", "messages", "parent"), r[1:])) for r in found}


def http(gw, path):
    grant = gateway_process.control(gw.home, "session-ticket", {
        "profile_id": str(gw.home), "instance_id": gw.identity["instance_id"], "purpose": "native-http"})
    request = urllib.request.Request(gw.identity["api_origin"] + path, headers={"X-Hermes-Gateway-Ticket": grant["ticket"]})
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return json.loads(answer.read())
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code}: {exc.read()[:300]!r}") from exc


async def serve(gw):
    async def connect():
        return (await gw.connect({"name": "hermes-desktop", "version": "2.1.0", "kind": "desktop"}),
                await gw.connect({"name": "hermes-cli", "version": "2.1.0", "kind": "cli"}))

    desktop, other = await connect()
    sent = 0

    async def turn(sid, text):
        nonlocal sent
        sent += 1
        before = rows(gw.home)
        await desktop.call("prompt.submit", session_id=sid, submission_id=f"s-{sent}", text=text, surface="desktop")
        end = time.monotonic() + 90
        while time.monotonic() < end:
            state = next((r["status"] for r in (await desktop.call("session.active_list"))["sessions"] if r["id"] == sid), None)
            now = rows(gw.home)
            if state == "idle" and sum(r["messages"] for r in now.values()) >= sum(r["messages"] for r in before.values()) + 2:
                return {}
            await asyncio.sleep(0.05)
        raise RuntimeError("the turn did not end")

    async def answer(method, params):
        nonlocal desktop, other
        if method == "__http__":
            return await asyncio.to_thread(http, gw, params["path"])
        if method == "__seed__":
            return await asyncio.to_thread(gateway_process.seed, gw.home, params["sessions"])
        if method == "__rows__":
            return rows(gw.home)
        if method == "__turn__":
            return await turn(params["session_id"], params["text"])
        if method == "__start__":
            nonlocal sent
            sent += 1
            return await desktop.call("prompt.submit", session_id=params["session_id"], submission_id=f"s-{sent}",
                                      text=params["text"], surface="desktop")
        if method == "__other__":
            return await other.call(params["method"], **params.get("params", {}))
        if method == "__frames__":
            client = other if params.get("client") == "other" else desktop
            info = bool(params.get("info"))
            found = [f for f in client.frames if (f["type"] == "session.info") == info]
            client.frames = [f for f in client.frames if (f["type"] == "session.info") != info]
            return found
        if method == "__restart__":
            for client in (desktop, other):
                await client.ws.close()
            await asyncio.to_thread(gw.restart)
            desktop, other = await connect()
            return {}
        if method == "__shutdown__":
            return {"code": await asyncio.to_thread(gw.stop)}
        if method == "__dummy__":
            if params.get("make"):
                (gw.home / DUMMY).mkdir(exist_ok=True)
            return {"there": (gw.home / DUMMY).exists()}
        if method == "__chat__":
            made = await desktop.call("session.create", request_id=os.urandom(6).hex(), source="gui", cwd=str(gw.home))
            for i in range(params.get("turns", 1)):
                await turn(made["session_id"], f"{params['text']} {i}")
            return {"id": made["session_id"]}
        if method == "__close__":
            sid = params["session_id"]
            held = (await desktop.call("session.resume", session_id=sid))["subscription_id"]
            return await desktop.call("session.detach", session_id=sid, subscription_id=held, end_reason="tui_close")
        return await desktop.call(method, **params)

    async def handle(req):
        try:
            response = {"result": await answer(req["method"], req.get("params", {}))}
        except gateway_process.Refused as exc:
            response = {"error": exc.error}
        except Exception as exc:  # surfaced to the test as a failure, never swallowed
            response = {"error": {"message": f"bridge exception: {exc!r}"}}
        REPLY.write(json.dumps({"id": req["id"], "response": response}, default=str) + "\n")
        REPLY.flush()

    tasks = set()
    while line := await asyncio.to_thread(sys.stdin.readline):
        if line.strip():
            task = asyncio.create_task(handle(json.loads(line)))
            tasks.add(task)
            task.add_done_callback(tasks.discard)


DUMMY = "navigator-dummy"


def model(messages, tools):
    """"Fine.", but a dangerous dummy command when the last message of the user asks for it."""
    last = messages[-1] if messages else {}
    if step := gateway_process.scripted(messages):
        return step
    if tools and last.get("role") == "user" and "delete the dummy" in str(last.get("content")):
        return "terminal", {"command": f"rm -rf {gateway_home['path'] / DUMMY}"}
    if last.get("role") == "user" and HELPER_GOAL in str(last.get("content")) and not helper_ran:
        helper_ran.append(True)
        time.sleep(6)
    elif tools and last.get("role") == "user" and "start a helper" in str(last.get("content")):
        return "delegate_task", {"goal": HELPER_GOAL}
    return "Fine."


HELPER_GOAL = "count the dummy files"
helper_ran = []
gateway_home = {}
folder = HERE.parents[1] / "desktop-plugin"
with gateway_process.gateway(model,
                             {"plugins": {"enabled": [PLUGIN] if WITH_PLUGIN else []}, "approvals": {"mode": "manual"},
                              # A compaction starts a new segment here (the older way, still a setting): one chat, two ids.
                              "compression": {"enabled": False, "in_place": False}},
                             {PLUGIN: folder} if WITH_PLUGIN else {}) as running:
    gateway_home["path"] = running.home
    asyncio.run(serve(running))
