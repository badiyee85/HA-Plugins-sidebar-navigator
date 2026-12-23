"""Checks documented `hermes plugins install` commands with the REAL Hermes argument parser and source resolver.

Used only by tests/live-backend.test.mjs. Nothing is cloned or installed. argv[1] is a JSON list of commands
(each a list of words after `hermes`), argv[2] is this repository's root. For each command it prints whether the
parser accepts it and, for a Git source, the URL, the subdirectory and whether that directory of this repository
is a plugin (it holds `plugin.yaml`).
"""

import argparse
import contextlib
import io
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.environ["HERMES_AGENT_DIR"])

from hermes_cli.plugins_cmd import _resolve_git_url, _resolve_subdir_within  # noqa: E402
from hermes_cli.subcommands import plugins  # noqa: E402

parser = argparse.ArgumentParser(prog="hermes")
builder = next(getattr(plugins, name) for name in dir(plugins) if name.startswith("build_") and name.endswith("parser"))
builder(parser.add_subparsers(dest="command"), cmd_plugins=lambda args: None)

report = []
for words in json.loads(sys.argv[1]):
    entry = {"command": " ".join(words), "accepted": True, "problem": None}
    errors = io.StringIO()
    try:
        with contextlib.redirect_stderr(errors):
            parser.parse_args(words)
    except SystemExit:
        entry.update(accepted=False, problem=errors.getvalue().strip().splitlines()[-1])
    source = words[2]
    if "/" in source:
        url, subdir = _resolve_git_url(source)
        folder = _resolve_subdir_within(Path(sys.argv[2]), subdir) if subdir else Path(sys.argv[2])
        entry.update(url=url, subdir=subdir, is_plugin=(folder / "plugin.yaml").is_file())
    report.append(entry)
print(json.dumps(report))
