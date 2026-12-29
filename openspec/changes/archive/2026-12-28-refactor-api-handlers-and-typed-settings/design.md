# Design

## Context

See [proposal.md](proposal.md) for the maintainability audit findings. Key constraints:

- `internal/docsverify/packages_test.go` verifies top-level `internal/*` directories against `docs/architecture.md` and `docs/contributing/packages.md`. Splitting files within `package api` keeps package boundaries intact with zero doc-table churn.
- All Wave 1 security headers / proxy-trust logic and Wave 2 transaction-atomicity invariants (`BeginTx` before reads, `*With(ctx, tx, ...)` helpers, post-commit printing/SSE/media cleanup) must be preserved verbatim.
- `PATCH /api/settings` callers include existing frontend panels and tests that send mixed JSON representations (e.g., `oidc_force` as bool or string, `due_date_average_count` as number or string, `default_printer_id` as integer or `null`, and unknown keys ignored).

## Goals / Non-Goals

**Goals:**
- Replace `map[string]any` in `handleUpdateSettings` with a typed `settingsPatch` struct while keeping 100% wire compatibility and preserving HTTP `422` for malformed field values.
- Break `internal/api/catalog.go` (3,538 lines) into cohesive resource-scoped files inside `package api`.
- Decompose the six largest handlers/helpers (`handleUpdateSettings`, `loadProductRows`, `handleBulkUpdateProducts`, `handleUpdateItem`, `handleBulkUpdateItems`, `handlePurchaseWorkflow`) into readable, single-responsibility helpers.

**Non-Goals:**
- Extracting a separate `internal/store` / repository package (Option 2).
- Refactoring `internal/api/shopping.go` or frontend components.
- Renaming the duplicate `024_` SQLite migrations.
- Changing any HTTP status code, JSON shape, or runtime behavior.

## Decisions

### 1. Typed `settingsPatch` decoding in `internal/api/settings.go`

Move `handleGetSettings`, `handleUpdateSettings`, `handleTestLLMSettings`, and settings helpers (`llmFeatureProbeResult`, `validateDefaultPrinterSelection`, etc.) from `internal/api/server.go` to `internal/api/settings.go`.

Decode `PATCH /api/settings` into a typed `settingsPatch` struct where each field is a `json.RawMessage` (preserving presence detection and allowing validation helpers to return HTTP `422` instead of `json.Unmarshal`'s `400` on wrong field types) parsed via small typed helpers:
- `parsePatchString(raw json.RawMessage, field string) (value string, present bool, err error)` — ignores explicit `null`, rejects non-strings with `422`.
- `parsePatchBool(raw json.RawMessage, field string) (value bool, present bool, err error)` — strict bool (`update_check_enabled`), rejects non-bools with `422`.
- `parsePatchNullablePosInt64(raw json.RawMessage, field string) (value *int64, present bool, err error)` — explicit `null` clears (`default_printer_id`), rejects non-integer or `<= 0` with `422`.
- `parsePatchBoundedInt(raw json.RawMessage, field string, min, max int) (value int, present bool, err error)` — strict integer (`audit_interval_days` in `[0, 3650]`).
- `parsePatchFlexibleBoolString(raw json.RawMessage) (value string, present bool)` — accepts JSON bool or string (`oidc_auto_provision`, `oidc_force`), preserving existing `fmt.Sprintf("%v", v)` semantics.
- `parsePatchFlexibleScalar(raw json.RawMessage) (value string, present bool)` — accepts JSON number, bool, or string (`due_date_average_count`), preserving existing behavior.
- Unknown JSON keys are silently ignored (do NOT call `DisallowUnknownFields()`).

Decompose `handleUpdateSettings` into three focused helpers:
- `checkSettingsAccessGuards(req settingsPatch)` — enforces HA mode OIDC lock and operator `LLMOverride` lock.
- `buildSettingsUpdatePlan(ctx, r, req)` — validates every field, checks `managed`/`env`/`demo` precedence (`409`/`403`/`422`), resolves effective OIDC force state, and produces a typed `settingsUpdatePlan` (`set map[string]string`, `deleteKeys []string`, `tzChanged bool`).
- `applySettingsUpdatePlan(ctx, plan)` — persists deletions and upserts in order and notifies schedule listeners if `tzChanged`.

*Alternative considered:* Direct struct unmarshal into `*string` / `*bool` / `*int64`. Rejected because `decodeJSON` would return HTTP `400` instead of `422` for type mismatches and fail on existing bool-or-string / int-or-string callers.

### 2. Six-file `internal/api/catalog.go` resource split

All files remain in `package api` with identical unexported/exported symbols:
- `categories.go` — `Category`, `listAllCategories`, `listAllCategoriesWith`, `locationExistsWith`, `validateOptionalLocationID`, `resolveCategoryEffectiveDefaultLocationTx`, `resolveProductDefaultLocationTx`, category CRUD handlers, `buildCategoryPath`, `collectDescendantCategoryIDs`.
- `locations.go` — `Location`, `listAllLocations`, `listAllLocationsWith`, `buildLocationPath`, `collectDescendantLocationIDs`, location CRUD handlers, `handlePrintLocationLabel`.
- `variants.go` — `Variant`, `Barcode`, `listVariantsWithBarcodes`, variant and barcode CRUD handlers.
- `products_reclassify.go` — `handleMergeProducts`, `loadCatalogNamingContext`, `handleReclassifySuggest`, `handleReclassifyApply`, and helpers.
- `products_bulk.go` — `handleBulkProducts`, `handleBulkUpdateProducts`, and bulk product helpers.
- `catalog.go` — `Product`, `ProductLocationCount`, `loadProductRows`, `populateProductStats`, `scanProduct`, product CRUD (`list`, `get`, `create`, `update`, `delete`, `toggle-shopping-list`, `print-label`), and null helpers.

### 3. Focused helper decomposition for the remaining 250–325 line functions

Keep control flow flat and readable with pure behavioral equivalence:
- `loadProductRows` (`catalog.go`): extract `lookupExactBarcodeProductIDs`, `loadFuzzySearchNameIndexes`, and `matchAndRankProducts`.
- `handleBulkUpdateProducts` (`products_bulk.go`): extract `parseBulkProductUpdateFields`, `loadAndValidateBulkProductsTx`, and `applyBulkProductUpdateTx`.
- `handleUpdateItem` (`items.go`): extract `parseItemPatchInput` and `applyItemCustomFieldsTx` (keeping `BeginTx` strictly before DB reads and cleanup/forecast/printing/SSE strictly post-commit).
- `handleBulkUpdateItems` (`items.go`): extract `parseBulkItemUpdateFields`, `loadBulkItemUpdatesTx`, and `applyBulkItemUpdatesTx` (keeping `BeginTx` strictly before DB reads and printing/SSE post-commit).
- `handlePurchaseWorkflow` (`workflows.go`): extract `validatePurchaseWorkflowRequest`, `resolveOrCreatePurchaseProductTx`, and `insertPurchasedItemsTx` (keeping automatic `due_on_date` calculation inside `tx` and printing/SSE/cleanup post-commit).

## Risks / Trade-offs

- **Risk:** Moving functions across files in `package api` could accidentally drop a helper or leave unused imports. → **Mitigation:** Go compiler catches missing/duplicate symbols immediately; run `gopls check` across all touched files.
- **Risk:** Subtle behavioral shift in `PATCH /api/settings` validation or `oidc_force` interaction. → **Mitigation:** Add targeted unit tests in `internal/api/settings_test.go` covering every field type, `null` clearing, unknown keys, `409`/`403`/`422` paths, and `oidc_force` auto-reset, and run the entire `internal/api` suite.
- **Risk:** Accidentally introducing an `s.DB` call inside an open `tx` while extracting helpers. → **Mitigation:** Pass `tx *sql.Tx` explicitly to every `*Tx` helper and re-run `go test -race -timeout 60s ./internal/api -run TestConcurrent`.
