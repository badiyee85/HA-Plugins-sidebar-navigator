"""Which turns give the trail the words of the user? A trace through a REAL gateway process.

Real clients on the real socket (Desktop with its name, the TUI and the command line with none), and the turns that
Hermes and other programs start: a background process, a plugin, a goal, a hidden prompt, and a batch of a typed message
with a result. In each case one question is open in the chat. Dummy text only.

    HERMES_AGENT_DIR=<checkout> <hermes python> tests/live/trail_gateway_trace.py [in_process | host]

Prints PASS or FAIL lines. The exit code is 0 only when every check passes.
"""

import asyncio
import json
import os
import sqlite3
import sys
import tempfile
import time
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
PLUGIN = HERE.parents[1] / "desktop-plugin"
sys.path[:0] = [str(HERE), str(PLUGIN)]
import gateway_process  # noqa: E402
import nav_decisions  # noqa: E402
import nav_store  # noqa: E402

MODE = sys.argv[1] if len(sys.argv) > 1 else "in_process"  # plugins.isolation: where Hermes runs the plugins
DESKTOP = {"name": "hermes-desktop", "version": "2.1.0", "kind": "desktop"}
INJECTED = "Injected by a plugin: use A3"
# A second plugin in the throwaway home: it records what the documented calls say in each turn, and injects a message.
FACTS = '''
import json, os
OUT = os.path.join(os.environ["HERMES_HOME"], "facts.jsonl")
def register(ctx):
    def before(session_id="", user_message=None, conversation_history=None, **_kw):
        row = conversation_history[-1] if conversation_history else {}
        with open(OUT, "a") as fh:
            fh.write(json.dumps({"chat": session_id, "text": str(user_message), "client": ctx.turn_client(),
                                 "origin": ctx.turn_origin(), "kind": row.get("display_kind")}) + "\\n")
        if user_message == "INJECT":
            ctx.inject_message(%r)
    ctx.register_hook("pre_llm_call", before)
''' % INJECTED
results = []


def words(text):
    """The words that must be kept. In a plugin host process the surface of a turn cannot be read, so none are."""
    return text if MODE == "in_process" else None


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + (f"  [{str(detail)[:600]}]" if detail and not ok else ""), flush=True)


def answer(messages, tools):
    last = messages[-1] if messages else {}
    text = last.get("content") if isinstance(last.get("content"), str) else json.dumps(last.get("content"))
    if last.get("role") == "user" and tools and text.startswith("RUN"):
        return "terminal", {"command": "sleep 1; echo built", "background": True, "notify": True}
    if last.get("role") == "user" and text.startswith("HOLD"):
        time.sleep(5)
    return "Fine."


async def main(gw):
    path = nav_store.default_store_path(gw.home)
    store = nav_store.DecisionStore(path)
    desktop, plain = await gw.connect(DESKTOP), await gw.connect()
    sent = 0

    async def chat(client, source):
        made = await client.call("session.create", request_id=os.urandom(6).hex(), source=source, cwd=str(gw.home))
        item = store.add("Which sheet?", author="agent", kind="question", ref={"session": made["session_id"], "row": None})
        return made["session_id"], item["id"]

    async def say(client, sid, text, **more):
        nonlocal sent
        sent += 1
        await client.call("prompt.submit", session_id=sid, submission_id=f"s-{sent}", text=text, **more)

    async def turn(sid, opening):
        """The facts of the turn whose message starts like that, when its hook ran."""
        end = time.monotonic() + 90
        while time.monotonic() < end:
            facts = gw.home / "facts.jsonl"
            for line in facts.read_text().splitlines() if facts.exists() else []:
                fact = json.loads(line)
                if fact["chat"] == sid and fact["text"].startswith(opening):
                    await asyncio.sleep(1.5)  # the hook of Navigator runs in the same turn
                    return fact
            await asyncio.sleep(0.2)
        raise RuntimeError(f"no turn starts with {opening!r}")

    def kept(item_id):
        raw = json.loads(path.read_text())
        return [reply["text"] for it in raw["items"] if it["id"] == item_id for reply in it["replies"]]

    sid, item = await chat(desktop, "gui")
    await say(desktop, sid, "the A4 one", surface="desktop")
    fact = await turn(sid, "the A4 one")
    check("Desktop names itself, and the words that the user typed there are kept",
          fact["client"] == DESKTOP and fact["origin"] is None and not fact["kind"] and kept(item) == [words("the A4 one")], (fact, kept(item)))
    store.delete(item, answered_by=1, chats=[sid])
    trail = nav_decisions.build_trail(nav_decisions.read_events(store.history_path), [], 5)
    check("the trail shows them as the answer", nav_decisions.outcome(trail[0]) == "answered" and trail[0]["reply"]["text"] == "the A4 one" if MODE == "in_process"
          else nav_decisions.outcome(trail[0]) != "answered" or not trail[0]["reply"].get("text"), trail)

    for source in ("tui", "cli"):
        sid, item = await chat(plain, source)
        await say(plain, sid, "typed in a terminal", surface=source)
        fact = await turn(sid, "typed in a terminal")
        check(f"{source}: no client is named, so the reply is noted without its words",
              fact["client"] is None and not fact["kind"] and kept(item) == [None], (fact, kept(item)))
        await say(plain, sid, "Agent B says: use A3", turn_author={"id": "bot:b", "name": "b", "is_bot": True})
        other = await turn(sid, "Agent B says")
        check(f"{source}: a message of another agent looks the same there, and its words are not kept",
              {**other, "text": ""} == {**fact, "text": ""} and kept(item) == [None, None], (other, kept(item)))
        await desktop.call("session.resume", session_id=sid)
        await say(desktop, sid, "typed in Desktop", surface="desktop")
        await turn(sid, "typed in Desktop")
        check(f"{source}: the same chat, continued in Desktop, keeps the words", kept(item)[-1] == words("typed in Desktop"), kept(item))

    sid, item = await chat(desktop, "gui")
    await say(desktop, sid, "a prompt that the user never saw", display_kind="hidden")
    fact = await turn(sid, "a prompt that")
    check("a hidden prompt of Desktop is no reply", fact["client"] == DESKTOP and fact["kind"] == "hidden" and kept(item) == [], (fact, kept(item)))

    sid, item = await chat(desktop, "gui")
    await say(desktop, sid, "INJECT")
    fact = await turn(sid, INJECTED)
    check("a message that a plugin put in is no reply", fact["client"] is None and fact["origin"] is None and kept(item) == [words("INJECT")], (fact, kept(item)))

    sid, item = await chat(desktop, "gui")
    await say(desktop, sid, "RUN it")
    fact = await turn(sid, "[IMPORTANT: Background process")
    check("the end of a background process is no reply",
          fact["client"] is None and fact["origin"] == "process_notification" and kept(item) == [words("RUN it")], (fact, kept(item)))

    sid, item = await chat(desktop, "gui")
    await say(desktop, sid, "RUN it")
    await say(desktop, sid, "HOLD on")
    await turn(sid, "HOLD on")
    await say(desktop, sid, "the thick paper")
    fact = await turn(sid, "[")
    check("Hermes joins a typed message with a result: Desktop is named, and only the fact is noted",
          fact["client"] == DESKTOP and "the thick paper" in fact["text"] and "Internal notification" in fact["text"]
          and kept(item) == [words("RUN it"), words("HOLD on"), None], (fact, kept(item)))

    sid, item = await chat(desktop, "gui")
    await desktop.call("slash.exec", session_id=sid, command="/goal ship the poster")
    await say(desktop, sid, "ship the poster")
    fact = await turn(sid, "[Continuing toward your standing goal")
    check("a turn of a goal is no reply", fact["client"] is None and kept(item) == [words("ship the poster")], (fact, kept(item)))

    sid, item = await chat(desktop, "gui")
    made = await desktop.call("session.mutate", session_id=sid, request_id=os.urandom(6).hex(), expected_revision=0,
                              expected_generation=0, operation="branch", payload={})
    branch = made["branched_session_id"]
    with sqlite3.connect(gw.home / "state.db", timeout=20) as db:  # as if the main chat was compacted later
        db.execute("UPDATE sessions SET end_reason='compression' WHERE id=?", (sid,))
        parent = db.execute("SELECT parent_session_id FROM sessions WHERE id=?", (branch,)).fetchone()
    db.close()
    check("the branch names the main chat as its parent", parent == (sid,), (made, parent))
    await say(desktop, branch, "something about the branch only")
    await turn(branch, "something about the branch")
    check("a message in a real branch is no reply to the main chat", kept(item) == [], kept(item))


with tempfile.TemporaryDirectory(prefix="nav-facts-", dir=os.environ.get("TMPDIR")) as folder:
    facts = Path(folder)
    (facts / "plugin.yaml").write_text('name: turnfacts\nversion: "1.0"\ndescription: records the facts of each turn\n')
    (facts / "__init__.py").write_text(FACTS)
    config = {"plugins": {"enabled": ["turnfacts", "ha-sidebar-navigator"], "isolation": MODE,
                          "entries": {"turnfacts": {"allow_gateway_injection": True}}}, "goals": {"max_turns": 2}}
    with gateway_process.gateway(answer, config, {"turnfacts": facts, "ha-sidebar-navigator": PLUGIN}, lambda home: nav_store.save_settings(
            nav_store.default_store_path(home), catch_questions=True)) as running:
        asyncio.run(main(running))
print(f"{sum(results)}/{len(results)} passed", flush=True)
sys.exit(0 if results and all(results) else 1)
