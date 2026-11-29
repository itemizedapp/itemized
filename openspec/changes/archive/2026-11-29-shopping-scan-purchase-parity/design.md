# Design

## Context

See `proposal.md` for motivation and `specs/shopping-mode/spec.md` for behavioral requirements.

Currently, `web/src/components/ScannerDrawer.tsx` implements the canonical **Purchase** mode flow (persistent `BarcodeScanner`, OpenFoodFacts lookup + opt-in LLM classification via `/api/upc/lookup` and `/api/upc/classify`, auto-matching existing products with `"Create new product instead"`, inline `"Search existing products to attach this barcode..."`, live similar-product suggestions, inline category/location creation, measurements, and collapsible `Variant & Barcode Details` with scan-into-field capture). Meanwhile, `web/src/components/shopping/ShoppingPurchaseModal.tsx` uses a separate two-step wizard that hides the scanner once an item is selected, parses `/api/upc/lookup` with an outdated response shape (`upc.title`/`upc.brand` instead of `upc.result`), skips `/api/upc/classify`, and lacks the Purchase-mode form controls.

Importantly, the backend endpoint `POST /api/shopping/sessions/{id}/cart` (`internal/api/shopping.go`) already supports the full Purchase-mode payload (`new_product` with `default_due_days`, `use_average_for_due_date`, and product measurements; `variant_id`/`variant_name`; `variant_*` measurements; `barcode`/`barcode_quantity`; `second_barcode`/`second_barcode_quantity`; plus Shopping Mode's `purchased_on_date`, `due_on_date`, `going_to_freezer`, `notes`, and `label_print_mode`).

## Goals / Non-Goals

**Goals:**
- Refactor `ShoppingPurchaseModal` so **Scan / Add Item** (`scan_or_search`) mirrors `ScannerDrawer` Purchase mode in layout, lookup/classification pipeline, inline matching, and form controls, while preserving Shopping Mode's staged-cart behavior (`going_to_freezer`, pre-populated due dates, `Purchased Date`, `Notes`, `Label Mode`, no immediate inventory commit or label print).
- Keep tap-to-buy (`target.kind === "product"`) and cart-item editing (`target.kind === "edit_cart"`) clean and consistent with the refreshed Purchase-mode form styling without forcing a scanner header when the user explicitly tapped a shopping-list or cart row.
- Share or align the UPC lookup + LLM classification request types/helpers so `ScannerDrawer` and `ShoppingPurchaseModal` cannot drift on API response shapes again.

**Non-Goals:**
- Changing `ScannerDrawer` Purchase mode behavior or adding Shopping Mode tabs to `ScannerDrawer`.
- Adding a per-purchase `Location` override for existing products in Shopping Mode (Shopping Mode intentionally assigns each product's `default_location_id` at checkout commit and handles put-away location overrides in Transfer Mode).
- Modifying backend API schemas or database tables (all required fields are already implemented in `handleAddShoppingCartItem`).

## Decisions

### 1. Single-Surface Inline Layout for `scan_or_search` vs. Focused Form for `product` / `edit_cart`
- **Decision**: When `ShoppingPurchaseModal` is opened with `initialTarget.kind === "scan_or_search"`, render the persistent `BarcodeScanner` (`active`, `allowQrCodes`, `defaultCameraEnabled={isMobileDevice()}`) at the top of the modal body, with status/error banners, UPC/LLM lookup banners, `Matching Products` list, and the inline `Confirm & Add: <name>` / `Create Product & Add to Cart` form card rendered directly below it—matching `ScannerDrawer`. When opened directly with `initialTarget.kind === "product"` (tap-to-buy from list) or `"edit_cart"`, omit the top `BarcodeScanner` and render the form card directly.
- **Post-submit behavior**: In `scan_or_search` mode, submitting `Add to Cart (N)` updates the session via `onSessionUpdated`, resets the scan/form sub-state, displays a confirmation banner (`Added N × <Product Name> to cart`), and keeps the modal open ready for the next scan (matching `ScannerDrawer`). In `product` and `edit_cart` modes, submitting updates the session and calls `onClose()`.
- **Alternatives considered**:
  - *Embedding `ScannerDrawer` with a `shoppingSessionId` prop*: Rejected because `ScannerDrawer` is ~1,900 lines covering five modes (`purchase`, `consume`, `open`, `transfer`, `inventory`) and would become harder to maintain with Shopping Mode's `going_to_freezer`, `Purchased Date`, `Notes`, `edit_cart`, and cart-staging API differences.
  - *Closing the modal after every scan in `scan_or_search`*: Rejected because in a store aisle users often scan multiple items consecutively; keeping the modal open with a confirmation banner mirrors `Scan & Action` and avoids reopening the camera each time.

### 2. Shared UPC Lookup + Classification Helper (`web/src/utils/upcLookup.ts`)
- **Decision**: Extract typed request/response helpers for `POST /api/upc/lookup` (`{ found, result?: { title, description?, measurement? } }`) and `POST /api/upc/classify` into a small shared module (e.g., `web/src/utils/upcLookup.ts`) used by both `ShoppingPurchaseModal` and `ScannerDrawer` (or at minimum by `ShoppingPurchaseModal` with exact parity to `ScannerDrawer`). Use `lookupSeqRef` sequence counters and `userEditedNameRef` / `userEditedCatRef` / `userEditedProdMeasRef` / `userEditedVarMeasRef` refs in `ShoppingPurchaseModal` so late responses never clobber newer scans or manual user edits.
- **Rationale**: Prevents the exact response-shape bug (`upc.title` vs `upc.result.title`) from recurring and guarantees identical OpenFoodFacts + LLM behavior across both screens.

### 3. Unified Inline Matching & Variant/Barcode Handling
- **Decision**: Replace the old `"New Product" / "Attach to Existing"` tab toggle and flat `<select>` dropdown with `ScannerDrawer`'s inline pattern:
  - When an unknown numeric barcode triggers lookup/classification and `clsRes.matched_product` is returned, automatically select that existing product (`Confirm & Add: <name>`) and display the emerald `"Matched existing product: <name>"` banner with `"Create new product instead"`.
  - When creating a new product for a scanned barcode, show the `"Search existing products to attach this barcode..."` input above the form (debounced query to `/api/products?status=all&q=...` populating `Matching Products`), and show live debounced `"Similar existing products"` under the `Product name` input while typing.
  - Selecting any product from `Matching Products` or `Similar existing products` switches the form to `Confirm & Add: <name>` while **preserving** `purchaseBarcode`, `variantName`, `variantMeasurement`, etc., so submitting attaches the barcode/variant to that existing product and stages it in the cart.
  - When typing in the top `BarcodeScanner` input (non-barcode text), preserve live search suggestions in the `Matching Products` style plus a `Create new product "<query>"` button, and also support pressing `Go`/Enter to search (opening the create form if 0 hits).
  - Include the collapsible `Variant & Barcode Details` section (auto-expanded on unknown barcodes, collapsed on known barcodes/products) with: existing variant `<select>` when an existing product has variants and no new barcode is being attached, `Variant name` input, `Primary barcode` + scan-into-field capture + `Primary pack quantity`, `Second barcode (optional)` + scan-into-field capture + `Second pack quantity`, and `Variant Measurement (Optional)`.

### 4. Preserving Shopping Mode Specifics in the Purchase Form
- **Decision**: Keep all Shopping Mode-specific behavior intact inside the refreshed form card:
  - **Existing products**: Compact grid with `Quantity`, `Purchased Date`, `Due Date`, and `Label Mode` (when `printersEnabled`), plus the `Going to freezer` checkbox card (with freeze due-date preview) and `Notes (optional)`. Due date auto-computes from `purchasedOn`, `goingToFreezer`, `calculated_due_days`/`default_due_days`, and `default_due_days_on_freeze` unless manually edited.
  - **New products**: 2-column grid matching `ScannerDrawer` (`Product name` + live similar products, `Category` with inline `onCreate`, `Default Location` with inline `onCreate` and `showFreezerOption`, `Default due days` + `Use rolling average for due date`, `Product Measurement (Optional)`), followed by the Shopping Mode cart grid (`Quantity`, `Purchased Date`, `Due Date`, `Label Mode`), `Going to freezer` (auto-synced when `Default Location` changes), `Notes (optional)`, and `Variant & Barcode Details`.
  - **Inline Category / Location Creation**: Mirror `ScannerDrawer`'s `handleCreateCategory` and `handleCreateLocation` (posting to `/api/categories` and `/api/locations`, updating local `createdCategories`/`createdLocations` state, and invalidating React Query caches).
  - **Submit Button**: Full-width indigo button inside the form card: `Add to Cart (${quantity})` (or `Save Changes` for `edit_cart`), disabled when required fields (`category` or `default_location` for new products) are missing or while saving.

## Risks / Trade-offs

- **Existing tests relying on previous button/label text** → Audit `web/src/pages/ShoppingPage.test.tsx` (e.g., `Bananas.*Select`, `Due Date` label, `Going to freezer`, `Add to Cart`) and ensure accessible labels remain clear and tests are updated cleanly for the new inline Purchase-mode UI.
- **Scan-into-field (`scanTarget`) interaction with `BarcodeScanner`** → When `scanTarget` is `"primary_barcode"` or `"second_barcode"`, intercept the next `onScan` event to populate that barcode input and show a status message instead of resolving a new product, identical to `ScannerDrawer`.
- **Two-component drift over time** → Sharing the typed UPC lookup/classify helper minimizes drift in API contracts while keeping `ShoppingPurchaseModal` decoupled from `ScannerDrawer`'s non-purchase modes.
