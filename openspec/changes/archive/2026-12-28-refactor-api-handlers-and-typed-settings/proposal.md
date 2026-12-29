# Proposal

## Why

A maintainability review of `internal/api/` flagged several readability bottlenecks: `catalog.go` has grown to ~3,538 lines, `handleUpdateSettings` in `server.go` spans 344 lines and decodes an untyped `map[string]any`, and five other handlers (`handlePurchaseWorkflow`, `handleBulkUpdateProducts`, `loadProductRows`, `handleUpdateItem`, `handleBulkUpdateItems`) run 260–325 lines each.

This change is Wave 3 of the three-wave plan (Security → Concurrency → Maintainability). It improves code structure inside `package api` with zero API, database, or behavioral changes, backed by the test suite hardened in Waves 1 and 2.

## What Changes

- **Extract typed settings handlers (`internal/api/settings.go`):**
  - Move `handleGetSettings`, `handleUpdateSettings`, `handleTestLLMSettings`, and their helpers out of `internal/api/server.go`.
  - Replace the untyped `map[string]any` in `handleUpdateSettings` with a typed `settingsPatch` struct preserving 100% wire compatibility (nullable `default_printer_id`, bool/string `oidc_force` and `oidc_auto_provision`, int/string `due_date_average_count`, and ignored unknown keys).
  - Decompose `handleUpdateSettings` into focused access-guard, validation, and apply helpers.
- **Split `internal/api/catalog.go` by resource (all within `package api`):**
  - `categories.go` — `Category` types, hierarchy helpers, and CRUD handlers.
  - `locations.go` — `Location` types, hierarchy helpers, CRUD handlers, and `handlePrintLocationLabel`.
  - `variants.go` — `Variant` and `Barcode` types, query helpers, and CRUD handlers.
  - `products_reclassify.go` — product merge, naming context, and LLM reclassification handlers.
  - `products_bulk.go` — `handleBulkProducts` and decomposed `handleBulkUpdateProducts`.
  - `catalog.go` — slimmer core product types, decomposed `loadProductRows`, stats, CRUD, and null helpers.
- **Decompose remaining large item and workflow handlers:**
  - Break `handleUpdateItem` and `handleBulkUpdateItems` (`internal/api/items.go`) and `handlePurchaseWorkflow` (`internal/api/workflows.go`) into focused validate/tx/post-commit helpers while preserving every Wave 2 transaction and post-commit invariant verbatim.
- **Explicitly unchanged:** `internal/api/shopping.go` and the two `024_` SQLite migration filenames (renaming applied migrations breaks existing `schema_migrations` tables on upgrade).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None (`skip_specs: true` — pure internal refactor with zero observable behavior change).

## Impact

- **Backend:** `internal/api/server.go`, new `internal/api/settings.go` and `internal/api/settings_test.go`, `internal/api/catalog.go` split into `categories.go`, `locations.go`, `variants.go`, `products_reclassify.go`, and `products_bulk.go`, plus helper extraction inside `internal/api/items.go` and `internal/api/workflows.go`.
- **Database / Docs / Frontend / Dependencies:** None. No `changelog.d/` fragment is required per `.agents/rules/changelog.md` because there is zero user-visible, API, or operational change.
