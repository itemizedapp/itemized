# Proposal

## Why

Itemized currently queries `https://world.openfoodfacts.org/api/v2/product/<barcode>.json` without `product_type=all`, which restricts retail barcode lookups to food products and misses non-food household goods, personal care/cosmetic items, and pet products cataloged in OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts. Appending `product_type=all` allows a single lookup request to resolve barcodes across the Open Facts family of databases.

## What Changes

- Append `?product_type=all` to the OpenFoodFacts v2 product lookup URL in `internal/upc` so barcode queries cover OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts.
- Configure bounded HTTP redirect handling in `internal/upc` to safely follow 302 redirects across trusted Open Facts sibling domains (`openfoodfacts.org`, `openbeautyfacts.org`, `openproductsfacts.org`, `openpetfoodfacts.org`) while rejecting redirects to untrusted external hosts.
- Parse `product.product_type` (with final redirect host fallback) in `internal/upc` and include an optional `source` field on `LookupResult` (`OpenFoodFacts`, `OpenProductsFacts`, `OpenBeautyFacts`, or `OpenPetFoodFacts`).
- Update the Purchase scanner UI and `formatUpcHint` helper to display source-attributed lookup banners (defaulting to `OpenFoodFacts` when `source` is absent) and multi-database loading/not-found copy (`Looking up barcode in Open Facts...` and `Barcode not found in Open Facts databases. Pick an existing product or create a new one.`).
- Update user and developer documentation (`docs/configure/upc-and-ai.md`, `docs/use/barcode-scanning.md`, `docs/architecture.md`, `docs/contributing/packages.md`, `docs/get-started/demo-mode.md`) and regenerate in-app Help and `README.md`.

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `upc-and-classification`: Expand direct retail barcode lookup to query across OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts via `product_type=all`, validate sibling-domain redirects against an allowlist, and return optional `source` attribution.
- `barcode-scanning`: Update Purchase unknown-barcode lookup loading/not-found messaging and source-attributed hint banner for multi-database Open Facts lookups.

## Impact

- **Backend**: `internal/upc/upc.go`, `internal/upc/upc_test.go` (no database migrations, no new environment variables, backward-compatible `LookupResult` JSON).
- **Frontend**: `web/src/utils/upcLookup.ts`, `web/src/components/ScannerDrawer.tsx`, `web/src/components/Scanner.test.tsx`.
- **Documentation & Generated Assets**: `docs/` Markdown pages plus regenerated `web/src/generated/help/index.ts` and `README.md`.
- **Release Metadata**: `changelog.d/Changed/expand-openfacts-upc-lookup.md`.
