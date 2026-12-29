# Tasks

## 1. Typed Settings Extraction (`internal/api/settings.go`)

- [x] 1.1 Move settings handlers (`handleGetSettings`, `handleUpdateSettings`, `handleTestLLMSettings`, and `llmFeatureProbeResult`) from `internal/api/server.go` into `internal/api/settings.go`, replace the untyped `map[string]any` in `handleUpdateSettings` with a typed `settingsPatch` struct backed by `json.RawMessage` field helpers, and split logic into `checkSettingsAccessGuards`, `buildSettingsUpdatePlan`, and `applySettingsUpdatePlan`. Verify with `go test ./internal/api -run 'TestSettings|TestOIDC|TestEnv|TestDisableEnvFallback|TestLLM|TestNotification'`.
- [x] 1.2 Add `internal/api/settings_test.go` covering typed `settingsPatch` decoding (nullable `default_printer_id`, strict `update_check_enabled` bool, bounded `audit_interval_days`, bool/string `oidc_force` & `oidc_auto_provision`, int/string `due_date_average_count`, ignored unknown keys, and HTTP `422` on wrong field types). Verify with `go test ./internal/api -run TestSettingsPatch`.

## 2. Split `internal/api/catalog.go` by Resource

- [x] 2.1 Move category types, helpers, and CRUD handlers into `internal/api/categories.go`, and location types, helpers, CRUD handlers, and `handlePrintLocationLabel` into `internal/api/locations.go`. Verify with `go test ./internal/api -run 'TestCategory|TestLocation'`.
- [x] 2.2 Move variant/barcode types, query helpers, and CRUD handlers into `internal/api/variants.go`, and product merge, naming context, and LLM reclassification handlers into `internal/api/products_reclassify.go`. Verify with `go test ./internal/api -run 'TestVariant|TestBarcode|TestMerge|TestReclassify'`.
- [x] 2.3 Move `handleBulkProducts` and `handleBulkUpdateProducts` into `internal/api/products_bulk.go` decomposing `handleBulkUpdateProducts` into `parseBulkProductUpdateFields`, `loadAndValidateBulkProductsTx`, and `applyBulkProductUpdateTx`; decompose `loadProductRows` in `internal/api/catalog.go` into `lookupExactBarcodeProductIDs`, `loadFuzzySearchNameIndexes`, and `matchAndRankProducts`. Verify with `go test ./internal/api -run 'TestProductsBulk|TestBulkProducts|TestSearch|TestVariantSearch|TestLocationScoped'`.

## 3. Decompose Large Item and Workflow Handlers

- [x] 3.1 Decompose `handleUpdateItem` and `handleBulkUpdateItems` in `internal/api/items.go` into focused parse/load/tx-apply helpers while preserving `BeginTx` before DB reads and strictly post-commit cleanup, forecast reload, printing, and SSE. Verify with `go test ./internal/api -run 'TestUpdateItem|TestBulkUpdate|TestConcurrent|TestCustomField|TestPartialStock'`.
- [x] 3.2 Decompose `handlePurchaseWorkflow` in `internal/api/workflows.go` into `validatePurchaseWorkflowRequest`, `resolveOrCreatePurchaseProductTx`, and `insertPurchasedItemsTx`, keeping automatic `due_on_date` calculation inside `tx` and printing/SSE/cleanup post-commit. Verify with `go test ./internal/api -run 'TestPurchase|TestDisableDueDate'`.

## 4. Verification

- [x] 4.1 Run `go test ./...`, `go test -race -timeout 60s ./internal/api -run TestConcurrent`, `go vet ./...`, `gopls check` on modified/added Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and `./itemized`). Fix any diagnostics or failures reported.

## Workflow follow-up

- No `changelog.d/` fragment is needed per `.agents/rules/changelog.md` because this is an internal-only refactor with zero user-visible, API, or operational changes.
- Archive `refactor-api-handlers-and-typed-settings` with `/openspec-archive-change` once implemented and verified.
