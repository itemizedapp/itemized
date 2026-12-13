---
trigger: model_decision
description: Changelog fragment rules for itemized. Apply whenever finishing a user-visible feature, bug fix, breaking change, security fix, or archiving an OpenSpec change in openspec/changes/.
---

# Changelog Fragments (`changelog.d/`)

Do **not** edit `CHANGELOG.md` directly during feature, fix, or OpenSpec work. `CHANGELOG.md` is assembled exclusively by `make release-prepare`.

## When to Add a Fragment

Add a fragment under `changelog.d/` whenever a change affects users, self-hosters, API consumers, or security—including before running `openspec archive` on a completed change.

Skip a fragment only for internal-only changes with zero external impact (pure refactors, test-only additions, CI tweaks, or developer doc edits).

## File Location & Naming

Place one Markdown file in the matching Keep a Changelog section directory:

- `changelog.d/Security/<kebab-name>.md`
- `changelog.d/Added/<kebab-name>.md`
- `changelog.d/Changed/<kebab-name>.md`
- `changelog.d/Removed/<kebab-name>.md`
- `changelog.d/Fixed/<kebab-name>.md`

Use the OpenSpec change name for `<kebab-name>` when archiving an OpenSpec change (e.g., `changelog.d/Added/zebra-zsb-ipp-printing.md`).

## Entry Format

Write 1–2 plain, user-facing sentences starting with a bold lead-in bullet:

```markdown
- **Batch expiration updates.** Select multiple products from Inventory to update due dates or move locations in one action.
```

## Upgrade-Note Callouts

If the change introduces any of the following, append a second indented line prefixed with `Upgrade note:` so `/release-prepare` surfaces it at the top of the release notes:

- A SQLite schema migration or data format change
- A new, renamed, or deprecated environment variable or Instance Configuration key
- Any manual step required for Docker Compose, Home Assistant App, Unraid, or reverse-proxy setups

Example:

```markdown
- **OIDC group role mapping.** Map OIDC claim values to Admin or Member roles under Settings → OIDC.
  Upgrade note: Adds optional `OIDC_ADMIN_GROUP` environment variable; existing single-role setups require no changes.
```
