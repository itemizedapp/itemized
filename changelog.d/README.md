# Changelog Fragments

Do not edit `CHANGELOG.md` directly in feature or fix commits. Place one Markdown file per user-visible change under the matching section directory:

- `Security/` — security fixes and hardening
- `Added/` — new features or configuration options
- `Changed/` — changes in existing functionality
- `Removed/` — removed features or options
- `Fixed/` — bug fixes

## Format

Start with a bold lead-in bullet (`- **Title.** Description.`). Append an indented `Upgrade note:` line if the change adds a SQLite migration, new environment variable, or operator step:

```markdown
- **OIDC group role mapping.** Map OIDC claim values to Admin or Member roles under Settings → OIDC.
  Upgrade note: Adds optional `OIDC_ADMIN_GROUP` environment variable; existing setups require no changes.
```

`make release-prepare VERSION=x.y.z` compiles these files into `CHANGELOG.md` and deletes them on final releases.
