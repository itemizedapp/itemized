# Design

## Context

`internal/db/db.go` embeds `migrations/*.sql` via `migrationsFS`, reads the directory with `fs.ReadDir`, filters for `.sql` files, sorts them lexically, and records each applied filename in:

```sql
CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
)
```

Two migrations share the `024_` numeric prefix:
- `024_category_default_location.sql` (shipped in `v1.19.0+`)
- `024_user_language.sql` (shipped in `v1.20.0+`)

Both have been applied in production databases across `v1.20.0`–`v1.25.0`. Neither depends on the other, and `025`–`029` do not depend on `users.language`. See `proposal.md` — Why for the motivation behind keeping both files untouched.

## Goals / Non-Goals

**Goals:**
- Fail `go test ./internal/db/...` whenever a new migration violates naming conventions, introduces a duplicate numeric prefix, or adds a third `024_` migration.
- Reject non-`.sql` files or subdirectories placed inside `internal/db/migrations/`.
- Document in `internal/db/db.go` why the two `024_` files must remain as-is so future contributors and agents do not rename them.

**Non-Goals:**
- Renaming `024_category_default_location.sql` or `024_user_language.sql`.
- Adding a migration alias map or changing runtime behavior in `db.Migrate`.
- Enforcing contiguous numbering (checking uniqueness is sufficient and avoids false friction when rebasing).

## Decisions

### 1. Leave Both `024_` Migrations Untouched

**Rationale:** `schema_migrations.version` stores full filenames, so keeping both files has zero risk to existing upgrades or rollbacks and adds zero runtime code to `db.go`.

**Alternatives considered:**
- *Rename `024_user_language.sql` to `030_user_language.sql` with a static alias map in `db.Migrate`*: Safe for upgrades and rollbacks if the old row is preserved, but carries permanent compatibility glue in `db.go` for a purely cosmetic issue and places `030_` out of chronological order relative to `025`–`029`.
- *Rename `024_user_language.sql` to `024b_user_language.sql` with an alias map*: Preserves lexical ordering, but still requires permanent compatibility glue and breaks the pure `NNN_` prefix pattern.

### 2. Validate Filenames and Prefix Uniqueness in `internal/db/db_test.go`

Add a small validation helper (e.g., `validateMigrationFilenames(names []string) error`) and `TestMigrationFilenamesAndUniquePrefixes` reading `migrationsFS` via `fs.ReadDir(migrationsFS, "migrations")`:
- Fail if any entry in `migrations/` is a directory or does not match `^\d{3}_[a-z0-9_]+\.sql$`.
- Extract the 3-digit prefix (`name[:3]`) and enforce strict uniqueness across all entries, with an exact two-file grandfather allowlist for prefix `"024"`:
  ```go
  var grandfatheredMigrationDuplicates = map[string]map[string]bool{
      "024": {
          "024_category_default_location.sql": true,
          "024_user_language.sql":             true,
      },
  }
  ```
- Under this rule, a duplicate on prefix `"024"` is allowed only when *both* filenames belong to the allowlist. Any third `024_` file (e.g., `024_something_else.sql`), a renamed `024_` file, or any duplicate on another prefix fails the test.
- Also include focused subtests calling the helper directly with synthetic inputs (duplicate non-`024` prefix, third `024_` file, invalid filename casing/format) so the guardrail logic itself is proven.

**Alternative considered:**
- *CI-only shell script*: Duplicates test execution outside `go test ./...`, easier to bypass locally when authoring migrations. Keeping it in `internal/db/db_test.go` runs automatically everywhere.

### 3. Document the Historical `024_` Pair in `internal/db/db.go`

Add a concise comment directly above `migrationsFS` (or inside `Migrate`'s doc comment) stating that `024_category_default_location.sql` and `024_user_language.sql` shipped in `v1.20.0+` and must not be renamed because `schema_migrations` keys on full filenames.

## Risks / Trade-offs

- **[Two `024_` files remain in `internal/db/migrations/`]** → Acceptable cosmetic trade-off compared to permanent alias logic in `db.go`. If `itemized` ever migrates to an integer-keyed migration tool (e.g., `goose` or `golang-migrate`), an explicit alias/cutover can be designed at that point.
- **[`024_` allowlist could accidentally hide a regression if checked loosely]** → Mitigated by checking exact filename membership per grandfathered prefix and exercising the helper with a third `024_` file in unit tests.
