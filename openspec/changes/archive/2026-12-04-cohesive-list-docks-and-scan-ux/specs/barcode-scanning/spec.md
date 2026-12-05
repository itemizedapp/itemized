## MODIFIED Requirements

### Requirement: Shared live scanner with mode switching
The web application SHALL provide a **`Scan`** modal (replacing `Scan / Action` and `Scan & Action` across triggers and modal headers; bottom-aligned on mobile, middle-aligned on desktop) with a mode switcher (`Purchase`, `Consume`, `Open`, `Transfer`, `Inventory`) sharing one live camera stream, torch toggle, lens selector, audio feedback, and keyboard/HID input. Inside the `Scan` modal, inactive mode tabs SHALL remain muted neutral `slate`, while ONLY the active mode tab and its primary workflow submit button SHALL take the mode's semantic hue (`emerald` for `Purchase` and `Apply Reconciliation`, `amber` for `Consume` and `Open`, `indigo` for `Transfer` and `Inventory`). The shared scanner text input SHALL use `"Scan barcode or type to search..."` as its default placeholder text without mentioning QR URLs, while continuing to accept scanned/entered barcodes, QR URLs, and product search queries. The camera SHALL auto-start on mobile devices and stay hidden by default on desktop. The modal SHALL stay compact when collapsed—with idle modes that have no mode-specific controls (`Purchase`, `Consume`, `Open`) rendering at the same compact height without extra empty spacing, while modes with default mode-specific controls (`Transfer`, `Inventory`) expand to fit those controls—and expand vertically into available viewport height to avoid unnecessary scrolling. When the camera API is unavailable in an insecure HTTP context, the scanner SHALL display an actionable message explaining that live camera scanning requires HTTPS (such as via a reverse proxy). When starting the live camera in a secure context without an explicit lens selection, the scanner SHALL request the rear-facing camera by default and populate the lens selector after camera permission is granted. Duplicate-scan debouncing SHALL treat equivalent leading-zero numeric retail barcode representations (such as 12-digit UPC-A and its 13-digit leading-zero EAN-13 form) as the same physical barcode within the debounce window. Closing the `Scan` modal SHALL reset all transient workflow state (including partially entered form fields, search results, lookup banners and in-flight lookup requests, item selections, unknown-barcode association state, transfer destination, inventory audit progress, status/error messages, and undo toasts) so reopening starts clean, while persisting only the user's last selected scan mode in browser storage so subsequent opens on that browser (including after page reloads) default to the previously chosen mode (falling back to `Purchase` when no valid mode is stored).

#### Scenario: Default scanner input placeholder omits QR URL
- **WHEN** a user opens `Scan` in any mode (`Purchase`, `Consume`, `Open`, `Transfer`, or `Inventory`)
- **THEN** the modal header reads `Scan` (without `/ Action` or `& Action`), the scanner text input displays `"Scan barcode or type to search..."` as its placeholder text and does not mention QR URLs, and manual entry or scans of barcodes, QR URLs, and search terms continue working

#### Scenario: Active mode tab and primary action reflect semantic mode color while inactive tabs remain muted
- **WHEN** a user switches between `Purchase`, `Consume`, `Open`, `Transfer`, and `Inventory` in the `Scan` modal
- **THEN** inactive mode tabs remain muted neutral `slate` while the active tab and its primary submit action reflect `emerald` (`Purchase`), `amber` (`Consume` / `Open`), or `indigo` (`Transfer` / `Inventory`, with `Apply Reconciliation` in `emerald`)

#### Scenario: Switching scan modes preserves camera session
- **WHEN** a user switches from `Purchase` to `Consume` in the Scanner view
- **THEN** the active camera stream and torch preference remain active without restarting the camera

#### Scenario: Camera starts automatically on mobile devices
- **WHEN** a user opens `Scan` on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle it off

#### Scenario: Camera stays hidden by default on desktop
- **WHEN** a user opens `Scan` on a desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Modal expands into available vertical space without clipping dropdowns
- **WHEN** a user opens a location or category selector inside `Scan` while vertical viewport space is available
- **THEN** the selector menu is displayed without clipping or forced internal scrolling inside a short modal, while keeping the modal middle-aligned on desktop and bottom-aligned on mobile (scrolling only if content exceeds viewport height)

#### Scenario: Idle modes without extra controls share the same compact height
- **WHEN** a user opens `Scan` in `Purchase` mode (idle, with no lookup banners, search results, or form open) and switches between `Purchase`, `Consume`, and `Open`
- **THEN** no empty workflow container or extra bottom spacing is rendered below the scanner bar in `Purchase` mode, so `Purchase`, `Consume`, and `Open` share the same compact default height, while `Transfer` and `Inventory` remain taller only as needed for their default location selector controls

#### Scenario: Insecure HTTP context displays HTTPS guidance
- **WHEN** a user enables the camera in a non-secure context (e.g., `http://192.168.1.21:8080`) where `navigator.mediaDevices.getUserMedia` is unavailable
- **THEN** the scanner displays an error explaining that live camera scanning requires HTTPS (for example, placing Itemized behind an HTTPS reverse proxy) while keeping manual/HID barcode input usable

#### Scenario: Secure context without camera API displays browser-unavailable error
- **WHEN** a user enables the camera in a secure context whose browser lacks `navigator.mediaDevices.getUserMedia`
- **THEN** the scanner displays `"Camera API unavailable in this browser."`

#### Scenario: Rear camera is preferred by default and lens selector populates after permission
- **WHEN** a user starts the live camera in a secure context without having manually switched lenses
- **THEN** the scanner requests `{ facingMode: "environment" }` and refreshes the list of available video input devices after the camera stream starts so the lens switcher can cycle between cameras on iOS and other mobile browsers

#### Scenario: Equivalent UPC-A and EAN-13 decodes within debounce window emit only once
- **WHEN** the scanner decodes `"048121277079"` and then `"0048121277079"` within the 1500ms duplicate-scan debounce window
- **THEN** the second decode is ignored as a duplicate scan

#### Scenario: Closing and reopening resets all transient workflow state
- **WHEN** a user enters data or starts a workflow inside `Scan` (such as scanning an unknown barcode and typing a new product name in `Purchase`, selecting candidate items in `Consume`, choosing a destination in `Transfer`, or scanning items in `Inventory`), closes the modal, and reopens it
- **THEN** all previously entered fields, search hits, candidate lists, destination/audit selections, status/error banners, and undo toasts are cleared and the modal opens in a fresh state

#### Scenario: In-flight barcode lookup from a closed modal is discarded
- **WHEN** a user scans an unknown barcode in `Purchase` mode, closes the modal before OpenFoodFacts or LLM classification finishes, and reopens the modal
- **THEN** the late response from the closed session does not populate form fields, banners, or search hits in the reopened modal

#### Scenario: Selected scan mode persists across modal reopens and browser reloads
- **WHEN** a user opens `Scan`, switches from `Purchase` to `Consume`, closes the modal, and later reopens `Scan` (either in the same session or after reloading the page on the same browser)
- **THEN** the modal opens with `Consume` selected as the active mode

#### Scenario: Default scan mode falls back to Purchase when storage is empty or invalid
- **WHEN** a user opens `Scan` in a browser with no saved scan mode (or an unrecognized/unavailable stored value)
- **THEN** the modal opens in `Purchase` mode without errors

### Requirement: Streamlined Purchase workflow
The Purchase workflow in `Scan` SHALL include a destination toggle between **`Add to Cart`** and **`Put Away Immediately`**, defaulting to **`Add to Cart`** when opened from `/shopping` and **`Put Away Immediately`** when opened elsewhere (while letting the user flip between them without losing resolved product context). In both destinations, the Purchase form SHALL use one cohesive layout matching the Cart Enrichment sheet—displaying `Quantity`, `Purchased Date`, `Due Date`, conditional `Label Mode` (hidden when `printers_enabled` is `false`), a placement slot (**`Going to freezer`** checkbox when `Add to Cart` is active; freezer-aware **`Location`** selector when `Put Away Immediately` is active), optional `Notes`, and collapsible `Variant & Barcode Details` (including an existing-variant selector alongside barcode/pack-quantity/measurement controls)—and its submit button inside `Scan` SHALL use `emerald` semantic styling matching `Purchase` mode.

When **`Put Away Immediately`** is selected, submitting SHALL create items immediately via `/api/workflows/purchase`, clear manual shopping-list pins and any stale cart entries for that product, and trigger label printing per `label_print_mode`. When **`Add to Cart`** is selected, submitting SHALL stage into `shopping_cart_items` with `details_confirmed = true` (auto-merging into any existing unreviewed `details_confirmed = false` cart entries for the same product by replacing or decrementing their quantity, and pre-populating `Quantity` with the unreviewed count + banner when an unreviewed entry is detected), reset sub-state with a confirmation banner, and keep the scanner open for continuous scanning.

All barcode resolution, OpenFoodFacts lookup, opt-in LLM classification (`matched_product_id` auto-selection with `"Create new product instead"`), live debounced similar-product suggestions, and required `Category` / `Location` validation for newly created products SHALL apply consistently across both destinations.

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
- **WHEN** a user scans a known retail barcode in Purchase mode for a product with `calculated_due_days = 34` (or `default_due_days = 34`)
- **THEN** the UI proceeds directly to the Confirm & Add step pre-populated with the matched product, variant, default quantity, `Purchased Date` (today), `Due Date` set to `today + 34 days`, and either default `Location` (`Put Away Immediately`) or `Going to freezer` (`Add to Cart`), without calling `/api/upc/lookup` or `/api/upc/classify`

#### Scenario: Known barcode scan cancels in-flight lookup and clears stale classification UI
- **WHEN** an unknown barcode lookup or LLM classification is in flight (or its banner/search hits are visible) in Purchase mode and the user scans a barcode that resolves to an existing variant
- **THEN** the UI immediately clears lookup/classification loading indicators, banners, warnings, and search hits, displays Confirm & Add for the matched product and variant, and discards any late response from the earlier lookup or classification request

#### Scenario: Purchasing an unknown barcode
- **WHEN** a user scans an unknown retail barcode in Purchase mode
- **THEN** the system looks up the barcode via UPC lookup (and optional LLM classification), lets the user select or create a product, associates the barcode, and either creates items + triggers label printing (`Put Away Immediately`) or adds the confirmed entry to `In Cart` (`Add to Cart`)

#### Scenario: Loading indicators during unknown barcode lookup and classification
- **WHEN** a user scans an unknown retail barcode in Purchase mode
- **THEN** the UI displays a loading indicator while querying OpenFoodFacts (`Looking up barcode in OpenFoodFacts...`), immediately displays the OpenFoodFacts title banner once returned, and displays a classification loading indicator (`Classifying product...`) while the optional LLM classifier runs in the background before clearing it on completion or failure

#### Scenario: Variant name pre-filled from OpenFoodFacts title
- **WHEN** OpenFoodFacts returns a product title (e.g., `"Pepsi Cola"`) for an unknown barcode in Purchase mode
- **THEN** the `Variant name` input in `Variant & Barcode Details` is automatically pre-populated with that title while remaining editable by the user

#### Scenario: LLM measurement pre-fill and persistence in Purchase workflow
- **WHEN** the LLM classifier returns a measurement (`product_value`, `product_unit_type`, `product_unit`) for an unknown barcode in Purchase mode
- **THEN** the collapsible optional measurement fields for both the new product and the variant are pre-populated with that measurement, can be expanded and adjusted or cleared by the user, and are persisted on the created product and variant when confirmed

#### Scenario: Selecting an existing product from Purchase search pre-fills Due Date
- **WHEN** a user searches for or selects an existing product in Purchase mode that has a rolling-average or fixed default due days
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
- **WHEN** a user enters the Purchase Create New Product form (via an unknown barcode when OpenFoodFacts has no match or LLM classification is disabled/returns `category_id: null`, or via a text search with zero results)
- **THEN** neither `Category` nor `Location` defaults to the first item in its dropdown, both display unselected placeholders, and submission is prevented until the user explicitly selects both a `Category` and a `Location`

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
