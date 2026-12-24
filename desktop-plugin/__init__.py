"""Sidebar Navigator, server half.

* ``dashboard/plugin_api.py``: the REST API. ``/decisions`` still reads Pad's files read-only
  (unchanged); ``/engine/...`` serves this plugin's own decision engine.
* ``nav_engine.py``: the decision engine ported from Pad (hooks and the ``navigator_decision``
  tool). It stays OFF while an older engine is enabled (the ``ha-pad`` plugin, or the 2.0.0
  preview of this plugin), so this half registers nothing until that plugin is disabled.
"""


def register(ctx):
    try:
        from . import nav_engine
    except ImportError:  # loaded as a plain module (tests)
        import nav_engine  # type: ignore[no-redef]
    return nav_engine.register(ctx)
