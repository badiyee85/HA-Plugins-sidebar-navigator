"""JSON-lines bridge to the REAL standalone gateway (tui_gateway) with REAL turns, for tests/last-turn-live.test.mjs.

Only the model is a stand-in: the small local server of gateway_process.py. Everything is in the throwaway home, dummy
text only. Two clients (`desktop` and `other`) are connected, each with its own transport, as two sockets are.

    {"id": 1, "method": "session.create", "params": {...}}  ->  {"id": 1, "response": {"result": ...} | {"error": ...}}

Methods that are not part of Hermes:
  __other__  {method, params}: the same request from the other client
  __frames__ {client?}: the message.start and message.complete frames that this client got since the last call
The texts "take your time" and "fail now": see gateway_process.scripted.
"""

import json
import os
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True
REPLY = sys.stdout  # the gateway repoints sys.stdout on import; keep ours
HOME = Path(os.environ["HERMES_HOME"])
sys.path[:0] = [str(Path(__file__).resolve().parent), os.environ["HERMES_AGENT_DIR"]]
import gateway_process  # noqa: E402

model = ThreadingHTTPServer(("127.0.0.1", 0), gateway_process.Model)
model.answer = lambda messages, _tools: gateway_process.scripted(messages) or "Fine."
threading.Thread(target=model.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{model.server_port}/v1"
user = HOME / "user"
user.mkdir()
for name in [key for key in os.environ if key.endswith(("_API_KEY", "_TOKEN", "_BASE_URL"))]:
    del os.environ[name]  # no real provider can be reached from here
os.environ.update(HOME=str(user), OPENAI_API_KEY="dummy", OPENAI_BASE_URL=url)
(HOME / "config.yaml").write_text(json.dumps({
    "model": {"provider": "custom", "default": "stand-in", "base_url": url}, "terminal": {"cwd": str(user)},
    "auxiliary": {"title_generation": {"enabled": False}}, "compression": {"enabled": False}}))
(HOME / "models_dev_cache.json").write_text(json.dumps({"offline": {"id": "offline", "env": [], "models": {}}}))

import tui_gateway.server as server  # noqa: E402

lock = threading.Lock()


def reply(rid, response):
    with lock:
        REPLY.write(json.dumps({"id": rid, "response": response}, default=str) + "\n")
        REPLY.flush()


class Peer:
    """One connected client: it keeps the turn frames, and it passes the answers on."""

    def __init__(self):
        self._closed, self.frames = False, []

    def write(self, obj, **_kwargs):
        if obj.get("method") == "event":
            if obj["params"].get("type") in ("message.start", "message.complete"):
                self.frames.append(obj["params"])
        elif "id" in obj and "method" not in obj:
            reply(int(obj["id"]), obj)
        return True

    def close(self):
        self._closed = True


peers = {"desktop": Peer(), "other": Peer()}
for line in sys.stdin:
    if not line.strip():
        continue
    req = json.loads(line)
    rid, method, params, client = req["id"], req["method"], req.get("params", {}), "desktop"
    if method == "__frames__":
        peer = peers[params.get("client", "desktop")]
        found, peer.frames = peer.frames, []
        reply(rid, {"result": found})
        continue
    if method == "__other__":
        method, params, client = params["method"], params.get("params", {}), "other"
    try:
        answer = server.dispatch({"jsonrpc": "2.0", "id": str(rid), "method": method, "params": params}, peers[client])
    except Exception as exc:  # surfaced to the test as a failure, never swallowed
        answer = {"error": {"message": f"bridge exception: {exc!r}"}}
    if answer is not None:
        reply(rid, answer)
os._exit(0)  # a stand-in answer can still be asleep
