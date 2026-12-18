# Tasks

## 1. Domain Unit Mapping & Conversion

- [x] 1.1 Implement `PreferredUnitPriceUnit` and per-dimension base-factor conversion tables in `internal/domain/price.go`, updating `UnitDimension`, `ConvertUnitPrice`, and `CalculateUnitPrice` to normalize against the product default measurement's mapped unit (when in the same dimension) or the entry's own mapped unit, and verify with `go test ./internal/domain/...`
- [x] 1.2 Update and expand unit tests in `internal/domain/domain_test.go` covering human-scale preservation (`lb`, `kg`, `gal`, `l`, `qt`, `pt`, `cup`, `yd`, `short_ton`), tiny-unit scaling (`mg`/`g` → `100g`, `ml` → `100ml`, `tsp`/`tbsp` → `fl_oz`, `mm`/`cm` → `m`, `in` → `ft`), product-default anchoring across variants and systems, no-default fallback, arbitrary same-dimension conversions, and cross-dimension rejections, and verify `go test ./internal/domain/...` passes

## 2. Backend Price History, Shopping Hints & Demo Seed Verification

- [x] 2.1 Verify `computeProductPriceHistory` and `buildShoppingPriceHints` in `internal/api/store_price.go` inherit the updated `CalculateUnitPrice`/`ConvertUnitPrice` behavior for both product-default and no-default (latest-purchase fallback) products, and add/update API tests in `internal/api/` covering `Beef, Ground`-style (`1 lb` default), `Milk, Whole`-style (`1 gal` default + `64 fl_oz` variant), `Pasta`-style (`16 oz` default + `500 g` latest variant staying in `oz`), and no-default mixed-unit products falling back to the latest purchase's mapped unit; verify `go test ./internal/api/...` passes
- [x] 2.2 Verify demo seeding and assertions in `internal/demo/demo_test.go` pass with the updated unit-price units via `go test ./internal/demo/...`

## 3. Frontend Formatting & Summary Card Alignment

- [x] 3.1 Export `formatUnitLabel` from `web/src/utils/currency.ts` (handling `fl_oz`, `100g`, `100ml`, `short_ton`, and pass-through units) and reuse it in `formatUnitPrice`, `web/src/components/products/PriceHistorySection.tsx`, and `web/src/components/products/PriceHistoryChart.tsx`; update `web/src/utils/currency.test.ts` and verify `npm test -- currency` (in `web/`) passes
- [x] 3.2 Update `renderSummaryPriceContent` in `web/src/components/products/PriceHistorySection.tsx` to prefer `comparable_unit_price_cents`/`comparable_unit_price_unit` when present so `Last Purchase` and `Lowest Price` share one unit on no-default mixed-unit products; add/update component tests in `web/src/pages/ProductDetailPage.test.tsx` and verify `npm test` (in `web/`) passes

## 4. Documentation

- [x] 4.1 Update the unit pricing bullet in `docs/use/inventory-and-expiration.md` to explain that unit prices normalize to the product's default measurement unit (preserving human-scale units like `lb`, `kg`, `gal`, `l`, `oz`, `fl oz`, and `ct` while scaling tiny units like `g` → `100 g` and `ml` → `100 ml`, or using the latest purchase's unit when no product default is set), and verify `make docs-build` updates generated docs cleanly

## 5. End-to-End Verification & Changelog

- [x] 5.1 Run full verification: `go test ./...`, `go vet ./...`, `gopls check` on modified/all Go files, `npm test` (in `web/`), `make docs-build` (without regenerating screenshots), and `make build`, confirming all checks pass with zero diagnostics
- [x] 5.2 Add `changelog.d/Changed/unit-price-default-unit.md` following `.agents/rules/changelog.md` describing the normalized unit-price improvement, and verify formatting with `make release-check`
