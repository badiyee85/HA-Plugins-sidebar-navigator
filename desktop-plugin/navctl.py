#!/usr/bin/env python3
"""navctl — read and write the Navigator decision store from a shell (the agent's fallback
write path when the ``navigator_decision`` tool is not available). Ported from Pad's padctl.

    navctl list [--json] [--questions | --approvals] [--waiting]
    navctl add "text" [--ttl 1h|1d|7d|2w|keep] [--as agent|user] [--session SID]
    navctl ask "question the user skipped" [--project NAME] [--blocks "what it holds up"] [--ttl ...]
               [--session SID] [--quote "words from the question"] [--row N] [--no-link]
               [--pick "your recommended answer"] [--choice "answer" ...]
    navctl edit ID [--text "new text"] [--ttl ...] [--blocks "what it holds up"] [--session SID | --unlink]
    navctl rm ID [ID ...] [--note]            settle decisions; a note only with --note
    navctl rm ID --answered-by N              settle a decision that the user's reply number N answered (only in the
                                              chat that asked: HERMES_SESSION_ID)
    navctl history [--limit N] [--json]
    navctl import-pad [--from DIR]            one-way, read-only import of the old Pad store
    navctl settings [--catch-questions on|off] [--inject-notes on|off [--consent]] [--agent-tool on|off]

--pick becomes the first, starred answer button (it counts toward the 4 choices).
--session on add or edit ties a note to one chat (an id in state.db); --unlink makes it private again.

New items default to a 7-day timer. --ttl on edit restarts the timer from now.
Store: $HERMES_HOME/navigator-decisions/items.json. Closed questions and approvals, and
Navigator clicks, are kept in history.jsonl beside it; settings in config.json.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import nav_import  # noqa: E402
import nav_links  # noqa: E402
import nav_store  # noqa: E402


def _ref_for(args) -> dict | None:
    if args.no_link:
        return None
    session = args.session or os.environ.get("HERMES_SESSION_ID") or ""
    if not session:
        return None
    row = args.row
    if row is None:
        home = Path(os.environ.get("HERMES_HOME") or Path.home() / ".hermes")
        row = nav_links.question_row(home / "state.db", session, args.quote)
    return {"session": session, "row": row}


def _note_link(store, session: str) -> dict:
    """The ref for a note tied to one chat. The id must name a chat in state.db beside the store."""
    ref = nav_store.clean_ref({"session": session, "row": None})
    found = nav_links.chat_exists(store.path.parent.parent / "state.db", ref["session"])
    if found is None:
        raise nav_store.StoreError("the chat list cannot be read, so the note cannot be tied to a chat")
    if not found:
        raise nav_store.StoreError(f"no chat with the id {session!r}")
    return ref


def _fmt(item: dict, now: float) -> str:
    who = "User" if item["author"] == "user" else "Agent"
    first, *rest = item["text"].split("\n")
    out = [f"[{item['id']}] {who}, {nav_store.time_left(item, now)}: {first}"]
    ref = item.get("ref")
    if ref:
        out[0] += f"  (from {ref['session']}" + (f" #{ref['row']})" if ref.get("row") else ")")
    if nav_store.waiting(item, now):
        out[0] += f"  [caught; shows in {max(1, int((item['show_after'] - now) // 60))}m unless the user replies there]"
    elif item.get("auto"):
        out[0] += "  [caught: the chat went quiet]"
    if item.get("replied"):
        out[0] += f"  [the user replied, reply {item['replied']}]"
    if item.get("why"):
        out.append(f"    holds up: {item['why']}")
    out += [f"    {line}" for line in rest]
    return "\n".join(out)


TIP = 'navctl: tip: add --pick "<your pick>" (and --choice) so the user can answer with one click'


def _clip(text, limit: int = 100) -> str:
    line = " ".join(str(text or "").split())
    return line if len(line) <= limit else line[: limit - 1] + "…"


def _fmt_event(event: dict) -> str:
    item = event.get("item") if isinstance(event.get("item"), dict) else None
    if event.get("event") == "click":
        label, item_id = event.get("kind") or "click", event.get("id")
        text = event.get("choice") or (item or {}).get("text") or ""
    else:
        label, item_id = event.get("how") or event.get("event") or "?", (item or {}).get("id")
        text = (item or {}).get("text") or ""
    t = event.get("t")
    try:
        when = time.strftime("%Y-%m-%d %H:%M", time.localtime(t))
    except (TypeError, ValueError, OverflowError, OSError):  # a damaged line
        when = "?"
    reply = event.get("reply") if isinstance(event.get("reply"), dict) else {}
    words = f" | {'you answered' if event.get('answered') is True else 'next message'}: {_clip(reply['text'])}" if reply.get("text") else ""
    return f"[{item_id or '?'}] {label} {when} {_clip(text)}{words}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="navctl", description="Navigator decisions and notes")
    parser.add_argument("--path", help=argparse.SUPPRESS)
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_list = sub.add_parser("list", help="show live items, newest first")
    p_list.add_argument("--json", action="store_true")
    p_list.add_argument("--questions", action="store_true", help="only unanswered questions (Decisions)")
    p_list.add_argument("--approvals", action="store_true", help="only timed-out approvals")
    p_list.add_argument("--waiting", action="store_true",
                        help="also show questions caught at a turn's end that are still in their quiet window")
    p_add = sub.add_parser("add", help="add an item")
    p_add.add_argument("text")
    p_add.add_argument("--ttl", default=None, help="30m, 1h, 1d, 7d, 2w or keep (default 7d)")
    p_add.add_argument("--as", dest="author", choices=nav_store.AUTHORS, default="agent")
    p_add.add_argument("--session", help="tie the note to this chat (default: no chat, private)")
    p_ask = sub.add_parser("ask", help="park a question the user has not answered yet")
    p_ask.add_argument("text")
    p_ask.add_argument("--project", help="project or topic the question belongs to")
    p_ask.add_argument("--blocks", help="what the answer unblocks (shown on the card as 'Holding up')")
    p_ask.add_argument("--ttl", default=None, help="as for add (default 7d)")
    p_ask.add_argument("--session", help="chat it was asked in (default: $HERMES_SESSION_ID, this chat)")
    p_ask.add_argument("--quote", help="a few words of the question as asked, to find the exact turn")
    p_ask.add_argument("--row", type=int, help="message row id to link (skips the lookup)")
    p_ask.add_argument("--no-link", action="store_true", help="do not link the question to a chat")
    p_ask.add_argument("--pick", help="your recommended answer: the first, starred button the user can click")
    p_ask.add_argument("--choice", action="append", default=[], help="an answer the user can click (repeat, up to 4)")
    p_edit = sub.add_parser("edit", help="change text and/or restart the timer")
    p_edit.add_argument("id")
    p_edit.add_argument("--text")
    p_edit.add_argument("--ttl")
    p_edit.add_argument("--blocks", help="questions: what the answer unblocks (\"\" clears it)")
    link = p_edit.add_mutually_exclusive_group()
    link.add_argument("--session", help="notes: tie the note to this chat")
    link.add_argument("--unlink", action="store_true", help="notes: tie the note to no chat (private)")
    p_rm = sub.add_parser("rm", help="settle questions and approvals (notes: only with --note)")
    p_rm.add_argument("ids", nargs="+")
    p_rm.add_argument("--note", action="store_true", help="also delete a note. This cannot be undone, and no history keeps it")
    p_rm.add_argument("--answered-by", type=int, metavar="N",
                      help="the number of the user's reply that answered it (list shows it). The trail then shows that reply as the answer")
    p_hist = sub.add_parser("history", help="closed questions/approvals and Navigator clicks, newest first")
    p_hist.add_argument("--limit", type=int, default=20, help="how many events (default 20)")
    p_hist.add_argument("--json", action="store_true")
    p_imp = sub.add_parser("import-pad", help="one-way, read-only import of the old Pad store (idempotent)")
    p_imp.add_argument("--from", dest="source", help="Pad's folder (default: $HERMES_HOME/pad)")
    p_set = sub.add_parser("settings", help="show or change the engine settings")
    p_set.add_argument("--catch-questions", choices=("on", "off"),
                       help="read chats to catch unanswered questions, timed-out requests and your answers (off by default)")
    p_set.add_argument("--inject-notes", choices=("on", "off"),
                       help="show live notes to the agent each turn (sends note text to the model provider)")
    p_set.add_argument("--consent", action="store_true",
                       help="with --inject-notes on: agree that note text is sent with every turn")
    p_set.add_argument("--agent-tool", choices=("on", "off"), help="register the navigator_decision tool")
    p_set.add_argument("--scope", choices=("session", "all"),
                       help="which chats the agent may see items of: session (default) or all")
    p_set.add_argument("--scope-consent", action="store_true",
                       help="with --scope all: agree that items of every chat are sent with every turn of every chat")
    args = parser.parse_args(argv)
    if args.cmd == "history" and args.limit < 1:
        parser.error("--limit must be at least 1")
    if args.cmd == "rm" and args.answered_by is not None and len(args.ids) > 1:
        parser.error("--answered-by is for one decision")

    store = nav_store.DecisionStore(args.path)
    try:
        if args.cmd == "list":
            items = store.list(include_waiting=args.waiting)
            if args.questions:
                items = [it for it in items if it["kind"] == "question"]
            elif args.approvals:
                items = [it for it in items if it["kind"] == "approval"]
            if args.json:
                print(json.dumps({"items": items}, ensure_ascii=False, indent=1))
            elif not items:
                print("(no unanswered questions)" if args.questions else "(no timed-out approvals)" if args.approvals else "(the store is empty)")
            else:
                now = time.time()
                print("\n".join(_fmt(it, now) for it in items))
        elif args.cmd == "add":
            ref = _note_link(store, args.session) if args.session is not None else None
            item = store.add(args.text, ttl=nav_store.DEFAULT if args.ttl is None else args.ttl, author=args.author,
                             ref=ref)
            print("added " + _fmt(item, time.time()))
        elif args.cmd == "ask":
            text = f"{args.project.strip()}: {args.text}" if args.project and args.project.strip() else args.text
            item = store.add(text, ttl=nav_store.DEFAULT if args.ttl is None else args.ttl,
                           author="agent", kind="question", ref=_ref_for(args), choices=args.choice,
                           why=args.blocks, pick=args.pick)
            print("parked " + _fmt(item, time.time()))
            if args.pick is None and not args.choice:
                print(TIP, file=sys.stderr)
        elif args.cmd == "edit":
            if args.text is None and args.ttl is None and args.blocks is None and args.session is None and not args.unlink:
                parser.error("edit needs --text, --ttl, --blocks, --session and/or --unlink")
            ref = None if args.unlink else _note_link(store, args.session) if args.session is not None else nav_store.DEFAULT
            item = store.update(args.id, text=args.text,
                              ttl=nav_store.DEFAULT if args.ttl is None else args.ttl,
                              why=nav_store.DEFAULT if args.blocks is None else args.blocks, ref=ref)
            print("updated " + _fmt(item, time.time()))
        elif args.cmd == "rm":
            failed = 0
            here = os.environ.get("HERMES_SESSION_ID")
            if args.answered_by is not None and not here:
                raise nav_store.StoreError("--answered-by needs the id of the chat that asked, in HERMES_SESSION_ID. "
                                           "Without that id, settle the decision without --answered-by")
            chats = nav_links.session_lineage(store.path.parent.parent / "state.db", here) if here else None
            for item_id in args.ids:
                try:
                    if not args.note and store.find_live(lambda it: it["id"] == item_id and it["kind"] == "note"):
                        raise nav_store.StoreError(f"[{item_id}] is a note, and only the user deletes notes (rm --note)")
                    store.delete(item_id, how="settled", kinds=nav_store.KINDS if args.note else nav_store.HISTORY_KINDS,
                                 answered_by=args.answered_by, chats=chats)
                    print(f"deleted [{item_id}]")
                except nav_store.StoreError as exc:
                    failed += 1
                    print(f"navctl: {exc}", file=sys.stderr)
            return 1 if failed else 0
        elif args.cmd == "import-pad":
            counts = nav_import.import_pad(store, folder=args.source)
            print(json.dumps(counts, sort_keys=True))
        elif args.cmd == "settings":
            if any(v is not None for v in (args.catch_questions, args.inject_notes, args.agent_tool, args.scope)):
                nav_store.save_settings(
                    store.path, consent=args.consent,
                    catch_questions=None if args.catch_questions is None else args.catch_questions == "on", agent_scope=args.scope, scope_consent=args.scope_consent,
                    inject_notes=None if args.inject_notes is None else args.inject_notes == "on",
                    agent_tool=None if args.agent_tool is None else args.agent_tool == "on")
            print(json.dumps(nav_store.load_settings(store.path), sort_keys=True))
        elif args.cmd == "history":
            events = nav_store.read_history(store.history_path, limit=args.limit)
            if args.json:
                print(json.dumps({"events": events}, ensure_ascii=False, indent=1))
            elif not events:
                print("(no history yet)")
            else:
                print("\n".join(_fmt_event(e) for e in events))
    except nav_store.StoreError as exc:
        print(f"navctl: {exc}", file=sys.stderr)
        return 1
    return 0


def _own_home() -> str | None:
    """The Hermes home that this copy is installed in, else None. The path is not resolved: an install can be a link."""
    folder = Path(__file__).absolute().parent
    home = folder.parent.parent
    return str(home) if folder.parent.name == "plugins" and (home / "config.yaml").is_file() else None


if __name__ == "__main__":
    # Without this, a copy in a named profile would change the default profile and say nothing.
    if not os.environ.get("HERMES_HOME") and _own_home():
        os.environ["HERMES_HOME"] = _own_home()
    sys.exit(main())
