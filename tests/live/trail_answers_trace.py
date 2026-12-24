"""The trail keeps the user's answer: a trace through real Hermes turns.

A real agent (``run_agent.AIAgent``) with this plugin loaded by Hermes' own plugin manager, the real session
store and Hermes' own secret check, in a throwaway home. Only the model is a stand-in: a small local server
that plays a script and records what Hermes sends to it. Dummy text only; nothing leaves the machine.

    HERMES_AGENT_DIR=<checkout> <hermes python> tests/live/trail_answers_trace.py [in_process | host]

Prints PASS or FAIL lines. The exit code is 0 only when every check passes.
"""

import json
import os
import re
import shutil
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True
REPLY = sys.stdout  # Hermes takes sys.stdout for itself, so keep ours
PLUGIN = Path(__file__).resolve().parents[2] / "desktop-plugin"
SOURCE = Path(os.environ.get("HERMES_AGENT_DIR", Path.home() / ".hermes" / "hermes-agent"))
home = Path(tempfile.mkdtemp(prefix="nav-trail-live-", dir=os.environ.get("TMPDIR")))
(home / "plugins").mkdir()
(home / "plugins" / "ha-sidebar-navigator").symlink_to(PLUGIN)
MODE = sys.argv[1] if len(sys.argv) > 1 else "in_process"  # plugins.isolation: where Hermes runs the plugin
(home / "config.yaml").write_text(f"plugins:\n  enabled:\n    - ha-sidebar-navigator\n  isolation: {MODE}\n"
                                  "compression:\n  enabled: false\n")
for name in [n for n in os.environ if n.startswith("HERMES_") and n != "HERMES_AGENT_DIR"]:
    del os.environ[name]
os.environ.update(HERMES_HOME=str(home), HERMES_DISABLE_LAZY_INSTALLS="1")
sys.path[:0] = [str(SOURCE), str(PLUGIN)]
import hermes_bootstrap  # noqa: E402,F401  -- the first import of every Hermes entry point

SENT = []  # the request bodies, oldest first
SCRIPT = []  # what the stand-in answers next: a text, or the arguments of one call of the park tool


class Model(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_GET(self):
        self._send(200, "application/json", json.dumps({"object": "list", "data": [{"id": "stand-in", "object": "model"}]}))

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if not body.get("tools"):  # a side call of Hermes, for example for a title
            step = "Demo chat"
        else:
            SENT.append(body)
            step = SCRIPT.pop(0) if SCRIPT else "Nothing more."
        message = {"role": "assistant", "content": step} if isinstance(step, str) else {
            "role": "assistant", "content": None, "tool_calls": [{"index": 0, "id": f"call_{len(SENT)}", "type": "function", "function": {
                "name": "navigator_decision", "arguments": json.dumps(step)}}]}
        finish = "stop" if isinstance(step, str) else "tool_calls"
        base = {"id": "x", "created": 1, "model": "stand-in"}
        usage = {"prompt_tokens": 1, "completion_tokens": 1, "total_tokens": 2}
        if body.get("stream"):
            chunks = [{**base, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": message, "finish_reason": None}]},
                      {**base, "object": "chat.completion.chunk", "choices": [{"index": 0, "delta": {}, "finish_reason": finish}], "usage": usage}]
            self._send(200, "text/event-stream", "".join(f"data: {json.dumps(c)}\n\n" for c in chunks) + "data: [DONE]\n\n")
        else:
            self._send(200, "application/json", json.dumps(
                {**base, "object": "chat.completion", "choices": [{"index": 0, "message": message, "finish_reason": finish}], "usage": usage}))

    def _send(self, status, kind, text):
        data = text.encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


server = ThreadingHTTPServer(("127.0.0.1", 0), Model)
threading.Thread(target=server.serve_forever, daemon=True).start()

import nav_decisions  # noqa: E402
import nav_store  # noqa: E402
from gateway.session_surface import surface_turn_scope  # noqa: E402
from hermes_cli import plugins  # noqa: E402
from hermes_state import SessionDB  # noqa: E402
from run_agent import AIAgent  # noqa: E402

path = nav_store.default_store_path(home)
nav_store.save_settings(path, catch_questions=True)
plugins.discover_plugins(force=True)
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{str(detail)[:300]}]" if detail and not ok else ""),
          file=REPLY if ok else sys.__stderr__, flush=True)


db = SessionDB()
agent = AIAgent(base_url=f"http://127.0.0.1:{server.server_port}/v1", api_key="dummy", provider="custom", model="stand-in",
                api_mode="chat_completions", session_db=db, session_id="chat-1", platform="desktop", quiet_mode=True,
                enabled_toolsets=["navigator"], skip_context_files=True, skip_memory=True, skip_background_review=True)
history = []


DESKTOP = {"client": {"name": "hermes-desktop", "version": "2.1.0", "kind": "desktop"}}  # the stamp of the gateway


def turn(message, *script, stamp=DESKTOP):
    """One real turn. Returns the text of the user message as the model got it."""
    global history
    SCRIPT[:] = script
    first = len(SENT)
    with surface_turn_scope(stamp):
        history = agent.run_conversation(message, conversation_history=history)["messages"]
    got = [m["content"] for m in SENT[first]["messages"] if m["role"] == "user"][-1]
    return got if isinstance(got, str) else json.dumps(got, ensure_ascii=False)


def view():
    history_file = nav_store.history_path(path)
    open_items, _quiet = nav_decisions.read_open(path, 0)
    trail = nav_decisions.build_trail(nav_decisions.read_events(history_file), open_items, 50)
    return open_items, [{**entry, "outcome": nav_decisions.outcome(entry)} for entry in trail]


def files():
    return "".join(f.read_text(errors="replace") for f in path.parent.iterdir() if f.is_file())


ANSWER = "the A4 one, on thick paper"
turn("Prepare the poster.", {"action": "park", "text": "Which sheet do we print?", "pick": "A3"},
     {"action": "park", "text": "Which room?"}, "Two questions wait for you in Decisions.")
open_items, _trail = view()
check("the agent parked two questions in this chat", [it["session"] for it in open_items] == ["chat-1"] * 2, open_items)
sheet = next(it["id"] for it in open_items if "sheet" in it["text"])
room = next(it["id"] for it in open_items if "room" in it["text"])

got = turn(ANSWER, "I will print it.")
check("the model gets the note, with the number of the message", f"[{sheet}] reply 1: " in got and f"[{room}] reply 1: " in got, got)
open_items, trail = view()
check("a reply alone closes nothing, and both cards know of it", len(open_items) == 2 and all(it["replied_at"] for it in open_items) and not trail)

got = turn("and fix the title too", {"action": "settle", "id": sheet, "answered_by": 1}, "Done.")
check("the next message has the next number", f"[{sheet}] reply 2: " in got, got)
open_items, trail = view()
stored = [row["content"] for row in db.get_messages("chat-1") if row["role"] == "user"]
KEPT = ANSWER if MODE == "in_process" else None  # in a plugin host process the surface cannot be read: no words
check("the trail shows the words of the stored user message", trail and trail[0]["outcome"] == "answered"
      and trail[0]["reply"].get("text") == KEPT and ANSWER in stored, (trail, stored))

turn("never mind the room", {"action": "settle", "id": room, "answered_by": 9}, {"action": "settle", "id": room}, "Closed.")
refused = [m["content"] for m in SENT[-2]["messages"] if m["role"] == "tool"][-1]
open_items, trail = view()
check("a number that does not exist is refused by the real tool", "without answered_by" in refused, refused)
check("without a mark the trail shows only the next message", not open_items and trail[0]["outcome"] == "settled"
      and trail[0]["reply"].get("text") == KEPT and trail[0]["answered"] is False, trail[:1])

secret = "sk-" + "proj-" + "Dummy0Dummy1Dummy2Dummy3Dummy4Dummy5"
turn("Go on.", {"action": "park", "text": "Which key?"}, "One question waits.")
got = turn(f"use {secret} for the demo", "Fine.")
check("a reply with a key is known but not stored (Hermes' own check)", "reply 1" in got and secret not in files()
      and "for the demo" not in files() and view()[0][0]["replied_at"], re.sub(r"sk-\S+", "sk-***", files()[-400:]))

got = turn("Agent B says: take the blue one", "Fine.", stamp=None)
check("a turn that no client sent is known but its words are not stored", "reply 2" in got and "Agent B" not in files(), got)

nav_store.save_settings(path, catch_questions=False)
got = turn("a message while catching is off", "Fine.")
check("with catching off there is no note and no word is stored", "Navigator decisions" not in got
      and "while catching is off" not in files(), got)

print(f"{sum(results)}/{len(results)} passed", file=REPLY, flush=True)
server.shutdown()
shutil.rmtree(home, ignore_errors=True)
os._exit(0 if results and all(results) else 1)
