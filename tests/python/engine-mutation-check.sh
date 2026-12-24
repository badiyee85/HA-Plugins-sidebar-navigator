#!/usr/bin/env bash
# Mutation check for the Navigator decision engine (ported from Pad's scripts/mutation-check.sh,
# Python part only). It breaks one safeguard at a time, runs a named test file, and restores.
# Every line must say CAUGHT. MISS = a test gap. BROKEN = the mutant itself is bad.
#
#   NAV_PY=/path/to/python-with-pytest-and-fastapi bash tests/python/engine-mutation-check.sh
#
# ONLY='hunt 2*' runs the mutants whose name fits that pattern.
#
# Run from anywhere on a clean tree (tracked files unchanged). Only the engine test files run.
set -u
PY=${NAV_PY:-python3}
"$PY" -c 'import pytest, fastapi' 2>/dev/null || { echo "no python with pytest + fastapi (set NAV_PY)"; exit 2; }
cd "$(dirname "$0")/../.."
git diff --quiet || { echo "tree not clean; aborting"; exit 2; }
# Never read or write bytecode in the tree: a same-size mutant restored within the same second
# would keep a "valid" stale .pyc. An empty, private cache prefix forces a fresh compile.
export PYTHONDONTWRITEBYTECODE=1
PYTHONPYCACHEPREFIX=$(mktemp -d)
export PYTHONPYCACHEPREFIX
trap 'rm -rf "$PYTHONPYCACHEPREFIX"' EXIT

S=desktop-plugin
T=tests/python
CAUGHT=0; MISS=0; OTHER=0

mutate() { # name file perl-regex replacement test-cmd...
  local name=$1 file=$2 pat=$3 rep=$4; shift 4
  # shellcheck disable=SC2053
  [[ $name == ${ONLY:-*} ]] || return 0
  cp "$file" "$file.orig"
  # "\n" in a replacement means a real newline.
  PAT="$pat" REP="$rep" perl -0pi -e 's/$ENV{PAT}/my $r = $ENV{REP}; $r =~ s{\\n}{\n}g; $r/e' "$file"
  if cmp -s "$file" "$file.orig"; then echo "SKIP  $name (pattern not found)"; OTHER=$((OTHER+1)); mv "$file.orig" "$file"; return; fi
  if ! "$PY" -c 'import ast,sys; ast.parse(open(sys.argv[1],encoding="utf-8").read())' "$file" >/dev/null 2>&1; then
    echo "BROKEN $name (the mutant does not compile)"; OTHER=$((OTHER+1)); mv "$file.orig" "$file"; return
  fi
  if "$@" >/dev/null 2>&1; then echo "MISS  $name (tests still pass!)"; MISS=$((MISS+1)); else echo "CAUGHT $name"; CAUGHT=$((CAUGHT+1)); fi
  mv "$file.orig" "$file"
}
pyt() { "$PY" -m pytest -q -p no:cacheprovider -x "$@"; }
SC=$T/test_engine_scope.py
NL=$T/test_engine_notelink.py
ALL="$T/test_engine_store.py $T/test_engine_catch.py $T/test_engine_history.py $T/test_engine_backend.py $T/test_engine_navigator.py $SC $NL"
# shellcheck disable=SC2086
pyt $ALL >/dev/null 2>&1 || { echo "baseline engine tests fail with $PY; aborting"; exit 2; }

# -- ported from Pad (store, REST, hooks, CLI) ---------------------------------------------
mutate "no expiry"            $S/nav_store.py 'item\["expires"\] is not None and item\["expires"\] <= now' 'False' pyt $T/test_engine_store.py
mutate "no prune write"       $S/nav_store.py 'if dirty or ' 'if ' pyt $T/test_engine_store.py
mutate "no line cap"          $S/nav_store.py 'room = max_lines - len\(lines\) - \(1 if more_after else 0\)\n' 'room = 10**6\n' pyt $T/test_engine_store.py
mutate "no item cap"          $S/nav_store.py 'if len\(items\) >= MAX_ITEMS:\n            raise' 'if False:\n            raise' pyt $T/test_engine_store.py
mutate "no file lock"         $S/nav_store.py 'fcntl.flock\(fd, fcntl.LOCK_EX \| fcntl.LOCK_NB\)' 'pass' pyt $T/test_engine_store.py -k concurrent
mutate "default ttl 1d"       $S/nav_store.py 'DEFAULT_TTL_SECONDS = 7 \* 86400' 'DEFAULT_TTL_SECONDS = 86400' pyt $T/test_engine_store.py $T/test_engine_backend.py
mutate "hook injects in cron" $S/nav_engine.py 'if platform in SKIP_PLATFORMS or parent_session_id:' 'if parent_session_id:' pyt $T/test_engine_backend.py
mutate "REST trusts author"   $S/dashboard/plugin_api.py 'author="user", ref=ref\)' 'author=body.get("author", "user"), ref=ref)' pyt $T/test_engine_backend.py
mutate "nudge on any command" $S/nav_engine.py 'if "navctl" not in str\(args.get\("command", ""\)\):\n        return None' 'pass' pyt $T/test_engine_backend.py
mutate "non-finite accepted"  $S/nav_store.py 'and math.isfinite\(value\)' '' pyt $T/test_engine_store.py
mutate "cap before expiry"    $S/nav_store.py 'items.append\(item\)\n    if len' 'items.append(item)\n        if len(items) >= MAX_ITEMS: break\n    if len' pyt $T/test_engine_store.py
mutate "no char budget"       $S/nav_store.py 'and size <= char_room' '' pyt $T/test_engine_store.py
mutate "REST accepts null"    $S/dashboard/plugin_api.py 'if body\["ttl"\] is None:' 'if False:' pyt $T/test_engine_backend.py
mutate "questions not pinned" $S/nav_store.py 'items = sorted\(items, key=lambda it: it.get\("kind", "note"\) == "note"\)' 'pass' pyt $T/test_engine_store.py
mutate "kind not sanitized"   $S/nav_store.py 'if kind not in KINDS:\n' 'if kind is None:\n' pyt $T/test_engine_store.py
mutate "no kind healing"      $S/nav_store.py '                    kind = name\n' '                    pass\n' pyt $T/test_engine_store.py
mutate "question not marked"  $S/nav_store.py 'return _clean_text\(f"\{mark\} \{text\}"\) if mark and not text.startswith\(mark\) else text' 'return text' pyt $T/test_engine_store.py $T/test_engine_backend.py
mutate "REST makes questions" $S/dashboard/plugin_api.py 'author="user", ref=ref\)' 'author="user", ref=ref, kind=body.get("kind", "note"))' pyt $T/test_engine_backend.py
mutate "ask files a note"     $S/navctl.py 'author="agent", kind="question"' 'author="agent"' pyt $T/test_engine_backend.py
mutate "ref not validated"    $S/nav_store.py 'ref = clean_ref\(entry.get\("ref"\)\)' 'ref = entry.get("ref")' pyt $T/test_engine_store.py
mutate "notice as anchor"     $S/nav_links.py 'return not \(_AUTOMATIC_RE.match\(text\) or _NOTICE_END_RE.search\(text\[-400:\]\)\)' 'return True' pyt $T/test_engine_turns.py
mutate "REST sets ref"        $S/dashboard/plugin_api.py 'author="user", ref=ref\)' 'author="user", ref=body.get("ref"))' pyt $T/test_engine_backend.py
mutate "hook misses timeouts" $S/nav_engine.py 'approvals = \[approval_summary\(tool_name, args\)\] if is_timeout_block' 'approvals = [] if is_timeout_block' pyt $T/test_engine_backend.py
mutate "hook duplicates"      $S/nav_engine.py '            if store.find_live\(' '            if False and store.find_live(' pyt $T/test_engine_backend.py
mutate "answered parked"      $S/nav_engine.py 'OPEN_STATUSES = frozenset\(\{"unanswered", "skipped"\}\)' 'OPEN_STATUSES = frozenset({"unanswered", "skipped", "answered"})' pyt $T/test_engine_backend.py
mutate "user parks approvals" $S/nav_store.py '        if kind != "note" and author != "agent":\n            raise' '        if False:\n            raise' pyt $T/test_engine_store.py
mutate "hook trusts any output" $S/nav_engine.py 'return isinstance\(error, str\) and bool\(TIMEOUT_RE.match\(error.strip\(\)\)\)' 'return "timed out without user response" in str(result)' pyt $T/test_engine_backend.py
mutate "waiting shown"        $S/nav_store.py 'if include_waiting or not waiting\(it, now\)\]' 'if True]' pyt $T/test_engine_catch.py
mutate "notes can wait"       $S/nav_store.py 'float\(raw_after\) if question and ' 'float(raw_after) if ' pyt $T/test_engine_catch.py
mutate "auto on any kind"     $S/nav_store.py '"auto": question and entry' '"auto": entry' pyt $T/test_engine_catch.py
mutate "auto truthy"          $S/nav_store.py 'entry.get\("auto"\) is True' 'bool(entry.get("auto"))' pyt $T/test_engine_catch.py
mutate "why on notes"         $S/nav_store.py 'clean_why\(entry.get\("why"\)\) if question else None' 'clean_why(entry.get("why"))' pyt $T/test_engine_catch.py
mutate "replace other chats"  $S/nav_store.py ' and \(it.get\("ref"\) or \{\}\).get\("session"\) in chats\]\n            for' ']\n            for' pyt $T/test_engine_catch.py
mutate "replace manual parks" $S/nav_store.py 'if it.get\("auto"\) and \(it' 'if (it' pyt $T/test_engine_catch.py
mutate "full store raises"    $S/nav_store.py 'break  # full store' 'raise  # full store' pyt $T/test_engine_catch.py
mutate "notice clears"        $S/nav_engine.py ' or not nav_links.is_real_user\(_message_text\(user_message\)\)' '' pyt $T/test_engine_catch.py
mutate "image msg no clear"   $S/nav_engine.py 'if isinstance\(message, list\):' 'if False:' pyt $T/test_engine_catch.py $T/test_engine_history.py
mutate "catch in background"  $S/nav_engine.py 'if not session_id or platform in NO_CATCH_PLATFORMS or not' 'if not session_id or platform in SKIP_PLATFORMS or not' pyt $T/test_engine_catch.py
mutate "catch dupes manual"   $S/nav_engine.py 'found = \[q for q in found if not any' 'found = [q for q in found if not all' pyt $T/test_engine_catch.py
mutate "no clear on reply"    $S/nav_engine.py 'removed, _added = store.replace_auto\(session_id, \[\], how="cleared_by_reply", chats=_lineage\(store, session_id\)\)' 'removed = []' pyt $T/test_engine_catch.py
mutate "note for waiting"     $S/nav_engine.py 'shown = \[it for it in cleared if [^\n]*\]' 'shown = cleared' pyt $T/test_engine_catch.py
mutate "skipped not parked"   $S/nav_engine.py 'OPEN_STATUSES = frozenset\(\{"unanswered", "skipped"\}\)' 'OPEN_STATUSES = frozenset({"unanswered"})' pyt $T/test_engine_backend.py
mutate "submitted not parked" $S/nav_engine.py '"undelivered", "submitted", "cancelled"' '"undelivered", "cancelled"' pyt $T/test_engine_backend.py
mutate "code is a question"   $S/nav_questions.py 'in_code = not in_code\n            continue' 'continue' pyt $T/test_engine_catch.py
mutate "keep first not last"  $S/nav_questions.py 'return found\[-limit:\]' 'return found[:limit]' pyt $T/test_engine_catch.py
mutate "click from oneshot"   $S/nav_engine.py 'if platform in NO_CLICK_PLATFORMS or parent_session_id or _finite_turn\(\):  # never forge a click' 'if parent_session_id or _finite_turn():' pyt $T/test_engine_history.py
mutate "click from subagent"  $S/nav_engine.py 'if platform in NO_CLICK_PLATFORMS or parent_session_id or _finite_turn\(\):  # never forge a click' 'if platform in NO_CLICK_PLATFORMS or _finite_turn():' pyt $T/test_engine_history.py
mutate "click from cli -q"    $S/nav_engine.py 'if platform in NO_CLICK_PLATFORMS or parent_session_id or _finite_turn\(\):  # never forge a click' 'if platform in NO_CLICK_PLATFORMS or parent_session_id:' pyt $T/test_engine_history.py
mutate "click from webhook"   $S/nav_engine.py '\{"webhook", "api_server", ' '{' pyt $T/test_engine_history.py
mutate "finite import open"   $S/nav_engine.py 'return _finite_answer\(\) is not False' 'return _finite_answer() is True' pyt $T/test_engine_history.py $T/test_engine_navigator.py
mutate "finite call open"     $S/nav_engine.py 'return True if source == ONESHOT_SOURCE else None' 'return False' pyt $T/test_engine_history.py
mutate "history before write" $S/nav_store.py '            yield items, now\n' '            yield items, now\n            self._append_history(self._events)\n' pyt $T/test_engine_history.py
mutate "history mode kept"    $S/nav_store.py '                _make_private\(fh.fileno\(\)\)  # also tighten a file that already existed\n' '' pyt $T/test_engine_history.py
mutate "surrogate drops line" $S/nav_store.py 'data.encode\("utf-8", "backslashreplace"\)' 'data.encode("utf-8")' pyt $T/test_engine_history.py
mutate "re tail kept"         $S/nav_engine.py '            rest = rest\[: -len\(exact\)\]\n' '            pass\n' pyt $T/test_engine_history.py
mutate "re tail kept (gone)"  $S/nav_engine.py '        rest = rest\[: rest.index\(RE_TAIL\)\]\n' '        pass\n' pyt $T/test_engine_history.py
mutate "re tail eats typing"  $S/nav_engine.py '    if item:  # the item is live' '    if False:  # the item is live' pyt $T/test_engine_history.py
mutate "no click recorded"    $S/nav_engine.py '        record_click\(_store\(\), platform' '        None and record_click(_store(), platform' pyt $T/test_engine_history.py
mutate "catch says cleared"   $S/nav_engine.py 'ref=ref, how="replaced",' 'ref=ref, how="cleared_by_reply",' pyt $T/test_engine_history.py
mutate "history for notes"    $S/nav_store.py 'if item.get\("kind"\) not in HISTORY_KINDS:\n            return' 'if False:\n            return' pyt $T/test_engine_history.py
mutate "click on a note"      $S/nav_store.py 'if live is not None and live.get\("kind"\) not in HISTORY_KINDS:' 'if False:' pyt $T/test_engine_history.py
mutate "click not idempotent" $S/nav_store.py 'if self._recent_click\(now, \(session, item_id, kind, choice\)\):' 'if False:' pyt $T/test_engine_history.py
mutate "click window forever" $S/nav_store.py 'or now - t > CLICK_REPEAT_SECONDS:' 'or False:' pyt $T/test_engine_history.py
mutate "pick not first"       $S/nav_store.py 'clean_choices\(\[pick\] \+ choices\)' 'clean_choices(choices + [pick])' pyt $T/test_engine_history.py
mutate "pick kept on load"    $S/nav_store.py ' and raw_pick in choices else None' ' else None' pyt $T/test_engine_history.py
mutate "no timed_out line"    $S/nav_store.py '                closed.append\(\("timed_out", item\)\)' '                pass' pyt $T/test_engine_history.py
mutate "no capped line"       $S/nav_store.py 'closed \+= \[\("capped", it\) for it in items\[MAX_ITEMS:\]\]' 'pass' pyt $T/test_engine_history.py
mutate "default how replaced" $S/nav_store.py 'how = how or \("replaced" if questions else "cleared_by_reply"\)' 'how = how or "replaced"' pyt $T/test_engine_history.py
mutate "history breaks store" $S/nav_store.py 'except \(OSError, \*BAD_JSON\) as exc:\n            logger.warning\("navigator-decisions: could not write the history' 'except ValueError as exc:\n            logger.warning("navigator-decisions: could not write the history' pyt $T/test_engine_history.py
mutate "no rotation"          $S/nav_store.py 'if self.history_path.stat\(\).st_size > MAX_HISTORY_BYTES:' 'if False:' pyt $T/test_engine_history.py
mutate "history not 0600"     $S/nav_store.py 'os.fchmod\(fd, 0o600\)' 'os.fchmod(fd, 0o644)' pyt $T/test_engine_history.py
mutate "text not redacted"    $S/nav_store.py '    copy\["text"\] = _redact\(copy\["text"\]\)' '    pass' pyt $T/test_engine_history.py
mutate "click not redacted"   $S/nav_store.py 'choice = shortened\(_redact\(choice\)\)' 'choice = shortened(choice)' pyt $T/test_engine_history.py
mutate "redact not forced"    $S/nav_store.py 'out = redact\(text, force=True\)' 'out = redact(text)' pyt $T/test_engine_history.py
mutate "history oldest first" $S/nav_store.py 'for line in reversed\(lines\):' 'for line in lines:' pyt $T/test_engine_history.py
mutate "REST delete settles"  $S/dashboard/plugin_api.py 'how="dropped"' 'how="settled"' pyt $T/test_engine_history.py
mutate "rm drops"             $S/navctl.py 'store.delete\(item_id, how="settled"' 'store.delete(item_id, how="dropped"' pyt $T/test_engine_history.py
mutate "no tip"               $S/navctl.py 'if args.pick is None and not args.choice:\n                print\(TIP' 'if False:\n                print(TIP' pyt $T/test_engine_history.py
mutate "navctl drops pick"    $S/navctl.py 'why=args.blocks, pick=args.pick\)' 'why=args.blocks)' pyt $T/test_engine_history.py

# -- new in the Navigator engine --------------------------------------------------------------
N=$T/test_engine_navigator.py
mutate "guard ignores ha-pad" $S/nav_engine.py 'return next\(\(name for name in OLD_ENGINE_PLUGINS if name in enabled and name not in disabled\), None\)' 'return None' pyt $N
mutate "guard ignores disable" $S/nav_engine.py 'return next\(\(name for name in OLD_ENGINE_PLUGINS if name in enabled and name not in disabled\), None\)' 'return next((name for name in OLD_ENGINE_PLUGINS if name in enabled), None)' pyt $N
mutate "guard no list open"   $S/nav_engine.py 'if not isinstance\(enabled, list\):\n            return OLD_ENGINE_PLUGINS\[0\]' 'if not isinstance(enabled, list):\n            return None' pyt $N
mutate "guard error open"     $S/nav_engine.py '    except Exception:\n        return OLD_ENGINE_PLUGINS\[0\]' '    except Exception:\n        return None' pyt $N
mutate "register no guard"    $S/nav_engine.py 'if old_engine_enabled\(\):' 'if False:' pyt $N
mutate "guard logs each time" $S/nav_engine.py '    if not _GUARD_LOGGED:\n' '    if True:\n' pyt $N
mutate "inject default on"    $S/nav_store.py 'DEFAULT_SETTINGS = \{"inject_notes": False' 'DEFAULT_SETTINGS = {"inject_notes": True' pyt $N
mutate "inject no consent"    $S/nav_store.py 'if consent is not True:' 'if False:' pyt $N
mutate "hand edit enables"    $S/nav_store.py 'raw.get\("inject_notes"\) is True and bool\(out\["consent"\]\)' 'raw.get("inject_notes") is True or bool(out["consent"])' pyt $N
mutate "inject ignores flag"  $S/nav_engine.py 'if settings.get\("inject_notes"\) and not busy:\n        try:' 'if True:\n        try:' pyt $N $T/test_engine_backend.py
mutate "usage always"         $S/nav_engine.py 'if settings.get\("agent_tool"\) or settings.get\("inject_notes"\):' 'if True:' pyt $N
mutate "tool always"          $S/nav_engine.py '    if settings.get\("agent_tool"\):\n        ctx.register_tool' '    if True:\n        ctx.register_tool' pyt $N
mutate "old marker ignored"   $S/nav_engine.py 'from \(Navigator\|Scratchpad\)' 'from (Navigator)' pyt $N
mutate "old marker own id"    $S/nav_engine.py 'old_marker=marker\[2\] == OLD_MARKER_SOURCE' 'old_marker=False' pyt $N
mutate "import not idempotent" $S/nav_store.py 'if not isinstance\(key, str\) or key in known:' 'if not isinstance(key, str):' pyt $N
mutate "import reopens closed" $S/nav_store.py 'if expired or okey in closed_origins or any' 'if expired or any' pyt $N
mutate "import double close"  $S/nav_store.py 'items.remove\(live\)  # the imported close line records it' 'pass' pyt $N
mutate "import keeps taken id" $S/nav_store.py 'if item\["id"\] in taken:' 'if False:' pyt $N
mutate "import settled back"  $S/nav_store.py '                if origin:\n                    closed.add' '                if False:\n                    closed.add' pyt $N
mutate "import authors kept"  $S/nav_import.py 'out\["author"\] = "agent" if isinstance\(author, str\) and author in agents else "user"' 'out["author"] = author' pyt $N
mutate "import opens rw"      $S/nav_import.py 'fd = os.open\(path, os.O_RDONLY' 'fd = os.open(path, os.O_RDWR' pyt $N
mutate "import skips rotated" $S/nav_import.py 'for name in \(PAD_HISTORY \+ ".1", PAD_HISTORY\):' 'for name in (PAD_HISTORY,):' pyt $N
mutate "tool 4 extras"        $S/nav_engine.py 'if isinstance\(choices, list\) and len\(choices\) > MAX_TOOL_CHOICES:' 'if False:' pyt $N
mutate "tool drops reason"    $S/nav_engine.py 'why=args.get\("holding_up"\)' 'why=None' pyt $N
mutate "tool no project"      $S/nav_engine.py 'text = f"\{. .\.join\(project.split\(\)\)\[:80\]\}: \{text\}"' 'text = text' pyt $N
mutate "engine route reads pad" $S/dashboard/plugin_api.py 'nd.read_open\(store.path, now\)' 'nd.read_open(nd.pad_paths()[0], now)' pyt $N
mutate "GET creates folder"   $S/dashboard/plugin_api.py '    if store.path.exists\(\):  # a GET never creates' '    if True:  # a GET never creates' pyt $N

# -- session scope: what the agent may see ------------
mutate "scope: notes unfiltered"      $S/nav_engine.py 'if settings.get\("agent_scope"\) != "all":' 'if False:' pyt $SC
mutate "scope: tool list unfiltered"  $S/nav_engine.py 'if scope != "all":  # the user' 'if False:  # the user' pyt $SC
mutate "scope: tool ignores setting"  $S/nav_engine.py 'scope = _settings\(\).get\("agent_scope", "session"\)' 'scope = "all"' pyt $SC
mutate "scope: no chat id shows all"  $S/nav_store.py 'chats = \{s for s in sessions if isinstance\(s, str\) and s\}\n    return \[it' 'chats = {s for s in sessions if isinstance(s, str) and s}\n    if not chats:\n        return items\n    return [it' pyt $SC
mutate "scope: lineage any parent"    $S/nav_links.py 'row\[1\] != "compression" or ' '' pyt $SC
mutate "scope: lineage not walked"    $S/nav_links.py 'chats.append\(row\[0\]\)\n            current = row\[0\]' 'chats.append(row[0])\n            break' pyt $SC
mutate "scope: default is all"        $S/nav_store.py 'startswith\("consented "\)\) else "session"' 'startswith("consented ")) else "all"' pyt $SC
mutate "scope: all needs no consent"  $S/nav_store.py '\(raw.get\("agent_scope"\) == "all" and out\["scope_consent"\]\n\s+and out\["scope_consent"\].startswith\("consented "\)\)' '(raw.get("agent_scope") == "all")' pyt $SC
mutate "scope: withdrawn line counts" $S/nav_store.py 'and out\["scope_consent"\].startswith\("consented "\)\) else "session"' ') else "session"' pyt $SC
mutate "scope: save all unconsented"  $S/nav_store.py 'if scope_consent is not True:\n                raise StoreError\(f"showing' 'if False:\n                raise StoreError(f"showing' pyt $SC
mutate "scope: withdrawal unrecorded" $S/nav_store.py 'elif current\["agent_scope"\] == "all":\n            current\["scope_consent"\] = f"withdrawn' 'elif False:\n            current["scope_consent"] = f"withdrawn' pyt $SC
mutate "scope: API skips its consent" $S/dashboard/plugin_api.py 'scope_consent=body.get\("scope_consent"\) is True' 'scope_consent=True' pyt $SC
mutate "scope: API accepts null"      $S/dashboard/plugin_api.py 'if "agent_scope" in body and body\["agent_scope"\] not in nav_store.SCOPE_MODES:' 'if False:' pyt $SC
mutate "scope: navctl skips consent"  $S/navctl.py 'scope_consent=args.scope_consent,' 'scope_consent=True,' pyt $SC
mutate "scope: usage texts swapped"   $S/nav_engine.py 'NOTES_USAGE_ALL if settings.get\("agent_scope"\) == "all" else NOTES_USAGE_SESSION' 'NOTES_USAGE_SESSION if settings.get("agent_scope") == "all" else NOTES_USAGE_ALL' pyt $SC

# -- a note tied to one chat -------------------------------------
mutate "link: POST ignores session"     $S/dashboard/plugin_api.py 'ref = _note_link\(store, body.get\("session"\)\)' 'ref = None' pyt $NL
mutate "link: unknown chat accepted"    $S/dashboard/plugin_api.py 'if not found:\n        raise HTTPException\(status_code=400, detail="no chat' 'if False:\n        raise HTTPException(status_code=400, detail="no chat' pyt $NL
mutate "link: unreadable list accepted" $S/dashboard/plugin_api.py 'if found is None:\n        raise HTTPException' 'if False:\n        raise HTTPException' pyt $NL
mutate "link: API skips the id shape"   $S/dashboard/plugin_api.py 'ref = nav_store.clean_ref\(\{"session": session, "row": None\}\)' 'ref = {"session": session, "row": None}' pyt $NL
mutate "link: PATCH ignores session"    $S/dashboard/plugin_api.py 'ref = _note_link\(store, body\["session"\]\) if "session" in body else nav_store.DEFAULT' 'ref = nav_store.DEFAULT' pyt $NL
mutate "link: PATCH session no change"  $S/dashboard/plugin_api.py ' and "session" not in body:' ':' pyt $NL
mutate "link: store relinks questions"  $S/nav_store.py 'if item\["kind"\] != "note":\n                    raise StoreError\("only a note' 'if False:\n                    raise StoreError("only a note' pyt $NL
mutate "link: store drops the new ref"  $S/nav_store.py '                item\["ref"\] = new_ref\n' '                pass\n' pyt $NL
mutate "link: store skips ref shape"    $S/nav_store.py 'new_ref = None if ref is DEFAULT else clean_ref\(ref\)' 'new_ref = None if ref is DEFAULT else ref' pyt $NL
mutate "link: every chat exists"        $S/nav_links.py '    return row is not None\n' '    return True\n' pyt $NL
mutate "link: forks see the note"       $S/nav_links.py 'row\[1\] != "compression" or ' '' pyt $NL
mutate "link: navctl add ignores chat"  $S/navctl.py 'ref = _note_link\(store, args.session\) if args.session is not None else None' 'ref = None' pyt $NL
mutate "link: navctl unknown accepted"  $S/navctl.py 'if not found:\n        raise nav_store.StoreError' 'if False:\n        raise nav_store.StoreError' pyt $NL
mutate "link: navctl unlink ignored"    $S/navctl.py 'ref = None if args.unlink else' 'ref = nav_store.DEFAULT if args.unlink else' pyt $NL
mutate "link: navctl edit ignores chat" $S/navctl.py 'else _note_link\(store, args.session\) if args.session is not None else nav_store.DEFAULT' 'else nav_store.DEFAULT' pyt $NL
mutate "link: navctl errors crash"      $S/navctl.py '    except nav_store.StoreError as exc:\n        print\(f"navctl: \{exc\}", file=sys.stderr\)\n        return 1' '    except nav_store.PadError as exc:\n        print(f"navctl: {exc}", file=sys.stderr)\n        return 1' pyt $NL
mutate "link: consent text no notes"    $S/nav_store.py '\(its open questions and the notes you tie to it\) ' '' pyt $NL
mutate "link: usage text no notes"      $S/nav_engine.py ' \(questions parked here and notes the user tied to this chat; a note tied to no chat "\n    "stays private\)' '' pyt $NL

# -- the switch for question catching (3.0.0) -------------------------------------------------
CS=$T/test_engine_catch_switch.py
mutate "catch: on by default"        $S/nav_store.py '"scope_consent": None, "catch_questions": False\}' '"scope_consent": None, "catch_questions": True}' pyt $CS
mutate "catch: own items switch on"  $S/nav_store.py '            _pin_catch_setting\(self.path\)\n' '' pyt $CS
mutate "catch: preview items lost"   $S/nav_store.py 'return bool\(read_history\(history_path\(store_path\), limit=1\)\)' 'return False' pyt $CS
mutate "catch: replies read off"     $S/nav_engine.py 'NO_CATCH_PLATFORMS or not _catching\(\) or' 'NO_CATCH_PLATFORMS or' pyt $CS
mutate "catch: results read off"     $S/nav_engine.py '        if not _catching\(\):\n            return None\n        approvals' '        approvals' pyt $CS
mutate "catch: messages read off"    $S/nav_engine.py '        if catching:\n            record_click' '        if True:\n            record_click' pyt $CS

# -- the bug hunt of 2026-12-23 ---------------------------------------------------------------
TU=$T/test_engine_turns.py
LK=$T/test_engine_lock.py
DM=$T/test_engine_damage.py
LI=$T/test_engine_links.py
ND=$T/test_nav_decisions.py
mutate "hunt: notice clears"             $S/nav_links.py '\|ASYNC DELEGATION\|Background process ' '' pyt $TU
mutate "hunt: skill command is a notice" $S/nav_links.py 'if _USER_SKILL_RE.match\(text\):' 'if False:' pyt $TU
mutate "hunt: marked notice clears"      $S/nav_links.py ' or _NOTICE_END_RE.search\(text\[-400:\]\)' '' pyt $TU
mutate "hunt: note of Hermes clears"     $S/nav_links.py 'if noted and not text:' 'if False:' pyt $TU
mutate "hunt: origin not asked"          $S/nav_engine.py ' or _ask_ctx\("turn_origin"\) in AUTOMATIC_ORIGINS' '' pyt $TU
mutate "hunt: any origin is automatic"   $S/nav_engine.py '_ask_ctx\("turn_origin"\) in AUTOMATIC_ORIGINS' 'bool(_ask_ctx("turn_origin"))' pyt $TU
mutate "hunt: notice reply replaces"     $S/nav_engine.py 'keep=automatic, ' '' pyt $TU
mutate "hunt: notice repeats a question" $S/nav_engine.py 'if q not in known and ' 'if True or ' pyt $TU
mutate "hunt: loop fills the store"      $S/nav_engine.py 'return new\[: max\(0, MAX_CAUGHT - len\(caught\)\)\]' 'return new' pyt $TU
mutate "hunt: compaction keeps it"       $S/nav_engine.py ', chats=_lineage\(store, session_id\)\)' ')' pyt $TU
mutate "hunt: duplicate across chats"    $S/nav_engine.py ' or it\["ref"\]\["session"\] in chats\)' ' or True)' pyt $TU
mutate "hunt: unlinked copy not seen"    $S/nav_engine.py 'and \(not it.get\("ref"\) or it' 'and (it.get("ref") and it' pyt $TU
mutate "hunt: most words is the same"    $S/nav_questions.py 'small <= big' 'len(small & big) >= 0.6 * len(small)' pyt $TU
mutate "hunt: any longer text is same"   $S/nav_questions.py ' and 2 \* len\(small\) >= len\(big\)' '' pyt $TU
mutate "hunt: one-shot run is caught"    $S/nav_engine.py 'not _catching\(\) or _scripted\(platform\)' 'not _catching()' pyt $TU
mutate "hunt: script clears"             $S/nav_engine.py ' and not _scripted\(platform\):' ':' pyt $TU
mutate "hunt: unknown turn is caught"    $S/nav_engine.py 'return platform == "cli" if answer is None else answer' 'return bool(answer)' pyt $TU
mutate "hunt: plugin host not asked"     $S/nav_engine.py 'return finite or \(source == ONESHOT_SOURCE and _hosted\(source\)\)' 'return finite' pyt $TU
mutate "hunt: whole chat is read"        $S/nav_links.py 'for \(row_id,\) in ids:' 'for (row_id,) in [(r[0],) for r in db.execute("SELECT id, content FROM messages WHERE session_id=? ORDER BY id DESC", (session,)).fetchall()]:' pyt $LI
mutate "hunt: a hook waits long"         $S/nav_engine.py 'lock_timeout=HOOK_LOCK_SECONDS' 'lock_timeout=30' pyt $LK
mutate "hunt: a hook waits twice"        $S/nav_engine.py 'busy = isinstance\(exc, nav_store.StoreBusy\)\n        logger.warning\("navigator-decisions: could not record' 'logger.warning("navigator-decisions: could not record' pyt $LK
mutate "hunt: busy is a 400"             $S/dashboard/plugin_api.py '503 if isinstance\(exc, nav_store.StoreBusy\) else ' '' pyt $LK
mutate "hunt: no lock on Windows"        $S/nav_store.py 'msvcrt.locking\(fd, msvcrt.LK_NBLCK, 1\)' 'pass' pyt $LK
mutate "hunt: fchmod everywhere"         $S/nav_store.py 'if hasattr\(os, "fchmod"\):' 'if True:' pyt $LK
mutate "hunt: half a module is kept"     $S/dashboard/plugin_api.py '            fresh = importlib.util.module_from_spec\(spec\)\n' '            fresh = importlib.util.module_from_spec(spec)\n            _loaded[filename] = (stamp, fresh)\n' pyt $LK
mutate "hunt: settings without a lock"   $S/nav_store.py '    with store_lock\(store_path\):\n        settings = _save_settings' '    if True:\n        settings = _save_settings' pyt $LK
mutate "hunt: temporary file is left"    $S/nav_store.py '            os.unlink\(tmp\)' '            pass' pyt $LK
mutate "hunt: busy store stops register" $S/nav_store.py 'except \(OSError, StoreBusy\) as exc:' 'except OSError as exc:' pyt $LK
mutate "hunt: full disk hides notes"     $S/nav_store.py 'if not reading:' 'if True:' pyt $DM
mutate "hunt: full disk hides a failure" $S/nav_store.py 'if not reading:' 'if False:' pyt $DM
mutate "hunt: torn line eats the next"   $S/nav_store.py 'if self._torn\(\):' 'if False:' pyt $DM
mutate "hunt: small file limit"          $S/nav_store.py 'MAX_FILE_BYTES = 5_000_000' 'MAX_FILE_BYTES = 4_000_000' pyt $DM
mutate "hunt: choices not checked"       $S/nav_decisions.py '\(raw if isinstance\(raw, list\) else \[\]\)' '(raw or [])' pyt $DM
mutate "hunt: infinity is a time"        $S/nav_decisions.py ' and math.isfinite\(number\)' '' pyt $DM
mutate "hunt: deep store blocks"         $S/nav_store.py 'except \(\*BAD_JSON, TypeError\):' 'except (ValueError, TypeError):' pyt $DM
mutate "hunt: half emoji accepted"       $S/nav_store.py 'if mend_text\(text\) != text:' 'if False:' pyt $DM
mutate "hunt: tool deletes notes"        $S/nav_engine.py ', kinds=nav_store.HISTORY_KINDS' '' pyt $DM
mutate "hunt: panel cuts answers"        $S/nav_decisions.py 'MAX_CHOICE = 200' 'MAX_CHOICE = 120' pyt $ND
mutate "hunt: panel cuts questions"      $S/nav_decisions.py 'MAX_TEXT = 2000' 'MAX_TEXT = 400' pyt $ND

# -- the second bug hunt of 2026-12-23 --------------------------------------------------------
AM=$T/test_api_modules.py
mutate "hunt 2: old helper is kept"      $S/dashboard/plugin_api.py 'module is not None and stamp == kept' 'module is not None' pyt $AM
mutate "hunt 2: load without a lock"     $S/dashboard/plugin_api.py '    with _load_lock:' '    if True:' pyt $AM $LK
mutate "hunt 2: half a copy stops it"    $S/dashboard/plugin_api.py '            if module is None:\n                raise\n' '            raise\n' pyt $AM
mutate "hunt 2: switch off keeps it"     $S/nav_store.py 'if change.get\("catch_questions"\) is False:' 'if False:' pyt $CS
mutate "hunt 2: switch off takes all"    $S/nav_store.py 'if not \(it.get\("auto"\) and waiting\(it, now\)\)\]' 'if it["kind"] == "note"]' pyt $CS
mutate "hunt 2: any setting takes it"    $S/nav_store.py 'if change.get\("catch_questions"\) is False:' 'if not change.get("catch_questions"):' pyt $CS
mutate "hunt 2: late hook leaves one"    $S/nav_engine.py 'if found and not _catching\(\):' 'if False:' pyt $CS
mutate "hunt 2: health guesses"          $S/dashboard/plugin_api.py 'raise HTTPException\(status_code=503, detail="the state' 'return {"ok": True, "api_version": 1, "engine_active": False}\n        raise HTTPException(status_code=503, detail="the state' pyt $AM
mutate "hunt 2: navctl rm deletes notes" $S/navctl.py 'if not args.note and store.find_live' 'if False and store.find_live' pyt $T/test_engine_backend.py
mutate "hunt 2: rm finds no note either" $S/navctl.py 'kinds=nav_store.KINDS if args.note else nav_store.HISTORY_KINDS' 'kinds=nav_store.HISTORY_KINDS' pyt $T/test_engine_backend.py
mutate "hunt 2: no reason for the block" $S/nav_store.py '"blocked_by": next\(\(name for name in OLD_ENGINE_PLUGINS if name in on\), None\)' '"blocked_by": None' pyt $T/test_engine_stage3.py

# -- the trail keeps the answers (2026-12-24) ----------------------------------------------------
TA=$T/test_trail_answers.py
mutate "trail: close drops the reply"    $S/nav_store.py 'if item\["replies"\]:' 'if False:' pyt $TA
mutate "trail: newest is the next one"   $S/nav_store.py 'answer or item\["replies"\]\[0\]' 'answer or item["replies"][-1]' pyt $TA
mutate "trail: every chat gets it"       $S/nav_store.py 'for item in items_of_chats\(items, chats\):' 'for item in items:' pyt $TA
mutate "trail: switch not read in lock"  $S/nav_store.py 'if load_settings\(self.path\)\["catch_questions"\] is not True:' 'if False:' pyt $TA
mutate "trail: switch off keeps words"   $S/nav_store.py '(waiting\(it, now\)\)\]\n)            _forget_words\(items\)' 'waiting(it, now))]\n            pass' pyt $TA
mutate "trail: clear keeps words"        $S/nav_store.py '(expired just now\n)            _forget_words\(items\)' 'expired just now\n            pass' pyt $TA
mutate "trail: secret is kept"           $S/nav_store.py 'mentions_secret\(text\) or _redactor\(\)[^\n]*' 'mentions_secret(text):' pyt $TA
mutate "trail: cut without a mark"       $S/nav_store.py '\.rstrip\(\) \+ SHORTENED' '' pyt $TA
mutate "trail: machine text is a reply"  $S/nav_engine.py 'platform not in REPLY_PLATFORMS or _finite_turn\(\) or _automatic' '_finite_turn() or _automatic' pyt $TA
mutate "trail: script is a reply"        $S/nav_engine.py 'platform not in REPLY_PLATFORMS or _finite_turn\(\) or _automatic' 'platform not in REPLY_PLATFORMS or _automatic' pyt $TA
mutate "trail: notice is a reply"        $S/nav_engine.py 'or _finite_turn\(\) or _automatic\(user_message\)\n' 'or _finite_turn()\n' pyt $TA
mutate "trail: a button is a reply"      $S/nav_engine.py 'if parse_marker\(text\):' 'if False:' pyt $TA
mutate "trail: a quote is typed"         $S/nav_links.py 'if text.startswith\(_QUOTE_START\):' 'if False:' pyt $TA
mutate "trail: a skill is typed"         $S/nav_links.py ' or _LABEL_RE.search\(text\)' '' pyt $TA
mutate "trail: a list of bad platforms"  $S/nav_engine.py 'platform not in REPLY_PLATFORMS' 'platform in NO_CLICK_PLATFORMS' pyt $TA
mutate "trail: any sender is Desktop"    $S/nav_engine.py 'return bool\(row\) and all\([^\n]*' 'return bool(row)' pyt $TA
mutate "trail: any name is Desktop"      $S/nav_engine.py '\{"name": "hermes-desktop", "kind": "desktop"\}' '{"kind": "desktop"}' pyt $TA
mutate "trail: any kind is Desktop"      $S/nav_engine.py '\{"name": "hermes-desktop", "kind": "desktop"\}' '{"name": "hermes-desktop"}' pyt $TA
mutate "trail: no list is fine"          $S/nav_engine.py 'return bool\(row\) and all' 'return all' pyt $TA
mutate "trail: hidden prompt is a reply" $S/nav_engine.py '            or row.get\("display_kind"\)\):' '            ):' pyt $TA
mutate "trail: caption of Hermes"        $S/nav_links.py 'text in _CAPTIONS or ' '' pyt $TA
mutate "trail: joined text is a notice"  $S/nav_links.py 'if _MIXED_RE.match\(opening\):' 'if False:' pyt $TA
mutate "trail: restart note is a reply"  $S/nav_links.py 'if _AUTOMATIC_RE.match\(opening\) and not _USER_SKILL_RE.match\(opening\):' 'if False:' pyt $TA
mutate "trail: failed gate is a reply"   $S/nav_links.py 'standing goal\|Checking' 'standing goal\]|Checking' pyt $TA
mutate "trail: blocker check is a reply" $S/nav_links.py '\|Checking the blocker on your paused goal\\\]' '' pyt $TA
mutate "trail: lists show the words"     $S/nav_store.py ' if key != "replies"' '' pyt $TA
mutate "trail: any reply is the answer"  $S/nav_store.py 'event\["answered"\] = answer is not None' 'event["answered"] = True' pyt $TA
mutate "trail: mark takes the first"     $S/nav_store.py 'dict\(answer or item\["replies"\]\[0\]\)' 'dict(item["replies"][0])' pyt $TA
mutate "trail: another chat marks"       $S/nav_store.py 'if \(item.get\("ref"\) or \{\}\).get\("session"\) not in \(chats or \(\)\):' 'if False:' pyt $TA
mutate "trail: true is a number"         $S/nav_store.py 'type\(number\) is int and ' '' pyt $TA
mutate "trail: mark without a reply"     $S/nav_decisions.py 'reply is not None and event' 'event' pyt $TA
mutate "trail: long note"                $S/nav_engine.py 'in items\[:nav_questions.MAX_QUESTIONS\]' 'in items' pyt $TA
mutate "trail: note without a message"   $S/nav_engine.py 'still = \[it for it in noted if it\["id"\] not in gone\]' 'still = [it for it in store.list() if it["replied"]]' pyt $TA

mutate "trail: a branch goes on"         $S/nav_links.py '"_branched_from", ' '' pyt $TA
mutate "trail: a delegated chat goes on" $S/nav_links.py '"_delegate_from", ' '' pyt $TA
mutate "trail: a reset goes on"          $S/nav_links.py ', "_reset_from"' '' pyt $TA
mutate "trail: a tool run goes on"       $S/nav_links.py 'if child.get\("source"\) == "tool":' 'if False:' pyt $TA
mutate "trail: any mark is a fork"       $S/nav_links.py 'marks.get\(mark\) == parent' 'marks.get(mark)' pyt $TA
mutate "trail: unreadable marks go on"   $S/nav_links.py 'RecursionError\):\n        return True' 'RecursionError):\n        return False' pyt $TA

mutate "trail: separator cuts the trail"   $S/nav_decisions.py '\.split\("\\n"\)' '.splitlines()' pyt $TA
mutate "trail: separator cuts the history" $S/nav_store.py 'part.read_text\(encoding="utf-8", errors="replace"\)\.split\("\\n"\)' 'part.read_text(encoding="utf-8", errors="replace").splitlines()' pyt $TA
mutate "trail: separator doubles a click"  $S/nav_store.py 'fh.read\(\).decode\("utf-8", errors="replace"\)\.split\("\\n"\)' 'fh.read().decode("utf-8", errors="replace").splitlines()' pyt $TA
mutate "trail: separator cuts the import"  $S/nav_import.py '\.split\("\\n"\)' '.splitlines()' pyt $TA

mutate "trail: clear leaves a set-aside file" $S/nav_store.py '(            _forget_words\(items\)\n)            self._drop_set_aside\(\)\n            for path' '            _forget_words(items)\n            for path' pyt $TA
mutate "trail: off leaves a set-aside file"   $S/nav_store.py '            self._drop_set_aside\(\)\n\n' '\n' pyt $TA
mutate "trail: off needs a store file"        $S/nav_store.py 'if not self.path.parent.exists\(\):\n            return\n        with \(self._open' 'if not self.path.exists():\n            return\n        with (self._open' pyt $TA
mutate "trail: off hides a full disk"         $S/nav_store.py '\(self._open if locked else self._locked\)\(\)' '(self._open if locked else self._locked)(reading=True)' pyt $TA

mutate "trail: a mention is kept"        $S/nav_store.py 'if not text or mentions_secret\(text\) or' 'if not text or' pyt $TA
mutate "trail: a code is no secret"      $S/nav_store.py ' or \(_CODE_WORD_RE.search\(text\) and _CODE_DIGITS_RE.search\(text\)\)\)' ')' pyt $TA
mutate "trail: any key in a word counts" $S/nav_store.py '\(\?<!\[a-z\]\)\(\?:pwd' '(?:pwd' pyt $TA
mutate "trail: address not checked"      $S/nav_store.py ', redact_url_credentials=True' '' pyt $TA
mutate "trail: changed button is kept"   $S/nav_store.py 'if typed and mentions_secret\(typed\) and' 'if False and' pyt $TA
mutate "trail: button text is withheld"  $S/nav_store.py ' and typed not in \(live or \{\}\).get\("choices", \(\)\):' ':' pyt $TA
mutate "trail: check with no question"   $S/nav_store.py 'if not any\(it\["kind"\] in HISTORY_KINDS for it in items_of_chats\([^\n]*' 'if False:' pyt $TA

mutate "trail: unknown chat marks"       $S/nav_store.py 'not in \(chats or \(\)\):' 'not in chats if chats is not None else False:' pyt $TA
mutate "trail: rm needs no chat id"      $S/navctl.py 'if args.answered_by is not None and not here:' 'if False:' pyt $TA
mutate "trail: cleared one is in the note" $S/nav_engine.py ' if it\["id"\] not in gone\]' ']' pyt $TA

git diff --quiet && echo "tree restored"
echo "TOTAL caught=$CAUGHT miss=$MISS other=$OTHER"
