# AGENTS.md: Sidebar Navigator (ha-sidebar-navigator)

Local operating contract for `HA-Plugins-sidebar-navigator`.

## Purpose
One plugin for Hermes Desktop: every chat of every agent in one list, projects and a timeline, live status, tags, saved views and bulk actions, plus Decisions (what waits on the user) and Notes.
- One product. Extend it, and cut no feature. `docs/FEATURES-ONE.md` lists every feature with its test, and a row does not disappear without the owner's decision.
- Before a new feature, check upstream `main` and the plugin catalogue for the same feature. Record the result.

## GitHub identity
- **Repository:** `badiyee85/HA-Plugins-sidebar-navigator` (public).
- Always commit and push with the `badiyee85` GitHub identity. Never push with another GitHub identity.
- Write no private name in code, tests, docs or commit messages: no person, agent, host, proxy or gateway name. The pre-push guard checks each outgoing commit. `tests/python/test_engine_navigator.py` checks the tree against the same list.

## Layout and boundaries
- One plugin folder, `desktop-plugin/`, with one `plugin.yaml`. The catalogue `subdir` and the install command point at it, so do not rename it.
  - Desktop half: `desktop/plugin.js`. It is static ESM and is not compiled. Imports: only `@hermes/plugin-sdk`, `react` and `react/jsx-runtime`.
  - Server half: `__init__.py`, `nav_*.py`, `navctl.py`, `dashboard/`. No third-party package, except FastAPI in `dashboard/plugin_api.py`. Guard every import of a Hermes module.
- Engine data: `<Hermes home>/navigator-decisions/`. Do not move it, and do not put the plugin id in its name.
- Marks (tags, pins, colours, unread marks, saved views) live only in `ctx.storage`. A write that Desktop dropped is an error. An old copy goes only after the new one was read back.
- Question catching reads chat text. It is off by default. Every hook that looks at chat text checks the setting first.
- Text goes to the model provider only after a consent dialog, except the fixed instructions of the agent and the short note about its own open questions.
- While an older engine plugin is enabled (`ha-pad` or the 2.0.0 preview), the engine registers nothing.
- Theme: only Hermes theme CSS variables. Never a colour literal.
- The plugin never updates itself and never loads remote code.

## Catalogue rules
1. `hermes plugins validate desktop-plugin` must pass. The declared tools and hooks must match what `register()` registers.
2. Two-phase pin: push the release commit first, then open a one-file pull request on `NousResearch/hermes-agent` that changes `version`, `sha` and the banner URL. The `sha` is the full 40-character commit hash.
3. Keep the disclosure in the catalogue entry true to the code.
4. A catalogue pull request is public work. It needs the owner's yes.

## Release and documentation flow
1. Same change, same commit: a commit that changes `desktop-plugin/` also changes `CHANGELOG.md`. `.githooks/pre-commit` refuses it otherwise. Do not use `--no-verify`.
2. Conventional Commits, one logical change for each commit.
3. Update as far as the change touches them: `desktop-plugin/plugin.yaml` and `desktop-plugin/dashboard/manifest.json` (the same version), `CHANGELOG.md`, `PROJECT.md`, `README.md`, `docs/FEATURES-ONE.md` and `plugin-catalog/ha-sidebar-navigator.yaml`.
4. Run the gate (see Tests).
5. Push the repository first. Never force-push published history. Then compare `git rev-parse HEAD origin/main`.
6. Tag the release on the commit that you will pin.
7. Say in the docs what stays stale: screenshots, and claims about the official Desktop that you did not check again.

## Learned rules
- **Never call `session.usage` from a poll or a loop.** Hermes also refreshes the Nous account on that call. Read cache warmth from the `session.usage` and `message.complete` events.
- **Count the cost of a backend call at its source.** The live harness counts portal calls (`gw.portalCalls()`). A new call in a loop needs a counted test and a control that moves the counter.
- **Never use `session.set_hidden` for Archive.** A hidden chat is in neither list.
- **Do not resume and close a chat for Archive.** The close marks the chat ended, and `hermes sessions prune` selects ended chats.
- **`busyBySession` is keyed by runtime id.** Ask the gateway (`session.active_list`) which chats run.

## Tests
- Node: `node --loader ./tests/loader.mjs --test tests/*.test.mjs` from the repository root.
- Python: `uv run --no-project --with pytest --with fastapi --with httpx python -m pytest -p no:cacheprovider tests/python`.
- Mocked tests prove what the plugin sends. `tests/live-backend.test.mjs` proves that the real gateway accepts it. A new backend call needs a live test. A visible feature needs one mutation check: break it, see a named test fail, restore it.
- Do not give the owner a build to find backend failures. Verify against the real gateway first.
