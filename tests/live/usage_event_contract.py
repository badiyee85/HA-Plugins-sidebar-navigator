"""Runs the REAL producers of the prompt-cache warmth events and prints what they send.

Used only by tests/live-backend.test.mjs. Since v0.12.1 the plugin reads `cache_warm_until` from
gateway events instead of the `session.usage` RPC (that RPC also refreshes the Nous account). This
script makes the three real producers emit a frame for one session whose cache is warm until a known
deadline, and checks each frame against the real event contract:

- `standalone_tick`: `{"usage": server._get_usage(agent)}`, what the embedded ticker emits mid-turn.
- `canonical_frame`: `usage_frame(usage_stats(agent))`, what a canonical gateway publishes (nested
  `usage` block AND top-level counters).
- `keepalive_cold`: the literal `{"prompt_cache_warm_until": 0.0}` a canonical gateway publishes when
  the cache goes cold (`publish_cold_cache`).

Only the deadline source (`safe_warm_until`) is replaced, so the frames hold a known value; every
shape is built by the gateway's own code.
"""

import json
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.environ["HERMES_AGENT_DIR"])
REPLY = sys.stdout  # the gateway repoints sys.stdout on import; keep ours

import gateway.session_usage as session_usage  # noqa: E402
import tui_gateway.server as server  # noqa: E402
from tui_gateway.contracts.events import SessionUsagePayload  # noqa: E402

WARM_UNTIL = 1_900_000_000.5  # a fixed deadline in epoch seconds

setattr(session_usage, "safe_warm_until", lambda _agent: WARM_UNTIL)
agent = SimpleNamespace(model="test-model", session_input_tokens=10, session_output_tokens=5,
                        session_prompt_tokens=10, session_completion_tokens=5, session_total_tokens=15,
                        session_api_calls=1)

frames = {
    "standalone_tick": {"usage": server._get_usage(agent)},
    "canonical_frame": session_usage.usage_frame(session_usage.usage_stats(agent)),
    "keepalive_cold": {"prompt_cache_warm_until": 0.0},
}

problems = []
for name, payload in frames.items():
    try:
        SessionUsagePayload.model_validate(payload)
    except Exception as exc:  # the frame must be admitted by the real event contract
        problems.append(f"{name}: {exc}")

REPLY.write(json.dumps({"warm_until": WARM_UNTIL, "frames": frames, "contract_problems": problems}, default=str) + "\n")
REPLY.flush()
