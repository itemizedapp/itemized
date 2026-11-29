# Proposal

## Why

The Shopping Mode **Scan / Add Item** modal (`ShoppingPurchaseModal`) currently diverges sharply from the **Purchase** mode of **Scan & Action** (`ScannerDrawer`): it hides the scanner behind a two-step view, parses `/api/upc/lookup` with the wrong response shape (`upc.title` instead of `upc.result.title`), skips `/api/upc/classify` LLM normalization and automatic existing-product matching, and omits Purchase-mode conveniences such as inline existing-product search, live similar-product suggestions, measurements, pack quantities, second barcodes, and inline category/location creation. Bringing Shopping Mode's **Scan / Add Item** experience into close parity with **Scan & Action** Purchase mode—while preserving Shopping Mode's staged-cart, `going_to_freezer`, and checkout-deferred label-printing requirements—gives users one consistent, faster scanning workflow across the app.

## What Changes

- **Persistent scanner & inline Purchase-mode layout in Shopping Mode**: Keep the unified `BarcodeScanner` (`"Scan barcode or type to search..."` + Go + Camera) visible at the top of the **Scan / Add Item** modal while displaying lookup status banners, matching products, and the `Confirm & Add` / `Create Product & Add to Cart` form inline below—matching `Scan & Action` Purchase mode. After staging an item from Scan / Add mode, reset the scan/form sub-state, display a confirmation status banner, and keep the scanner open for rapid consecutive scans (while tap-to-buy and edit-cart flows continue to close on submit).
- **Full OpenFoodFacts UPC lookup + LLM classification pipeline**: When scanning an unrecognized numeric barcode in Shopping Mode, run the same two-phase pipeline as `Scan & Action` Purchase mode (`POST /api/upc/lookup` reading `result.title`/`description`/`measurement`, followed by `POST /api/upc/classify` when configured). Show lookup/classification status banners, auto-match to an existing household product when `matched_product` is returned (with a `"Create new product instead"` toggle), and respect user-edited field guards and request sequence cancellation.
- **Inline matching & duplicate prevention**: Replace the separate `"New Product" / "Attach to Existing"` toggle and flat dropdown with `Scan & Action`'s inline `"Search existing products to attach this barcode..."` search input, `Matching Products` list, and live debounced `"Similar existing products"` suggestions while typing a new product name.
- **Purchase-mode form parity with Shopping Mode specifics**:
  - Support new-product fields matching Purchase mode: product name, category `HierarchySelect` with inline category creation, default location `HierarchySelect` with inline location creation and freezer option, default due days / `"Use rolling average for due date"`, and `Product Measurement (Optional)`.
  - Provide a collapsible `Variant & Barcode Details` section (expanded by default for unknown barcodes, collapsed for known barcodes/products) with variant selector/name, primary barcode + pack quantity + scan-into-field capture, second barcode + pack quantity + scan-into-field capture, and `Variant Measurement (Optional)`.
  - Preserve all Shopping Mode specifics: stage to `POST /api/shopping/sessions/{id}/cart` (no immediate inventory commit or printing), pre-populate computed `Due Date`, show the `Going to freezer` toggle with freeze due-date preview, `Purchased Date`, `Label Mode` (when printers are enabled), and `Notes (optional)`, and submit with a full-width `Add to Cart (N)` button.

## Capabilities

### New Capabilities

_(None)_

### Modified Capabilities

- `shopping-mode`: Update the Shopping Mode Scan / Add Item purchasing requirements to specify Purchase-mode parity—persistent top scanner, OpenFoodFacts UPC lookup and opt-in LLM classification with automatic existing-product matching, inline matching/similar-product suggestions, collapsible variant/barcode/measurement details, inline category/location creation, and Shopping-Mode-specific cart staging behavior.

## Impact

- **Frontend**: `web/src/components/shopping/ShoppingPurchaseModal.tsx` (primary refactor), optional shared UPC lookup/classification helper under `web/src/utils/` (or hook) to keep `ScannerDrawer.tsx` and `ShoppingPurchaseModal.tsx` aligned, and `web/src/pages/ShoppingPage.tsx` (passing/handling updated props if needed, removing any unused duplicate barcode-modal purchase branch if obsolete).
- **Backend**: No backend API changes required—`POST /api/shopping/sessions/{id}/cart` in `internal/api/shopping.go` already accepts `new_product` (including `default_due_days`, `use_average_for_due_date`, and product measurements), `variant_name`, `variant_*` measurements, `barcode`, `barcode_quantity`, `second_barcode`, `second_barcode_quantity`, `purchased_on_date`, `due_on_date`, `going_to_freezer`, `notes`, and `label_print_mode`.
- **Tests**: Update and expand Vitest coverage in `web/src/pages/ShoppingPage.test.tsx` (and/or dedicated `ShoppingPurchaseModal.test.tsx`) to verify UPC lookup, LLM classification auto-match + `"Create new product instead"`, inline existing-product attachment, variant/barcode/measurement payloads, consecutive scans, and Shopping Mode freezer/due-date rules.
