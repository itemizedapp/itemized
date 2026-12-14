# Tasks

## 1. Database & Domain

- [x] 1.1 Add additive SQLite migration `internal/db/migrations/018_count_measurement.sql` adding `count_value REAL` and `count_unit TEXT` to `products` and `variants`, add migration verification tests in `internal/db/db_test.go`, and verify `go test ./internal/db/...` passes.
- [x] 1.2 Extend `internal/domain/domain.go` (`ValidCountUnits = map[string]bool{"ct": true}`, `CountValue`/`CountUnit` on `Measurement`, 4-dimension `ValidateMeasurement` exclusivity and validation) and `internal/domain/price.go` (`hasPositiveMeasurement`, `CalculateUnitPrice`, `normalizeCount`), add unit tests in `internal/domain/domain_test.go`, and verify `go test ./internal/domain/...` passes.

## 2. Backend API, Price Comparison & LLM Classification

- [x] 2.1 Wire `count_value` and `count_unit` across `Product`, `Variant`, `productInput`, SQL queries, and CRUD handlers in `internal/api/catalog.go`, and wire `variant_count_value` and `variant_count_unit` across `internal/api/workflows.go` (`handlePurchaseWorkflow`) and `internal/api/shopping.go` (`variantBarcodeInput`, `resolveOrCreateVariantAndBarcodesTx`, `handleAddShoppingCartItem`, `handleUpdateShoppingCartItem`).
- [x] 2.2 Wire `count_value` and `count_unit` into `loadShoppingPriceHintRows` and `buildProductPriceHistory` in `internal/api/store_price.go` so product price history and cross-store shopping `cheaper_store` deal hints normalize and compare count-measured variants per `ct` (and skip incomparable dimensions).
- [x] 2.3 Update `isValidMeasurementTuple` and `buildPromptWithContext` in `internal/llm/llm.go` to support `product_unit_type: "count"` and `product_unit: "ct"` for count-based retail packages.
- [x] 2.4 Add Go API and LLM tests in `internal/api/api_test.go`, `internal/api/store_price_test.go`, and `internal/llm/llm_test.go` covering product/variant/purchase/cart count CRUD, HTTP 422 validation errors (invalid unit, incomplete pair, multi-dimension), per-`ct` unit prices, cross-store count pack comparison, incomparable dimension skipping, and LLM prompt/validation; verify `go test ./internal/api/... ./internal/llm/...` passes.

## 3. Web UI & Documentation

- [x] 3.1 Add `count_value` and `count_unit` to `Variant` and `Product` in `web/src/api.ts`, and extend `web/src/components/MeasurementFields.tsx` (`MeasurementType`, `HasMeasurement`, `MEASUREMENT_UNITS`, `measurementFromEntity`, `measurementFromLLM`, `measurementToPayload`, `measurementToVariantWorkflowPayload`, `formatMeasurement`, and `<option value="count">Count</option>`).
- [x] 3.2 Update existing frontend TypeScript test fixtures (`ProductDetailPage.test.tsx`, `ProductFormPage.test.tsx`, `ProductsPage.test.tsx`, `QrActionPage.test.tsx`, `SearchPage.test.tsx`, `Scanner.test.tsx`, `VariantModal.test.tsx`, `CartReviewModal.test.tsx`) and add frontend unit/component tests covering `MeasurementFields` (`Count` selection, `ct` auto-select, LLM prefill, payload serialization, formatting), `formatUnitPrice` with `"ct"` in `web/src/utils/currency.test.ts`, and Product Detail / Variant / Product Form count display and editing; verify `npm --prefix web test` and `npm --prefix web run build` pass.
- [x] 3.3 Update `docs/api.md` and `docs/use/inventory-and-expiration.md` to document `count` (`ct`) measurements and normalized per-`ct` unit prices, verifying API and documentation checks pass.

## 4. Verification, Build, Docs & Changelog

- [x] 4.1 Run `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `npm --prefix web test`, and `make build` (rebuilding `web/dist` and the `itemized` binary), followed by `make docs-screenshots && make docs-build` (regenerating light and dark screenshots and rebuilding docs), confirming zero errors or diagnostics.
- [x] 4.2 Add a changelog fragment at `changelog.d/Added/add-count-unit-of-measure.md` following `.agents/rules/changelog.md` (with an indented `Upgrade note:` line noting additive SQLite migration `018_count_measurement.sql`), and verify with `make release-check`.
