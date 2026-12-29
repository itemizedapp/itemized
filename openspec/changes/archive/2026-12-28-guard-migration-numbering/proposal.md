# Proposal

## Why

Two embedded SQLite migrations share the `024_` numeric prefix: `024_category_default_location.sql` (shipped in `v1.19.0`) and `024_user_language.sql` (shipped in `v1.20.0`). Both have shipped across `v1.20.0`–`v1.25.0`. Because `db.Migrate` keys `schema_migrations` by full filename and sorts lexically, renaming either file naively breaks upgrades for existing databases, while renaming with an alias map introduces permanent runtime compatibility glue for a purely cosmetic issue.

Instead, we should keep both `024_` files untouched and add an automated test guardrail plus a brief source comment so duplicate migration prefixes can never be introduced again and future contributors or agents do not attempt a breaking rename.

## What Changes

- Leave `internal/db/migrations/024_category_default_location.sql` and `internal/db/migrations/024_user_language.sql` unchanged.
- Add a unit test in `internal/db/db_test.go` (`TestMigrationFilenamesAndUniquePrefixes`) verifying that every embedded entry in `migrations/` is a `.sql` file matching `^\d{3}_[a-z0-9_]+\.sql$` and has a strictly unique 3-digit numeric prefix, with an explicit allowlist grandfathering only `024_category_default_location.sql` and `024_user_language.sql` so a third `024_` file or any new duplicate fails `go test`.
- Add a brief comment in `internal/db/db.go` near `migrationsFS` / `Migrate` documenting that both `024_` files intentionally remain as-is because they shipped in `v1.20.0+` and `schema_migrations` tracks full filenames.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None (`skip_specs: true` — pure internal test/comment guardrail with zero user-visible, API, schema, or runtime behavior change).

## Impact

- **Backend tests & comments:** `internal/db/db_test.go` and `internal/db/db.go` only.
- **Database / API / Frontend / Docs / Dependencies:** None. No `changelog.d/` fragment is required per `.agents/rules/changelog.md` because there is zero user-visible, API, schema, or operational change.
