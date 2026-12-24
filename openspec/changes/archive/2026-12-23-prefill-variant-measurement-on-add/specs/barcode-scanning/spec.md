# Spec Delta

## MODIFIED Requirements

### Requirement: Unified scan resolution endpoint
The system SHALL provide `POST /api/scan/resolve` accepting raw scanned input (QR URL on any hostname containing `/go/{i,l,p}/<id-or-uuid>`, bare UUID, or retail barcode string) and returning the resolved entity kind (`item`, `product`, `location`, `barcode`, or `unknown`) with associated unconsumed items. When a scanned product QR URL (`/go/p/<id-or-uuid>`) or bare legacy UUID refers to a product that was merged into another product, `POST /api/scan/resolve` SHALL follow the merge alias and return `{ "kind": "product", "product": <destination-product>, "items": <destination-unconsumed-items> }` so all scanner workflows act against the destination product. When resolving a retail barcode against `barcodes`, the system SHALL first attempt an exact match on the trimmed input; if no exact match exists and the input is a numeric retail barcode (6–14 digits), the system SHALL fall back to matching equivalent leading-zero UPC/EAN/GTIN forms (such as 12-digit UPC-A ↔ 13-digit EAN-13 with a leading `0` ↔ 14-digit GTIN-14 with leading `0`/`00`, and 11-digit UPC-A without a leading `0` ↔ 12-digit UPC-A) and return `{ "kind": "barcode", ... }` with the matched variant and product. For `kind: "barcode"` responses, the system SHALL include an additive `variant` object containing the matched variant's `id`, `product_id`, `name`, and optional measurement fields (`volume_value`, `volume_unit`, `weight_value`, `weight_unit`, `length_value`, `length_unit`, `count_value`, `count_unit`) alongside the existing top-level `variant_id` and `variant_name` fields.

#### Scenario: Resolving a legacy QR URL from an old hostname
- **WHEN** a client sends `{ "input": "https://my.itemizedapp.com/go/i/<legacy-uuid>" }` to `POST /api/scan/resolve`
- **THEN** the system extracts `<legacy-uuid>` regardless of hostname, looks up the item by `legacy_uuid`, and returns `{ "kind": "item", ... }` with the item and product metadata

#### Scenario: Resolving a newly printed integer QR URL
- **WHEN** a client sends `{ "input": "https://itemized.local/go/i/42" }` to `POST /api/scan/resolve`
- **THEN** the system extracts `42`, looks up the item by integer `id`, and returns `{ "kind": "item", ... }` with the item and product metadata

#### Scenario: Resolving an unrecognized retail barcode
- **WHEN** a client sends a retail UPC not present in `barcodes` (under either exact or equivalent leading-zero retail barcode forms)
- **THEN** the system returns `{ "kind": "unknown", "barcode": "<upc>" }`

#### Scenario: Resolving a merged product QR URL by integer ID
- **WHEN** Product A (ID `12`) was merged into Product B (ID `4`) and a client sends `{ "input": "https://itemized.local/go/p/12" }` to `POST /api/scan/resolve`
- **THEN** the system resolves the merge alias and returns `{ "kind": "product", "product": <Product B>, "items": <Product B unconsumed items> }`

#### Scenario: Resolving a merged product legacy UUID via QR URL or bare UUID
- **WHEN** Product A (with `legacy_uuid`) was merged into Product B (ID `4`) and a client sends `{ "input": "https://my.itemizedapp.com/go/p/<product-a-legacy-uuid>" }` or `{ "input": "<product-a-legacy-uuid>" }` to `POST /api/scan/resolve`
- **THEN** the system resolves the merge alias and returns `{ "kind": "product", "product": <Product B>, "items": <Product B unconsumed items> }`

#### Scenario: Resolving a 13-digit EAN-13 scan against a stored 12-digit UPC-A barcode
- **WHEN** a variant has stored barcode `"048121277079"` and a client sends `{ "input": "0048121277079" }` to `POST /api/scan/resolve`
- **THEN** the system matches the existing variant barcode and returns `{ "kind": "barcode", ... }` with that variant and its mapped product

#### Scenario: Resolving a 12-digit UPC-A scan against a stored 13-digit leading-zero EAN-13 barcode
- **WHEN** a variant has stored barcode `"0810732022887"` and a client sends `{ "input": "810732022887" }` to `POST /api/scan/resolve`
- **THEN** the system matches the existing variant barcode and returns `{ "kind": "barcode", ... }` with that variant and its mapped product

#### Scenario: Exact barcode match takes precedence over leading-zero equivalents
- **WHEN** `barcodes` contains an exact match for the scanned input alongside another leading-zero-equivalent barcode
- **THEN** `POST /api/scan/resolve` returns the exact-matching barcode record

#### Scenario: Barcode scan resolution returns variant measurement fields
- **WHEN** a variant has `volume_value = 750` and `volume_unit = "ml"` and a client sends its barcode to `POST /api/scan/resolve`
- **THEN** the response returns `kind: "barcode"`, top-level `variant_id` and `variant_name`, and a `variant` object including `id`, `product_id`, `name`, `volume_value: 750`, `volume_unit: "ml"`, and the remaining measurement fields as `null`

### Requirement: Streamlined Purchase workflow
The Purchase workflow in `Scan` SHALL include a destination toggle ordered left-to-right as **`Put Away Immediately`** (left) and **`Add to Cart`** (right) (matching the app's `Inventory` | `Shopping` workspace order), defaulting to **`Add to Cart`** when opened from `/shopping` and **`Put Away Immediately`** when opened elsewhere (while letting the user flip between them without losing resolved product context). In both destinations, the Purchase form SHALL use one cohesive layout matching the Cart Enrichment sheet—displaying `Quantity`, `Purchased Date`, conditional `Due Date` (hidden when an existing product has `disable_due_date = true` or when `Track due dates` is turned OFF during inline new-product creation), conditional `Label Mode` (hidden when `printers_enabled` is `false`), a placement slot (**`Going to freezer`** checkbox when `Add to Cart` is active; freezer-aware **`Location`** selector when `Put Away Immediately` is active), optional `Notes`, and collapsible `Variant & Barcode Details` (including an existing-variant selector alongside barcode/pack-quantity/measurement controls)—and its submit button inside `Scan` SHALL use `emerald` semantic styling matching `Purchase` mode. During inline new-product creation, the form SHALL provide a compact **Track due dates** toggle (ON by default) and 3-way mode selector (`Rolling avg`, `Fixed`, `Manual`, revealing `Due Days` when `Fixed`) so users can disable due dates at creation time. When `use_item_measurements` is `true` (on an existing product or during inline new-product creation with **Variable measurement per item** enabled) and the user has not manually edited `Item Measurement`, scanning a known measured variant barcode, selecting an existing measured variant, matching an existing variable-measurement product via UPC+LLM classification with a detected measurement, or entering a positive inline `Variant Measurement` SHALL pre-fill `Item Measurement` with that measurement (switching to an unmeasured variant or clearing selection reverts `Item Measurement` to the product's default unit, manual edits are preserved across subsequent variant changes, and the pre-filled value remains editable and is persisted on submit). When `use_item_measurements` is `false`, `Item Measurement` SHALL NOT be populated from variants or reveal per-item measurement inputs.

In **`Put Away Immediately`** for an existing product (`!creatingNew`), selecting a `Location` differing from `product.default_location_id` SHALL reveal an unchecked opt-in `"Also set as default location for <Product>"` checkbox (hidden for newly created products or when the chosen location matches the product's current `default_location_id`); submitting with the checkbox enabled SHALL send `set_as_default_location: true` to `POST /api/workflows/purchase` and refresh cached product, inventory, and shopping queries, while submitting with it disabled SHALL leave `products.default_location_id` unchanged.

When **`Put Away Immediately`** is selected, submitting SHALL create items immediately via `/api/workflows/purchase`, clear manual shopping-list pins and any stale cart entries for that product, and trigger label printing per `label_print_mode`. When **`Add to Cart`** is selected, submitting SHALL stage into `shopping_cart_items` with `details_confirmed = true` (auto-merging into any existing unreviewed `details_confirmed = false` cart entries for the same product by replacing or decrementing their quantity, and pre-populating `Quantity` with the unreviewed count + banner when an unreviewed entry is detected), reset sub-state with a confirmation banner, and keep the scanner open for continuous scanning.

All barcode resolution, Open Facts UPC lookup (OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts), opt-in LLM classification (`matched_product_id` auto-selection with `"Create new product instead"`), live debounced similar-product suggestions, and required `Category` / `Location` validation for newly created products SHALL apply consistently across both destinations.

#### Scenario: Purchase destination toggle renders Put Away Immediately on the left and Add to Cart on the right
- **WHEN** a user opens `Scan` in `Purchase` mode from any route
- **THEN** the `Purchase destination` radiogroup renders **`Put Away Immediately`** as the first (left) radio option and **`Add to Cart`** as the second (right) radio option

#### Scenario: Opening Scan / Action from Shopping defaults Purchase to Add to Cart
- **WHEN** a user opens `Scan` while on `/shopping`
- **THEN** `Purchase` mode defaults its destination toggle to **`Add to Cart`**, shows the `Going to freezer` placement slot, and keeps the toggle switchable to **`Put Away Immediately`**

#### Scenario: Opening Scan / Action outside Shopping defaults Purchase to Put Away Immediately
- **WHEN** a user opens `Scan` from Inventory or another non-shopping route
- **THEN** `Purchase` mode defaults its destination toggle to **`Put Away Immediately`**, shows the freezer-aware `Location` selector, and keeps the toggle switchable to **`Add to Cart`**

#### Scenario: Scanning a barcode in Add to Cart auto-merges into an unreviewed cart item
- **WHEN** `"Milk, Whole"` is already in `In Cart` with `quantity = 2` and `details_confirmed = false`, and the user scans a barcode for `"Milk, Whole"` in `Scan` (`Purchase` -> `Add to Cart`)
- **THEN** the Purchase form displays a banner indicating `"2 unreviewed in cart"`, pre-fills `Quantity` with `2` (or barcode pack quantity if larger), and submitting atomically replaces or decrements the unreviewed entry and stages the confirmed entry (`details_confirmed = true`) before resetting the scanner for the next scan

#### Scenario: Purchasing a known barcode
- **WHEN** a user scans a known retail barcode in Purchase mode for a product with `disable_due_date = false` and `calculated_due_days = 34` (or `default_due_days = 34`)
- **THEN** the UI proceeds directly to the Confirm & Add step pre-populated with the matched product, variant, default quantity, `Purchased Date` (today), `Due Date` set to `today + 34 days`, and either default `Location` (`Put Away Immediately`) or `Going to freezer` (`Add to Cart`), without calling `/api/upc/lookup` or `/api/upc/classify`

#### Scenario: Scanning a known measured variant barcode pre-fills Item Measurement
- **WHEN** a user scans a known barcode in `Scan -> Purchase` (`Put Away Immediately` or `Add to Cart`) whose product has `use_item_measurements = true` (default unit `ml`) and whose variant has measurement `750 ml`
- **THEN** `Item Measurement` is immediately pre-filled with `750 ml` (using the `variant` fields returned by `POST /api/scan/resolve`, with async fallback once product variants load)
- **AND** entering a price in `Unit` mode calculates and allows submission immediately, while the user can tweak the measurement before submitting

#### Scenario: Switching variants or clearing selection in Scan -> Purchase updates or reverts Item Measurement
- **WHEN** a user is in `Scan -> Purchase` for an existing product with `use_item_measurements = true` (default unit `ml`), switches from a `750 ml` variant to a `1 l` variant, and then switches to an unmeasured variant or clears selection
- **THEN** `Item Measurement` updates to `1 l` and then reverts to `ml` with an empty numeric value
- **AND** manual edits to `Item Measurement` are preserved if the user changes variants afterward

#### Scenario: Unknown barcode LLM match on variable-measurement product pre-fills Item Measurement
- **WHEN** a user scans an unknown retail barcode in `Scan -> Purchase` and UPC+LLM classification matches an existing product with `use_item_measurements = true` while returning measurement `750 ml`
- **THEN** `Item Measurement` is pre-filled with `750 ml` alongside `Variant Measurement` so the user can review, tweak, or submit immediately

#### Scenario: Measured variant on fixed-measurement product keeps Item Measurement hidden in Scan -> Purchase
- **WHEN** a user scans a barcode or selects a measured variant in `Scan -> Purchase` for a product with `use_item_measurements = false`
- **THEN** `Item Measurement` is not populated and the per-item measurement inputs and `Unit` price mode remain hidden

#### Scenario: Purchasing an existing product with disabled due dates hides Due Date
- **WHEN** a user scans a known barcode or selects an existing product in Purchase mode whose `disable_due_date` is `true`
- **THEN** the `Due Date` input is hidden in Confirm & Add and submitting omits `due_on_date` so created or staged items have no due date

#### Scenario: Creating a new product inline with Track due dates disabled
- **WHEN** a user enters Create New Product inside Scanner Purchase mode, unchecks `Track due dates`, and submits
- **THEN** the inline due-mode selector and the item `Due Date` input are hidden immediately and the `new_product` payload sends `disable_due_date: true` without `due_on_date`

#### Scenario: Known barcode scan cancels in-flight lookup and clears stale classification UI
- **WHEN** an unknown barcode lookup or LLM classification is in flight (or its banner/search hits are visible) in Purchase mode and the user scans a barcode that resolves to an existing variant
- **THEN** the UI immediately clears lookup/classification loading indicators, banners, warnings, and search hits, displays Confirm & Add for the matched product and variant, and discards any late response from the earlier lookup or classification request

#### Scenario: Purchasing an unknown barcode
- **WHEN** a user scans an unknown retail barcode in Purchase mode
- **THEN** the system looks up the barcode via UPC lookup (and optional LLM classification), lets the user select or create a product, associates the barcode, and either creates items + triggers label printing (`Put Away Immediately`) or adds the confirmed entry to `In Cart` (`Add to Cart`)

#### Scenario: Loading indicators during unknown barcode lookup and classification
- **WHEN** a user scans an unknown retail barcode in Purchase mode
- **THEN** the UI displays a loading indicator while querying Open Facts (`Looking up barcode in Open Facts...`), immediately displays the source-attributed title banner once returned (e.g., `OpenFoodFacts: Pepsi Cola (67.63 fl oz)` or `OpenBeautyFacts: Paul Mitchell Awapuhi Shampoo (150 ml)`, defaulting to `OpenFoodFacts` when `source` is omitted), and displays a classification loading indicator (`Classifying product...`) while the optional LLM classifier runs in the background before clearing it on completion or failure

#### Scenario: Unknown barcode not found across Open Facts databases
- **WHEN** a user scans an unknown retail barcode in Purchase mode and `/api/upc/lookup` returns `found: false`
- **THEN** the UI displays `"Barcode not found in Open Facts databases. Pick an existing product or create a new one."` and opens the product selection/creation workflow

#### Scenario: Variant name pre-filled from OpenFoodFacts title
- **WHEN** the Open Facts UPC lookup returns a product title (e.g., `"Pepsi Cola"`) for an unknown barcode in Purchase mode
- **THEN** the `Variant name` input in `Variant & Barcode Details` is automatically pre-populated with that title while remaining editable by the user

#### Scenario: LLM measurement pre-fill and persistence in Purchase workflow
- **WHEN** the LLM classifier returns a measurement (`product_value`, `product_unit_type`, `product_unit`) for an unknown barcode in Purchase mode
- **THEN** the collapsible optional measurement fields for both the new product and the variant are pre-populated with that measurement, can be expanded and adjusted or cleared by the user, and are persisted on the created product and variant when confirmed

#### Scenario: Selecting an existing product from Purchase search pre-fills Due Date
- **WHEN** a user searches for or selects an existing product in Purchase mode that has `disable_due_date = false` and a rolling-average or fixed default due days
- **THEN** the `Due Date` input is immediately pre-populated with `today + effectiveDueDays` while remaining editable before confirming

#### Scenario: Unknown barcode auto-selects LLM-matched existing product
- **WHEN** a user scans an unknown retail barcode in Purchase mode and `/api/upc/classify` returns `matched_product_id` for existing product `"Mustard, Dijon"`
- **THEN** the UI automatically selects `"Mustard, Dijon"` in Confirm & Add with the scanned barcode and pre-filled variant name/measurement ready to attach, displays a banner indicating the matched existing product, and provides a `"Create new product instead"` button

#### Scenario: Switching from auto-matched product to Create New
- **WHEN** the Purchase workflow auto-selected an LLM-matched existing product and the user clicks `"Create new product instead"`
- **THEN** the UI switches to the Create New Product form pre-filled with the LLM's suggested `product_name`, `category_id` (if returned), and measurements while preserving the scanned barcode and variant details, and resets `Location` to unselected so the user must choose a location before confirming

#### Scenario: Unknown barcode with no LLM match or disabled LLM supports searching or creating
- **WHEN** a user scans an unknown retail barcode in Purchase mode and LLM classification is disabled or returns `matched_product_id: null`
- **THEN** the UI lets the user search existing products by search terms (and displays any fuzzy matches) to attach the barcode to an existing product, or proceed to create a new product

#### Scenario: Typing a new product name in Purchase mode shows live similar products
- **WHEN** a user types a product name in the Purchase Create New form that resembles existing catalog products
- **THEN** the UI displays a debounced list of similar existing products and lets the user click one to switch to that existing product instead of creating a duplicate

#### Scenario: New product without LLM category or default location leaves dropdowns unselected and blocks submission
- **WHEN** a user enters the Purchase Create New Product form (via an unknown barcode when the UPC lookup has no match or LLM classification is disabled/returns `category_id: null`, or via a text search with zero results)
- **THEN** neither `Category` nor `Location` defaults to the first item in its respective dropdown, both display unselected placeholders, and submission is prevented until the user explicitly selects both a `Category` and a `Location`

#### Scenario: New product with LLM-classified category still requires explicit Location selection
- **WHEN** a user scans an unknown barcode in Purchase mode and LLM classification returns a valid `category_id` with `matched_product_id: null`
- **THEN** `Category` is pre-populated with the LLM-classified category (unless the user already manually selected a category while classification was in flight), `Location` remains unselected, and submission remains blocked until the user selects a `Location`

#### Scenario: User-selected category is preserved when LLM classification completes later
- **WHEN** a user manually selects a `Category` in the Purchase Create New Product form while LLM classification is still in flight, and classification later resolves with a different `category_id`
- **THEN** the user's manually selected `Category` is preserved and not overwritten by the late LLM response

#### Scenario: Quantity resets to 1 after submitting a purchase with a custom quantity
- **WHEN** a user purchases a product in Purchase mode with `Quantity` set to `10` (and optionally custom primary/second pack quantities) and submits, and then starts a next purchase for a new product (via an unknown retail barcode or an unmatched text search) or selects an existing product from search results
- **THEN** `Quantity` defaults to `1` (and primary/second pack quantities default to `1`) instead of retaining `10`

#### Scenario: Quantity resets to 1 when starting a new unknown-barcode or text-search purchase before submitting
- **WHEN** a user enters `Quantity` of `10` for a purchase in Purchase mode and then scans a different unknown retail barcode or submits a new unmatched text search without submitting the previous form
- **THEN** `Quantity` resets to `1` for the newly initiated purchase

#### Scenario: Immediate Purchase toggled-on updates existing product default location
- **WHEN** an authenticated user purchases an existing product `"Milk, Whole"` (defaulting to `"Fridge"`) in **`Put Away Immediately`** (via `Scan` or `Add Item`), selects `"Chest Freezer"` as the destination `Location`, enables `"Also set as default location for Milk, Whole"`, and submits
- **THEN** `POST /api/workflows/purchase` receives `set_as_default_location: true`, updates `"Milk, Whole"`'s `default_location_id` to `"Chest Freezer"` in the same transaction as creating the item(s), and refreshes cached product/inventory/shopping queries

#### Scenario: Immediate Purchase toggled-off or matching default leaves default location unchanged
- **WHEN** the chosen `Location` in **`Put Away Immediately`** matches the existing product's `default_location_id`
- **THEN** the `"Also set as default location"` checkbox is hidden
- **AND** when the user selects a different `Location` and leaves the checkbox unchecked before submitting, `products.default_location_id` remains unchanged

#### Scenario: Create New Product in Purchase omits default-location toggle
- **WHEN** the Purchase workflow is in Create New Product mode (`creatingNew = true`)
- **THEN** the `"Also set as default location"` checkbox is not shown because the new product's `Default Location` is already selected directly
