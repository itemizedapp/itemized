# Proposal

## Why

Products and variants currently support three mutually exclusive measurement dimensions (`volume`, `weight`, and `length`). Many common household staples—such as eggs, dishwasher pods, paper towel rolls, and trash bags—are sold by piece count rather than weight or volume, preventing users from recording pack sizes or comparing normalized per-count unit prices across pack sizes and stores (GitHub issue #54).

## What Changes

- Add nullable `count_value REAL` and `count_unit TEXT` columns to `products` and `variants` via additive SQLite migration `internal/db/migrations/018_count_measurement.sql`, using a single minimal unit `"ct"` (no separate `"dozen"` unit; users enter `12 ct`).
- Extend `domain.Measurement`, `domain.ValidCountUnits`, `domain.ValidateMeasurement`, `domain.EffectiveMeasurement`, and `domain.CalculateUnitPrice` so `count` is accepted as the 4th mutually exclusive measurement dimension alongside `volume`, `weight`, and `length`, and normalized to price per `ct`.
- Support `count_value` / `count_unit` (and `variant_count_value` / `variant_count_unit`) across product, variant, purchase workflow, shopping cart, price history, and shopping price-hint endpoints (`internal/api/catalog.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/store_price.go`).
- Update LLM UPC classification prompts and measurement tuple validation (`internal/llm/llm.go`) so count-based retail packages (e.g., `"12 ct"`, `"18 large eggs"`, `"36 pods"`) can suggest `product_unit_type: "count"` and `product_unit: "ct"`.
- Extend frontend measurement types, `MeasurementFields` (`Count` option with single `ct` unit), formatting, and TypeScript interfaces/tests (`web/src/api.ts`, `web/src/components/MeasurementFields.tsx`, `web/src/utils/currency.test.ts`, and existing form/detail/modal tests).
- Update user and API documentation (`docs/use/inventory-and-expiration.md`, `docs/api.md`) to document `count` (`ct`) measurements and normalized per-`ct` unit prices.

## Capabilities

### New Capabilities
<!-- None; extends existing catalog, price tracking, UPC classification, and web UI capabilities. -->

### Modified Capabilities
- `inventory-catalog`: Add `count` (`count_value`, `count_unit: "ct"`) as the 4th optional mutually exclusive measurement dimension on `Product` and `Variant` across catalog, variant, purchase workflow, and shopping cart endpoints.
- `store-and-price-tracking`: Normalize `count` measurements to canonical per-`ct` unit prices in product price history and cross-store shopping `cheaper_store` deal comparisons, skipping incomparable dimensions.
- `upc-and-classification`: Extend LLM UPC classification prompt and measurement validation to extract `product_unit_type: "count"` with `product_unit: "ct"` for count-packaged retail items.
- `web-ui`: Add `Count` (`ct`) to `MeasurementFields` and measurement formatters, and display/edit `count` measurements and per-`ct` unit prices across product, variant, purchase, and price-history views on desktop and mobile.

## Impact

- **Database**: Additive SQLite migration `internal/db/migrations/018_count_measurement.sql` and migration tests in `internal/db/db_test.go`.
- **Backend**: `internal/domain/domain.go`, `internal/domain/price.go`, `internal/domain/domain_test.go`, `internal/api/catalog.go`, `internal/api/workflows.go`, `internal/api/shopping.go`, `internal/api/store_price.go`, `internal/api/api_test.go`, `internal/api/store_price_test.go`, `internal/llm/llm.go`, `internal/llm/llm_test.go`.
- **Frontend**: `web/src/api.ts`, `web/src/components/MeasurementFields.tsx`, `web/src/utils/currency.test.ts`, and test fixtures/specs across `web/src/pages/*.test.tsx` and `web/src/components/**/*.test.tsx`.
- **Docs**: `docs/api.md`, `docs/use/inventory-and-expiration.md`.
