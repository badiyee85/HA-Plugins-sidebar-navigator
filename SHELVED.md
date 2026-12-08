# Retired: ha-sidebar-navigator

**Status:** retired on 2026-12-09. The code stays public for reading and reuse.

## Why

Hermes Desktop v1.0.0 now does most of what this plugin did. Nous added the filter menu and sort in August 2026 and the "show all sessions" control in September 2026. This plugin started after the first of those, so it never led on those features. What it still had was tags, saved views, bulk actions and an export. Each of those has a request or a pull request upstream.

The upkeep is also high. The official sidebar code changes every day, and each change can break a plugin that depends on it.

## What to do if you installed it

1. Open **Capabilities, then Plugins** in Hermes Desktop and switch the plugin off.
2. Use the official sidebar. The table in the [README](README.md) shows the matching control for each feature.
3. If you rely on tags, saved views or bulk actions, you will miss them. They are not in Desktop yet. See the open upstream items below.

The plugin cannot warn you inside the app. It never updates itself, and removing it from the catalogue stops all updates. This page is the only notice.

## What you lose

- Colour-coded tags, the tag filter bar and `#tag` search.
- Saved views (a named filter plus list mode).
- Bulk select with tag, move, archive and delete.
- JSON export of a session.
- "New session in a chosen location" (the Where chooser).

Your tags and views live in the plugin's own storage in your Desktop app. We have not tested what happens to them when you switch the plugin off. Switch it off first. Do not delete anything until you are sure you do not need it.

## Where the ideas are going

- Tags: upstream issue #44140 (open). A tags pull request, #117168, also exists upstream.
- Saved views: upstream pull request #86196 (open).
- Bulk select: upstream pull request #162102 (open).

We do not own those. We posted our design notes on #44140 so that the maintainers can use them.

## Reuse

The code is public at https://github.com/badiyee85/HA-Plugins-sidebar-navigator. Take what helps you. The repository has no licence file yet. Until one is added, treat the code as readable, not reusable, and ask first.

## What would reverse this decision

Reopen this plugin only if all three are true:
1. Upstream closes the tags, saved-views and bulk-select requests without building them.
2. A real person still wants those features weekly.
3. Desktop offers a plugin hook that lets a plugin filter the official session list, so the plugin can stay small.
