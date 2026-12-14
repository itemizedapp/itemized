# Design

## Context

Itemized currently models physical package sizes on `products` and `variants` using three mutually exclusive measurement dimensions (`volume`, `weight`, and `length`), each stored as a nullable `*_value REAL` and `*_unit TEXT` column pair (`internal/db/migrations/001_initial.sql`). Measurement validation lives in `internal/domain/domain.go`, unit-price normalization in `internal/domain/price.go`, catalog/workflow/shopping/price-hint persistence and comparison in `internal/api/{catalog,workflows,shopping,store_price}.go`, LLM UPC extraction in `internal/llm/llm.go`, and shared frontend input/formatting controls in `web/src/components/MeasurementFields.tsx` and `web/src/utils/currency.ts`.

See `proposal.md` for motivation and GitHub issue #54 for scope.

## Goals / Non-Goals

**Goals:**
- Introduce `count` as a 4th mutually exclusive measurement dimension on `products` and `variants` with a single canonical unit (`"ct"`), achieving full parity across DB, domain validation, unit pricing, cross-store price comparison, REST APIs, LLM UPC classification, web UI, and docs.
- Keep all existing `volume`, `weight`, and `length` records, API contracts, and unmeasured products/variants backward-compatible.

**Non-Goals:**
- Adding multiple count units or aliases (`dozen`, `pair`, `pack`, `rolls`, `pods`, `sheets`)—users enter `12 ct` directly.
- Changing inventory item `quantity` semantics (which counts discrete tracked inventory containers/units rather than items inside a package).
- Backfilling or auto-migrating existing unmeasured products.

## Decisions

1. **Additive SQLite Schema (`internal/db/migrations/018_count_measurement.sql`)**
   - **Decision**: Add nullable `count_value REAL` and `count_unit TEXT` columns to both `products` and `variants` via `ALTER TABLE ... ADD COLUMN`.
   - **Rationale**: Mirrors the existing `volume_*`, `weight_*`, and `length_*` column pairs in `001_initial.sql`, keeps the migration zero-downtime and reversible in practice, and requires no data backfill.
   - **Alternatives considered**: A normalized `measurement_type`/`measurement_value`/`measurement_unit` refactor across existing columns would break existing SQL queries, tests, and JSON contracts for no functional gain.

2. **Single Canonical Count Unit (`"ct"`)**
   - **Decision**: Define `ValidCountUnits = map[string]bool{"ct": true}` in `internal/domain/domain.go` and `MEASUREMENT_UNITS.count = ["ct"]` in `web/src/components/MeasurementFields.tsx`.
   - **Rationale**: Avoids proliferation of container-specific unit labels (`pods`, `rolls`, `bags`) or conversion ambiguity (`dozen` vs `12 ct`) and makes unit-price normalization exact: `normalizeCount(val, "ct") -> (val, "ct")`.
   - **Alternatives considered**: Supporting `"dozen"` alongside `"ct"` was rejected in issue #54 in favor of keeping the model minimal (`12 ct`).

3. **Domain Validation & Unit Pricing Consistency**
   - **Decision**: Extend `domain.Measurement` with `CountValue *float64` (`json:"count_value"`) and `CountUnit *string` (`json:"count_unit"`), validate via `hasPair` + `ValidCountUnits[*m.CountUnit]`, update the multi-dimension error message to `"only one measurement type (volume, weight, length, or count) may be set"`, and add `count` checks in `hasPositiveMeasurement` and `CalculateUnitPrice` (`internal/domain/price.go`).
   - **Rationale**: Keeps validation and unit-price behavior identical across all 4 dimensions (`*m.CountValue > 0` required for `EffectiveMeasurement` / `CalculateUnitPrice`; `nil` unit price returned when zero or unset).

4. **Complete API & Price-Comparison Surface**
   - **Decision**: Wire `count_value` and `count_unit` through `Product`, `Variant`, `productInput`, `scanProduct`, `selectProductCols`, `listVariantsWithBarcodes`, `insertProduct`, `handleUpdateProduct`, `handleCreateVariant`, and `handleUpdateVariant` in `internal/api/catalog.go`; wire `variant_count_value` and `variant_count_unit` through `handlePurchaseWorkflow` (`internal/api/workflows.go`) and `variantBarcodeInput`, `resolveOrCreateVariantAndBarcodesTx`, `handleAddShoppingCartItem`, and `handleUpdateShoppingCartItem` (`internal/api/shopping.go`); and include `v.count_value, v.count_unit, p.count_value, p.count_unit` in `loadShoppingPriceHintRows` and `buildProductPriceHistory` (`internal/api/store_price.go`).
   - **Rationale**: Ensures every code path that creates, edits, or compares product/variant measurements supports `count` uniformly. `compareShoppingPricePoints` already compares `*reference.unitPriceUnit == *candidate.unitPriceUnit`, so `"ct"` vs `"ct"` compares by `"unit_price"` while `"ct"` vs `"oz"` or unmeasured automatically skips comparison.

5. **LLM UPC Classification Prompt & Guard**
   - **Decision**: Update `buildPromptWithContext` in `internal/llm/llm.go` to permit `"count"` for `product_unit_type` and `"ct"` for `product_unit` with concise guidance for piece/pack-count items (e.g., eggs, pods, rolls, bags, tablets), and add `case "count": return domain.ValidCountUnits[*unit]` to `isValidMeasurementTuple`.
   - **Rationale**: Enables automatic count extraction on barcode scans while guaranteeing invalid units emitted by an LLM (such as `"dozen"` or `"eggs"`) are safely discarded before reaching the client.

6. **Centralized Frontend Measurement Handling**
   - **Decision**: Extend `MeasurementType`, `HasMeasurement`, `MEASUREMENT_UNITS`, `measurementFromEntity`, `measurementFromLLM`, `measurementToPayload`, `measurementToVariantWorkflowPayload`, `formatMeasurement`, and `<option value="count">Count</option>` in `web/src/components/MeasurementFields.tsx`, and add `count_value` / `count_unit` to `Variant` and `Product` in `web/src/api.ts`.
   - **Rationale**: `ProductFormPage`, `ProductDetailPage`, `VariantModal`, `PurchaseItemForm`, `AddItemModal`, `ScannerDrawer`, and `CartReviewModal` all share `MeasurementFields.tsx` helpers. `formatUnitPrice` in `web/src/utils/currency.ts` already falls back to the raw unit string (`UNIT_LABEL_MAP["ct"] ?? "ct"` → `"$0.25 / ct"`), so no formatter rewrite is needed.

## Risks / Trade-offs

- **TypeScript fixture updates** → Adding non-optional nullable `count_value: number | null` and `count_unit: string | null` to `Product` and `Variant` in `web/src/api.ts` will require updating existing mock fixtures in frontend test files (`*.test.tsx`); `npm --prefix web run build` and Vitest will catch any missed fixture immediately.
- **LLM ambiguity on dual-labeled packages** → Packages showing both piece count and weight/volume (e.g., trash bags or pods) may cause the LLM to pick either `"count"` or `"weight"`/`"volume"`; prompt guidance steers piece-count household goods toward `"count"` (`"ct"`), and the user can always override it in the expandable `Measurement (Optional)` controls.

## Migration Plan

- `internal/db/migrations/018_count_measurement.sql` runs automatically at server startup via `internal/db` migration tracking. Existing `products` and `variants` rows receive `NULL` for `count_value` and `count_unit` with zero impact on existing data.
- Rollback (if ever needed prior to recording count data) only requires reverting application code; existing queries ignore unused nullable columns.
