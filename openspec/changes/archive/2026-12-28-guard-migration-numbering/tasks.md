# Tasks

## 1. Migration Numbering Guardrail & Documentation Comment

- [x] 1.1 Add a filename/prefix validator helper and `TestMigrationFilenamesAndUniquePrefixes` in `internal/db/db_test.go` verifying that every entry in `migrationsFS` under `migrations/` is a non-directory matching `^\d{3}_[a-z0-9_]+\.sql$` and has a strictly unique 3-digit numeric prefix except for the exact two-file grandfather allowlist (`024_category_default_location.sql` and `024_user_language.sql`), plus subtests exercising the helper on duplicate non-`024` prefixes, a third `024_` file, a renamed `024_` file, and invalid filenames. Verify with `go test ./internal/db/...`.
- [x] 1.2 Add a concise comment in `internal/db/db.go` near `migrationsFS` / `Migrate` noting that `024_category_default_location.sql` and `024_user_language.sql` shipped in `v1.20.0+` and must not be renamed because `schema_migrations` keys on full filenames. Verify the comment is clear and `internal/db/migrations/` files remain untouched.

## 2. Verification

- [x] 2.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`). Fix any diagnostics or failures reported.

## Workflow follow-up

- No `changelog.d/` fragment is needed per `.agents/rules/changelog.md` because this is an internal test and comment guardrail with zero user-visible, API, schema, or operational changes.
- Archive `guard-migration-numbering` with `/openspec-archive-change` once implemented and verified.
