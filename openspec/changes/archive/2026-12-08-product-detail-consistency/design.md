# Design

## Context

See `proposal.md` for motivation. On the frontend, `web/src/pages/ProductDetailPage.tsx` currently contains one-off inline UI patterns (a `quickAddOne` button, an inline bulk bar above the items table/cards, per-item inline Store/Price and Notes editors, hand-rolled inline variant add/edit forms, and static top banners) that predate standardized components elsewhere in the app (`PurchaseItemForm`, `ProductsBulkBar`, `useMobileDock`, `ModalBackdrop`, `MeasurementFields`, and floating Undo toasts).

On the backend, `handleUpdateItem` (`PATCH /api/items/{id}`) in `internal/api/items.go` already supports partial updates across all item fields, whereas `handleBulkItems` (`POST /api/items/bulk`) only supports single-purpose actions (`consume`, `open`, `transfer`, `update_due_date`, `update_variant`, `print_label`).

## Goals / Non-Goals

**Goals:**
- Reuse existing app primitives (`ModalBackdrop`, `PurchaseItemForm`, `MeasurementFields`, `HierarchySelect`, `StoreSelect`, `useMobileDock`, `currency.ts`, `dueDate.ts`) for `/products/:id` instead of introducing new UI idioms.
- Consolidate single-item and multi-item editing into a single `ItemEditModal` backed by `PATCH /api/items/{id}` (single item) and `POST /api/items/bulk` `action: "update"` (multiple items).
- Keep all existing variant barcode inline management (`Add barcode...` + pack quantity + camera scan modal excluding QR codes) and Price History intact.

**Non-Goals:**
- No barcode scanner strip inside the `/products/:id` Add Item modal (scanner workflows live in `ScannerDrawer`).
- No bulk item deletion action (`Consume` remains the primary stock-removal action).
- No database schema changes or new routes outside `/products/:id`.

## Decisions

### 1. Product-scoped `AddItemModal` wrapping `PurchaseItemForm`
- **Choice**: Extract a dedicated `AddItemModal` component (`web/src/components/products/AddItemModal.tsx`) using `ModalBackdrop` and `PurchaseItemForm` (`destination="immediate"`, `creatingNew={false}`), omitting `BarcodeScanner` from the modal header/body.
- **Why over extending `ScannerDrawer`**: Locking `ScannerDrawer` into a single-product mode would expose the 5-tab scanner mode bar (`Purchase | Consume | Open | Transfer | Inventory`) and camera auto-enable logic when the user is already viewing the target product. `CartReviewModal` demonstrates the clean pattern of wrapping `PurchaseItemForm` directly in a `ModalBackdrop`.
- **Variant ergonomics**: When `variants.length > 0`, `PurchaseItemForm` currently hides `Existing Variant` inside the collapsed `Variant & Barcode Details` disclosure. `AddItemModal` will either surface the `Existing Variant` selector directly above/before the collapsible barcode section (via an optional prop on `PurchaseItemForm` or defaulting `showVariantSection` open when `variants.length > 0`) so picking a variant requires zero extra clicks while keeping barcode/new-variant creation tucked cleanly away.
- **Lifecycle**: Initializes `purchaseLocId` from `product.default_location_id`, syncs `dueOn` via `computeDefaultDueISO` with `purchasedOn` and the selected location's `is_freezer` flag until `dueOn` is manually edited, submits to `POST /api/workflows/purchase`, opens any `pdf_urls`, surfaces `print_warnings`, invalidates inventory queries, and calls `onClose()` immediately (no continuous-add reset loop).

### 2. `ItemsBulkBar` mirroring `ProductsBulkBar`
- **Choice**: Create `web/src/components/ItemsBulkBar.tsx` following the exact layout, breakpoints, and interaction structure of `web/src/components/ProductsBulkBar.tsx`.
- **Layout**:
  - **Desktop (`>= 1024px`, `lg:flex`)**: Sticky bottom floating pill (`sticky bottom-4 z-20 mx-auto hidden w-fit ... lg:flex`) with `Clear` (`X`), `{count} selected:`, **`Consume`** (`amber-600`, `PackageCheck`), **`Edit`** (`indigo-600`, `Pencil`), and conditional **`More`** upward popover (`Open` when any selected item lacks `opened_on_date`, `Reprint Labels` when `printersEnabled`). If neither `Open` nor `Reprint Labels` applies, omit the desktop `More` button.
  - **Mobile / Tablet (`< 1024px`)**: Replace the bottom `Scan` dock via `useMobileDock()` with a 4-column grid (`grid-cols-[4.5rem_1fr_1fr_4.5rem]`): `Clear (N)`, `Consume`, `Edit`, and `More`. Tapping `More` opens an upward bottom sheet containing `Select all (N)` / `Deselect all` and the applicable secondary actions (`Open`, `Reprint Labels`).
- **Selection state hygiene**: Prune `selectedIds` against active `items` (`activeSelectedIds`) so consuming an individual item updates selection counts automatically, set `indeterminate` on the desktop select-all checkbox, highlight selected rows/cards in indigo, and use `h-5 w-5` padded checkboxes (`-m-2 p-2`) on mobile cards matching `ProductsPage`.

### 3. Unified `ItemEditModal` and Partial-Update State Model
- **Choice**: Create `web/src/components/products/ItemEditModal.tsx` accepting `items: Item[]` (length 1 or N), `variants`, `locations`, `stores`, `currencyCode`, plus inline `onCreateLocation` / `onStoreCreated` callbacks.
- **Why over keeping separate inline notes/price micro-editors**: Replacing the inline editors removes duplicated mobile/desktop editing JSX in `ProductDetailPage.tsx` and makes every item field (`Variant`, `Location`, `Purchased Date`, `Opened Date`, `Due Date`, `Store`, `Price`, `Notes`) editable through one consistent form.
- **Multi-item partial-update semantics**:
  - For each field `k`, compute initial consensus across `items`:
    - If all selected items share the exact same value, initialize draft to that value and mark `mixed: false`.
    - If selected items differ, initialize draft to empty/unset and mark `mixed: true` (rendering `"Multiple values (unchanged)"` cue/placeholder).
  - Track `dirtyFields: Set<FieldKey>` (and explicit clears via a per-field Clear button or emptying a single-item field). Only fields in `dirtyFields` are included in the submission payload.
  - **Price & `Each | Total`**: Reuse `parsePriceInputToMinorUnits`, `resolvePriceDraftOnBlur`, and `computeUnitPriceMinorUnits` from `web/src/utils/currency.ts`. When `items.length > 1`, show the `Each | Total` segmented toggle (defaulting to `Each`), dividing `Total` by `items.length` to compute per-item `price_cents`.
  - **Submission**:
    - When `items.length === 1`: send `PATCH /api/items/${items[0].id}` with the dirty fields. Note that `PATCH /api/items/{id}` does not perform freeze/thaw due-date recalculation on `location_id` change—if single-item `location_id` changes without an explicit `due_on_date` change, either route single-item edits with untouched `due_on_date` through `POST /api/items/bulk` (`action: "update"`) or keep `ItemEditModal`'s `Due Date` input explicitly reflecting what the user wants. Routing `items.length > 1` (or all edits from `ItemEditModal`) through `POST /api/items/bulk` (`action: "update"`) ensures uniform freeze/thaw handling and batch label reprints; using `PATCH /api/items/:id` for 1-item edits also preserves direct compatibility with existing single-item API tests. (We can call `PATCH /api/items/:id` for 1 item when `location_id` did not change, or update `due_on_date` / call `bulk` `update` whenever `location_id` changed without a due-date edit, or call `PATCH /api/items/:id` directly for 1 item while letting `ItemEditModal` auto-update or leave `due_on_date` clear—let's check the spec: `product-detail-responsive-ui` states 1-item edits persist via `PATCH /api/items/:id`, while multi-item edits use `POST /api/items/bulk` `action: "update"`.)
    - When `items.length > 1`: send `POST /api/items/bulk` with `action: "update"`, `item_ids`, and `fields` containing only `dirtyFields`.

### 4. Backend `POST /api/items/bulk` `action: "update"`
- **Choice**: Extend `handleBulkItems` in `internal/api/items.go` to accept `Fields json.RawMessage` (decoded into `map[string]any` when `Action == "update"`), using key presence (`_, ok := fields[key]`) to distinguish omitted keys from explicit `null` clears.
- **Supported keys**: `variant_id`, `location_id`, `store_id`, `price_cents`, `purchased_on_date`, `opened_on_date`, `due_on_date`, `notes`.
- **Validation & Atomicity**:
  - Require non-empty `fields` containing only supported keys (reject empty or unsupported keys with HTTP 422).
  - Validate `price_cents` via `patchOptionalPriceCents`, `store_id` via `patchOptionalStoreID`, `location_id` against `locations`, and `variant_id` against `variants` (verifying `variant_id` belongs to the item's product) before applying changes inside a transaction (`s.DB.BeginTx`).
  - If `location_id` is present in `fields` (non-null):
    - If `due_on_date` is **not** in `fields`, apply freeze/thaw due-date calculation (`domain.CalculateTransferDueDate`, matching `transferSingleItem`) and track items whose due date changed for label reprint (`reprintIfDueDateChanged` / `browserBatchPDFURLs`).
    - If `due_on_date` **is** in `fields`, apply the explicit `due_on_date` without overwriting it with freeze/thaw rules.
  - Trim `notes` via `patchTrimmedNullableString` (empty/whitespace becomes `null`).
  - Publish inventory change if `processed > 0`, and return `processed`, `print_warnings`, and `pdf_urls`.

### 5. Standardized `VariantModal` and Card Fixes
- **Choice**: Create `web/src/components/products/VariantModal.tsx` using `ModalBackdrop`, a labeled `Variant Name` input, and `MeasurementFields` (`defaultOpen={Boolean(editingMeasurement.type)}`).
- **Add Variant mode (`variant === null`)**:
  - Embed the shared `BarcodeScanner` at the top of the modal body with `allowQrCodes={false}`, `defaultCameraEnabled={isMobileDevice()}`, and controlled `cameraEnabled` state that auto-pauses after capturing a barcode (mirroring `ScannerDrawer` Purchase mode) and resumes when a row scan button is clicked or the user toggles the camera manually.
  - Maintain a dynamic list of barcode rows (`Array<{ barcode: string; default_quantity: number }>`, starting with one empty row so users can also type a barcode directly or click `+ Add another barcode` for more). Each row matches `PurchaseItemForm`: `[Barcode input + inline ScanBarcode target button]`, `[NumberInput pack qty min=1]`, and a remove button when multiple rows exist.
  - On barcode scan/lookup (via the top `BarcodeScanner` or row lookup):
    - If a row scan target (`scanTargetIndex`) is active, populate that specific row and clear `scanTargetIndex`.
    - Otherwise, call `POST /api/scan/resolve` first: if the barcode already resolves to an existing variant/product, surface a clear conflict warning instead of silently adding a conflicting barcode.
    - If unresolved, populate the first empty barcode row or append a new row. On the first numeric retail barcode (`^\d{6,14}$`) captured before the user has run a lookup, run `lookupUpcBarcode` followed by `classifyUpcProduct` (showing `lookupPhase` status and `upcHint`), pre-filling `name` and `measurement` (auto-opening `MeasurementFields` when a measurement is detected) while respecting `userEditedNameRef` and `userEditedMeasRef` so manual edits are never overwritten. Subsequent barcode scans append additional barcode rows without overwriting `name` or `measurement`.
  - Submit the variant and all non-empty `{ barcode, default_quantity }` rows atomically via `POST /api/products/${product.id}/variants`.
- **Edit Variant mode (`variant !== null`)**: Keep focused on variant `name` + `MeasurementFields` submitting `PATCH /api/variants/${variant.id}`; variant cards continue to manage existing barcode pills and the paired `Add barcode...` / scan / `Qty` / `Add` row (fixing the `Add` button hover contrast `hover:bg-indigo-600 hover:text-white` and keeping `BarcodeScanModal` with `allowQrCodes={false}`).
- **Backend atomic variant + barcodes (`internal/api/catalog.go`)**: Extend `handleCreateVariant` to accept optional `Barcodes []struct { Barcode string; DefaultQuantity int }`, validating trimmed non-empty barcodes (HTTP 422) and inserting the variant and barcodes inside a single SQLite transaction so any `UNIQUE` barcode violation rolls back the variant creation cleanly and returns HTTP 409 Conflict, returning the created `Variant` with its populated `Barcodes` array.

### 6. Floating Toasts, Consume Undo, and Modal `Escape` Handling
- **Floating toasts**: Replace the static top `notice` / `errorMsg` banners on `ProductDetailPage.tsx` with bottom floating toasts matching `ProductsPage.tsx` / `ShoppingPage.tsx` (`fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md ... lg:bottom-6`).
- **Consume Undo**: Single-item and bulk `Consume` show an 8-second Undo toast capturing the consumed `itemIds`; clicking `Undo` sends `PATCH /api/items/${id}` with `{ consumed_on_date: null }` and invalidates queries.
- **Modal `Escape` handling**: `AddItemModal`, `ItemEditModal`, and `VariantModal` register a `keydown` listener on `document` that catches `Escape` and calls `e.stopPropagation()` before closing the modal (respecting busy/submitting state), preventing `Layout.tsx`'s global `Escape` listener from navigating to `/`.

## Risks / Trade-offs

- **Existing tests target retired inline UI** → Several tests in `web/src/pages/ProductDetailPage.test.tsx` currently interact with `Quick Add Item`, inline `Add note` / `Store / price` buttons, and inline top bulk controls (`Transfer to...`, `Bulk due date`, `Set variant...`). Those tests will need to be updated to exercise `+ Add Item` (`AddItemModal`), `ItemsBulkBar` (`Consume`, `Edit`, `More`), `ItemEditModal`, and `VariantModal`.
- **Single-item `location_id` change in `ItemEditModal` via `PATCH /api/items/:id` vs `bulk` `update`** → `PATCH /api/items/:id` updates `due_on_date` only if sent. If a user edits 1 item and changes `Location` to a freezer without touching `Due Date`, `ItemEditModal` can either call `POST /api/items/bulk` (`action: "update"`) when `location_id` changed without `due_on_date` dirty, OR keep single-item `PATCH /api/items/:id` for non-location-only edits. Using `PATCH /api/items/:id` for 1-item edits when `location_id` wasn't changed (or always for 1-item edits if `ItemEditModal` doesn't need freeze/thaw auto-recalc on single-item edit, or using `bulk` `update` for multi-item) — wait: even better, if `ItemEditModal` calls `PATCH /api/items/:id` for 1-item edits, we can preserve `PATCH /api/items/:id` expectations cleanly while `POST /api/items/bulk` (`action: "update"`) handles 2+ items and freeze/thaw transfers. Note that in `ItemEditModal` for 1 item, `Due Date` is already visible and editable right next to `Location`.
- **Mobile bottom dock overlap with floating toasts** → Positioning toasts at `bottom-[calc(4.5rem+env(safe-area-inset-bottom))]` on mobile (`lg:bottom-6` on desktop) matches `ProductsPage.tsx` and `ShoppingPage.tsx` so toasts sit cleanly above both the `Scan` dock and the `ItemsBulkBar` mobile dock.
