"""Replays `session.list` parameters through the REAL canonical-wire validators.

Used only by tests/live-backend.test.mjs. argv[1] is a JSON list of parameter objects.
For each one it reports what the wire contract (`canonical_param_problems`) and the real
`list_sessions` handler say. The readers of the two lists are stubbed, so this checks which
requests the canonical gateway ADMITS, not what it returns.
"""

import asyncio
import json
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.environ["HERMES_AGENT_DIR"])

import gateway.session_listing as listing  # noqa: E402
import gateway.session_live_listing as live_listing  # noqa: E402
import gateway.session_picker_fields as picker_fields  # noqa: E402
from gateway import session_controls  # noqa: E402
from persistence.core.errors import AuthorityRefusal  # noqa: E402
from tui_gateway.contracts.registry import CANONICAL_METHODS, canonical_param_problems  # noqa: E402

controls = next(v for v in vars(session_controls).values() if isinstance(v, type) and hasattr(v, "list_sessions"))
listing.stored_picker_sessions = lambda *args, **kwargs: {"sessions": [], "scope": "stored", "next_cursor": None}


async def no_open_chats(*_args):
    return []


live_listing.live_entries = no_open_chats
picker_fields.live_picker_page = lambda *_args, **_kwargs: []
caller = SimpleNamespace(actor=SimpleNamespace(capabilities={"session:read"}), authority=object())

report = []
for params in json.loads(sys.argv[1]):
    refusal = None
    try:
        asyncio.run(controls.list_sessions(caller, None, params))
    except AuthorityRefusal as exc:
        refusal = getattr(exc, "reason", str(exc))
    report.append({
        "params": params,
        "contract_problems": canonical_param_problems(CANONICAL_METHODS["session.list"], params),
        "handler_refusal": refusal,
    })
print(json.dumps(report))
