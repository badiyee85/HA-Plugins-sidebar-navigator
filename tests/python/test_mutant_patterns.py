"""The desktop mutation checks replace text in plugin.js. A pattern that no longer applies proves nothing, and nobody
sees that until the check runs by hand. This looks only at the patterns; the checks themselves are in tests/live/."""

import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize("script", ["desktop_scope_mutants.py", "desktop_notelink_mutants.py"])
def test_each_mutant_still_applies(script):
    done = subprocess.run([sys.executable, f"tests/live/{script}", "--check"], cwd=ROOT, capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stdout
