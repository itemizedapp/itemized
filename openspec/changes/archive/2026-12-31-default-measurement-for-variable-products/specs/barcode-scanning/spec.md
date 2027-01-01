# Spec Delta

## MODIFIED Requirements

### Requirement: Streamlined Purchase workflow
The Purchase workflow in `Scan` SHALL include a destination toggle ordered left-to-right as **`Put Away Immediately`** (left) and **`Add to Cart`** (right) (matching the app's `Inventory` | `Shopping` workspace order), defaulting to **`Add to Cart`** when opened from `/shopping` and **`Put Away Immediately`** when opened elsewhere (while letting the user flip between them without losing resolved product context). In both destinations, the Purchase form SHALL use one cohesive layout matching the Cart Enrichment sheet—displaying `Quantity`, `Purchased Date`, conditional `Due Date` (hidden when an existing product has `disable_due_date = true` or when `Track due dates` is turned OFF during inline new-product creation), conditional `Label Mode` (hidden when `printers_enabled` is `false`; initialized to the household `default_label_print_mode` for newly created products—including after clicking `"Create new product instead"` following an LLM match—and to `product.label_print_mode` for existing products), a placement slot (**`Going to freezer`** checkbox when `Add to Cart` is active; freezer-aware **`Location`** selector when `Put Away Immediately` is active), optional `Notes`, and collapsible `Variant & Barcode Details` (including an existing-variant selector alongside barcode/pack-quantity/measurement controls)—and its submit button inside `Scan` SHALL use `emerald` semantic styling matching `Purchase` mode. During inline new-product creation, the form SHALL provide a compact **Track due dates** toggle (ON by default) and 3-way mode selector (`Rolling avg`, `Fixed`, `Manual`, revealing `Due Days` when `Fixed`) so users can disable due dates at creation time. When `use_item_measurements` is `true` (on an existing product or during inline new-product creation with **Variable measurement per item** enabled) and the user has not manually edited `Item Measurement`, scanning a known measured variant barcode, selecting an existing measured variant, matching an existing variable-measurement product via UPC+LLM classification with a detected measurement, or entering a positive inline `Variant Measurement` SHALL pre-fill `Item Measurement` with that measurement (switching to an unmeasured variant or clearing selection reverts `Item Measurement` to the product's default unit, manual edits are preserved across subsequent variant changes, and the pre-filled value remains editable and is persisted on submit). When `use_item_measurements` is `true`, inline `Variant Measurement` SHALL also be seeded with the product's default measurement type and unit (empty numeric value) when no measured variant is selected or scanned (resetting cleanly when switching products and syncing with inline new-product defaults when untouched), and an untouched unit-only draft without a positive numeric value SHALL NOT falsely trigger inline variant creation or required variant custom-field validation. Toggling **Variable measurement per item** ON during inline new-product creation SHALL clear any previously entered numeric value in the new product's measurement draft. When `use_item_measurements` is `false`, `Item Measurement` SHALL NOT be populated from variants or reveal per-item measurement inputs.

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

#### Scenario: Inline Variant Measurement is seeded with default unit and resets on product switch
- **WHEN** a user selects an existing product with `use_item_measurements = true` and default unit `Weight / kg` in `Scan -> Purchase` (without scanning a measured barcode)
- **THEN** inline `Variant Measurement` is pre-filled with type `weight`, unit `kg`, and an empty numeric value without falsely triggering inline variant creation or required variant custom-field validation
- **AND** switching to another product resets inline `Variant Measurement` to that new product's unit-only default (or empty when `use_item_measurements = false`)

#### Scenario: Inline new-product variable toggle clears hidden value and syncs Variant Measurement default unit
- **WHEN** a user creates a new product inline in `Scan -> Purchase`, enters `500 g`, toggles **Variable measurement per item** ON, and leaves `Variant Measurement` untouched
- **THEN** the new product's measurement draft clears its numeric value to empty while preserving `weight / g`, and inline `Variant Measurement` syncs to `weight / g` with an empty value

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
- **THEN** the UI switches to the Create New Product form pre-filled with the LLM's suggested `product_name`, `category_id` (if returned), and measurements while preserving the scanned barcode and variant details, resets `Location` to unselected so the user must choose a location before confirming, and resets `Label Mode` to the household `default_label_print_mode` instead of retaining the matched product's mode

#### Scenario: New product in Purchase initializes Label Mode from household default
- **WHEN** the household `default_label_print_mode` is `"none"` (or `"single"`) and a user starts a new product in `Scan -> Purchase` (via unknown barcode scan, unmatched text search, or form reset)
- **THEN** `Label Mode` initializes to `"none"` (or `"single"`), while scanning or selecting an existing product still pre-fills that product's own `label_print_mode`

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
