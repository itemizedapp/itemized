# shopping-mode Specification

## Purpose

Provides a shared, multi-device synced Shopping Mode that combines store-layout-ordered shopping lists, staged barcode and tap-to-buy purchasing with upfront freezer due-date handling, deferred batch label printing, and post-checkout put-away transfers.

## Requirements

### Requirement: Shared store layouts with hierarchical category ordering and exclusions
The system SHALL allow any authenticated user to create, list, view, update, and delete shared Store Layouts specifying a unique name, an ordered list of categories, and excluded categories across the category hierarchy. Deleting a Store Layout with an active shopping session SHALL be rejected with HTTP 409.

#### Scenario: Member creates and updates a shared store layout
- **WHEN** an authenticated `member` user creates a Store Layout named "Costco" with ordered categories and excluded categories, and another user updates its order
- **THEN** both users see the updated shared Store Layout via `GET /api/store-layouts`

#### Scenario: Excluding a parent category hides its descendants
- **WHEN** a Store Layout marks a parent category `Dairy` as excluded
- **THEN** products in `Dairy` and any descendant category such as `Dairy > Cheese` are excluded from the Shopping Mode list for that layout

#### Scenario: Newly created categories remain visible at the bottom
- **WHEN** a new category is created after a Store Layout was saved and is not listed in that layout
- **THEN** shopping list products in that new category appear at the bottom of the Shopping Mode list rather than being hidden

#### Scenario: Deleting a layout with an active session is blocked
- **WHEN** a user attempts to delete a Store Layout that currently has an active `shopping` or `transferring` session
- **THEN** the system rejects the request with HTTP 409

### Requirement: Auto-joined shared shopping sessions per store layout
The system SHALL allow at most one active session (`shopping` or `transferring`) per Store Layout. Entering Shopping Mode with a Store Layout SHALL automatically join its existing active session if one exists, or create a new `shopping` session otherwise, without requiring session codes.

#### Scenario: Second user auto-joins active session for the same layout
- **WHEN** User A starts a Shopping Mode session for layout "Trader Joe's" and User B selects "Trader Joe's" in Shopping Mode
- **THEN** User B joins the same active session ID and sees User A's current phase, dismissals, and cart

#### Scenario: Different layouts run independent sessions
- **WHEN** User A has an active session for "Trader Joe's" and User B enters Shopping Mode for "Costco"
- **THEN** the system creates a separate active session for "Costco" without affecting the "Trader Joe's" session

### Requirement: Real-time multi-device synchronization via SSE
The system SHALL stream session change events over Server-Sent Events (`GET /api/shopping/sessions/{id}/events`) using Go stdlib HTTP streaming so all connected devices on the same session stay synchronized on dismissals, cart changes, phase transitions, and transfers.

#### Scenario: Cart mutation propagates to another connected device
- **WHEN** Device A and Device B are connected to the same active session's SSE stream and Device A adds or removes a staged cart item
- **THEN** the server emits a session update event on the SSE stream and Device B refreshes to reflect the change without a manual reload

#### Scenario: Phase transition propagates to connected devices
- **WHEN** Device A commits the shopping cart and transitions the session to `transferring`
- **THEN** Device B receives the SSE update and transitions into Transfer Mode for the same session

### Requirement: Grouped shopping list with progress and per-session dismissal
In `shopping` phase, the system SHALL display non-excluded shopping list products grouped by Store Layout category order, showing cart progress against needed quantities and supporting per-session dismissal with undo without modifying the underlying product shopping-list state.

#### Scenario: Partial quantity progress for low-stock product
- **WHEN** a product has `minimum_value = 4` and `in_stock_count = 1` (needed = 3), and a user stages `quantity = 1` in the shopping cart
- **THEN** the shopping list displays progress (`1 / 3`) and keeps the product active until staged quantity reaches 3

#### Scenario: Dismissing an item hides it only for the current session
- **WHEN** a user dismisses a product in Shopping Mode
- **THEN** the product moves out of the active grouped list into a collapsible dismissed section for that session
- **AND** the product's `manually_added_to_shopping_list` flag and normal Shopping List view remain unchanged

#### Scenario: Undoing a dismissal restores the product to the session list
- **WHEN** a user restores a dismissed product from the session's dismissed section
- **THEN** the product reappears in its Store Layout category group for all synced devices

### Requirement: Staged cart purchasing via Scan / Add drawer or list tap
In `shopping` phase, the system SHALL provide a Scan / Add modal matching `Scan / Action` Purchase mode—with a persistent `"Scan barcode or type to search..."` scanner above inline matching and purchase forms—plus tap-to-buy on list rows, staging items in the cart without committing inventory or printing labels yet. Submitting in Scan / Add mode SHALL reset sub-state with a status banner and stay open, while tap-to-buy and cart edits SHALL close the modal.

#### Scenario: Scanning a known barcode stages an item without committing inventory
- **WHEN** a user scans a known retail barcode and confirms the purchase form in the Shopping Mode Scan / Add modal
- **THEN** a staged entry is added to `shopping_cart_items`
- **AND** no row is inserted into `items`, no label is printed, and `manually_added_to_shopping_list` is not cleared yet
- **AND** the modal resets to its ready-to-scan state with a confirmation status message so the user can immediately scan the next item

#### Scenario: Searching by name adds an unbarcoded product to the cart
- **WHEN** a user types a product name such as "Bananas" into `"Scan barcode or type to search..."` in the Shopping Mode Scan / Add modal and selects the matching catalog product (or creates a new product)
- **THEN** the inline purchase form opens for that product below the scanner and stages the confirmed quantity in `shopping_cart_items`

#### Scenario: Scanning an unknown barcode creates catalog product and stages purchase
- **WHEN** a user scans an unknown barcode in Shopping Mode and creates a new product via the inline purchase form
- **THEN** the new product, variant, and barcode are saved to the catalog immediately
- **AND** the purchased quantity is staged in `shopping_cart_items` rather than committed to `items`

#### Scenario: Removing a staged item or cancelling a trip leaves inventory untouched
- **WHEN** a user deletes a staged cart entry or cancels an uncommitted `shopping` session
- **THEN** the staged entry or session is discarded and household inventory and shopping-list flags remain unchanged

### Requirement: Upfront going-to-freezer flag and pre-populated default due date
Each staged cart entry SHALL include a `going_to_freezer` boolean defaulting to the product's `default_location.is_freezer` and overridable by the user. Opening the purchase form for a product SHALL pre-populate the Due Date input with the product's computed default due date. When `going_to_freezer` is `true` and `default_due_days_on_freeze` is set, the effective due date SHALL use `default_due_days_on_freeze`, overriding any entered non-freezer due date.

#### Scenario: Purchase form pre-populates computed default due date
- **WHEN** a user scans or selects a product with `default_due_days = 14` (or a positive rolling average) and `going_to_freezer = false`
- **THEN** the Due Date input in the Shopping Mode purchase form is pre-populated to 14 days from the purchase date so the calendar picker opens near the expected expiration date

#### Scenario: Going-to-freezer overrides manually entered non-freezer due date
- **WHEN** a product has `default_due_days_on_freeze = 365`, the user enters a due date 10 days from purchase, and sets `going_to_freezer = true`
- **THEN** the effective due date stored and printed on commit is 365 days from the purchase date rather than 10 days

#### Scenario: Freezer-default product defaults going_to_freezer to true and can be unchecked
- **WHEN** a product's default location has `is_freezer = true`
- **THEN** the Shopping Mode purchase form defaults `going_to_freezer` to `true`
- **AND** unchecking `going_to_freezer` computes the effective due date using the non-freezer entered or default due date instead of `default_due_days_on_freeze`

### Requirement: Atomic checkout commit and deferred batch label printing
When a user finishes shopping (`POST /api/shopping/sessions/{id}/commit`), the system SHALL atomically create all real `items` rows (assigned each product's `default_location_id`), clear `manually_added_to_shopping_list` on purchased products, transition the session to `transferring`, and batch-print labels for enabled network printers (detached from client cancellation with a bounded timeout) and/or return a consolidated `browser_pdf` URL. Concurrent commits SHALL return HTTP 409.

#### Scenario: Commit creates items, clears manual shopping pins, and prints labels once
- **WHEN** a user clicks Finish Shopping on a session with staged cart items and an enabled printer
- **THEN** all staged quantities are committed to `items` with their `default_location_id` and effective due dates
- **AND** `manually_added_to_shopping_list` is cleared on all purchased products
- **AND** labels are printed honoring each cart entry's `label_print_mode` (or returned as a consolidated `browser_pdf`)
- **AND** the session phase transitions to `transferring`

#### Scenario: Post-commit batch printing survives client disconnect
- **WHEN** a client disconnects or cancels the HTTP request after `POST /api/shopping/sessions/{id}/commit` has committed the database transaction while network labels are still printing
- **THEN** the server continues printing the remaining committed labels up to its bounded server-side timeout rather than aborting with `context canceled`

#### Scenario: Printers disabled omits label controls and skips printing
- **WHEN** `printers_enabled` is `false`
- **THEN** Shopping Mode hides label print mode controls and labels the checkout button "Finish Shopping" without attempting to print labels

#### Scenario: Duplicate concurrent commit is rejected
- **WHEN** two devices submit commit requests for the same `shopping` session concurrently
- **THEN** only one commit succeeds and prints labels, and the second receives HTTP 409

### Requirement: Post-checkout transfer mode with freeze-baseline protection
In `transferring` phase, the system SHALL list committed session items not yet marked transferred with default location hints, placing the target location picker and scan/transfer controls below the items list so users check items first and assign a destination at the bottom. Transferring SHALL use each item's staged `going_to_freezer` flag as its starting freeze state and SHALL automatically complete the session when all items are transferred, or allow early completion via a Done button.

#### Scenario: Transferring checked items clears them and auto-completes session
- **WHEN** a user checks remaining untransferred items and scans a location QR code (or selects a location)
- **THEN** those items are moved to the chosen location and cleared from the Transfer Mode list
- **AND** when zero untransferred items remain, the session transitions to `completed` and exits Shopping Mode

#### Scenario: Freeze baseline prevents spurious thaw or freeze reprints
- **WHEN** a freezer-default product had `going_to_freezer = false` in the cart and is transferred to a non-freezer location in Transfer Mode
- **THEN** the system does not apply `default_due_days_on_thaw` and does not trigger a label reprint

#### Scenario: Early exit leaves remaining items in default locations
- **WHEN** a user clicks "Done" while some items remain untransferred in Transfer Mode
- **THEN** the session transitions to `completed` and remaining items stay in their assigned `default_location_id`

### Requirement: Intuitive Shopping Mode navigation entry points
The web application SHALL provide entry into Shopping Mode via a prominent "Start Shopping" / "Resume Shopping" button on the Shopping List view and a sidebar navigation link positioned between "Scan / Action" and "Quick Search" (visible on both desktop sidebar and mobile drawer) displaying a live badge when one or more shopping sessions are active.

#### Scenario: Active trip indicator appears in sidebar and Shopping List view
- **WHEN** an active shopping session exists for any Store Layout
- **THEN** the sidebar Shopping Mode link between "Scan / Action" and "Quick Search" displays an active-session badge and the Shopping List view shows a "Resume Shopping" button

### Requirement: Mobile bottom dock takeover in Shopping Mode
On mobile viewports during an active Shopping Mode session, the web application SHALL replace the default mobile bottom navigation bar with Shopping Mode actions ("Scan / Add Item" and "Finish Shopping & Print" or "Finish Shopping" in `shopping` phase; "Scan Location" and "Done" in `transferring` phase) and SHALL restore the default bottom navigation bar upon exiting Shopping Mode.

#### Scenario: Active shopping session replaces mobile bottom dock
- **WHEN** a user opens an active `shopping` session on a mobile viewport
- **THEN** the mobile bottom navigation bar displays "Scan / Add Item" and "Finish Shopping & Print" (or "Finish Shopping" when printers are disabled) instead of the standard Inventory / Scan / Search tabs
- **AND** navigating back out of Shopping Mode restores the standard bottom navigation bar

### Requirement: Demo mode reset and sample store layout
When Demo Mode resets the database, the system SHALL clear all store layouts, layout category rules, shopping sessions, dismissals, staged cart items, and committed transfer records, and SHALL re-seed a fresh sample Store Layout.

#### Scenario: Demo reset wipes custom store layouts and active shopping sessions
- **WHEN** a user creates a custom Store Layout and starts an active shopping session with staged cart items in Demo Mode, and a demo reset occurs
- **THEN** the custom Store Layout and active shopping session are removed and only the freshly seeded sample Store Layout remains

### Requirement: Mobile auto-started live camera in Shopping Mode scanners
Matching `Scan / Action`, opening the Shopping Mode **Scan / Add Item** drawer (`shopping` phase) or Transfer Mode **Scan Location** scanner (`transferring` phase) SHALL auto-start the live camera viewfinder by default on mobile viewports or coarse-pointer touch devices (while allowing the user to toggle the camera off or enter/search manually) and SHALL keep the live camera hidden by default on non-mobile desktop devices.

#### Scenario: Scan / Add Item auto-starts live camera on mobile devices
- **WHEN** a user opens **Scan / Add Item** in Shopping Mode (for example, from the mobile bottom dock) on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or type to search

#### Scenario: Scan / Add Item keeps camera hidden by default on desktop
- **WHEN** a user opens **Scan / Add Item** in Shopping Mode on a non-mobile desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

#### Scenario: Scan Location auto-starts live camera on mobile devices
- **WHEN** a user checks one or more items and opens **Scan Location** in Transfer Mode (from the mobile bottom dock or the bottom transfer action bar) on a mobile viewport or coarse-pointer touch device
- **THEN** the live camera viewfinder is enabled by default without requiring an extra tap on the Camera button, and the user can still toggle the camera off or enter a code manually

#### Scenario: Scan Location keeps camera hidden by default on desktop
- **WHEN** a user checks one or more items and opens **Scan Location** in Transfer Mode on a non-mobile desktop viewport
- **THEN** the live camera viewfinder remains hidden by default until the user clicks the Camera button

### Requirement: Consistent modal presentation for Shopping Mode scanners
The Transfer Mode **Scan Location QR Code** scanner modal SHALL match the visual presentation of the **Scan & Add to Cart** modal: a full-width bottom-docked sheet on mobile viewports (centered up to `max-w-2xl` on larger viewports) with a bordered header, matching title font size, helper subtitle, and close button sizing.

#### Scenario: Scan Location modal matches Scan & Add to Cart layout and typography
- **WHEN** a user opens **Scan Location** in Transfer Mode
- **THEN** the modal renders as a full-width bottom-docked sheet on mobile (without floating outer mobile margins), displays a bordered header with the title and helper subtitle in the same typography as **Scan & Add to Cart**, and provides a matching close button and scanner body padding

### Requirement: OpenFoodFacts UPC lookup and opt-in LLM classification in Shopping Mode
When an unrecognized numeric barcode is scanned in Shopping Mode **Scan / Add Item**, the system SHALL look up the barcode via OpenFoodFacts (`POST /api/upc/lookup`) and, when a result is found, invoke opt-in LLM classification (`POST /api/upc/classify`) using the returned title, description, and measurement—matching `Scan / Action` Purchase mode status banners, auto-matching to an existing household product when `matched_product` is returned, and respecting user edits and request ordering.

#### Scenario: Unknown barcode matches an existing household product via LLM classification
- **WHEN** a user scans an unknown retail barcode in Shopping Mode, OpenFoodFacts returns a product title/measurement, and LLM classification returns a `matched_product`
- **THEN** the modal displays the OpenFoodFacts hint banner and a `"Matched existing product: <name>"` banner with a `"Create new product instead"` button
- **AND** the inline form defaults to confirming and staging that matched existing product with the scanned barcode and variant details ready to attach

#### Scenario: User overrides an LLM match to create a new product instead
- **WHEN** the LLM auto-matched an existing product and the user clicks `"Create new product instead"`
- **THEN** the inline form switches to creating a new product pre-populated with the classified product name, category, measurement, and scanned barcode details

#### Scenario: OpenFoodFacts lookup succeeds without LLM match or with LLM disabled
- **WHEN** OpenFoodFacts returns product data and LLM classification is disabled or returns no `matched_product`
- **THEN** the modal displays the OpenFoodFacts hint banner, pre-fills the new-product and variant fields (applying LLM standardized name, category, and measurement when available without overwriting user-edited fields), and lists matching existing products above the form

#### Scenario: Barcode not found in OpenFoodFacts still allows manual attachment or creation
- **WHEN** OpenFoodFacts returns no match for a scanned barcode
- **THEN** the modal displays a not-found hint banner and opens the inline new-product form alongside an inline search input to attach the barcode to an existing product

### Requirement: Purchase-mode inline matching, measurements, and variant/barcode controls in Shopping Mode
The Shopping Mode **Scan / Add Item** inline form SHALL match `Scan / Action` Purchase mode controls—inline existing-product search, live similar-product suggestions, inline category/location creation, due-days/rolling-average settings, product and variant measurements, and collapsible `Variant & Barcode Details`—while keeping Shopping Mode's `Purchased Date`, `Going to freezer`, `Label Mode`, and `Notes`.

#### Scenario: Attaching an unknown barcode to an existing product via inline search
- **WHEN** a user scans an unknown barcode that did not auto-match an existing product and searches for and selects an existing product using `"Search existing products to attach this barcode..."` (or from `Matching Products` / `Similar existing products`)
- **THEN** the inline form switches to confirming that existing product while preserving the scanned barcode and variant details so submitting stages the cart item and links the barcode to that product

#### Scenario: Expanding Variant & Barcode Details captures pack quantity, second barcode, and variant measurement
- **WHEN** a user expands `Variant & Barcode Details` (or scans an unknown barcode, which auto-expands it), sets a variant name, primary barcode pack quantity, optional second barcode, and variant measurement, and submits `Add to Cart`
- **THEN** the staged cart request (`POST /api/shopping/sessions/{id}/cart`) includes those variant, barcode, pack-quantity, and measurement fields alongside the Shopping Mode `going_to_freezer`, `purchased_on_date`, `due_on_date`, `label_print_mode`, and `notes` fields

#### Scenario: Creating a category or location inline during new-product entry
- **WHEN** a user is creating a new product in Shopping Mode **Scan / Add Item** and creates a new category or default location inline from the hierarchy selector
- **THEN** the new category or location is created and immediately selected on the form, and selecting a freezer location updates the `Going to freezer` default accordingly

### Requirement: Transfer Mode label reprint recovery
In Shopping Mode `transferring` phase when `printers_enabled` is `true`, the system SHALL provide a **Reprint Labels** action that reprints item labels for the currently selected untransferred items (or all untransferred committed items when none are selected), surfacing any `print_warnings` and opening consolidated `pdf_urls` for `browser_pdf` printers.

#### Scenario: Reprinting labels for selected items in Transfer Mode
- **WHEN** a user in `transferring` phase selects 2 untransferred items and clicks **Reprint Labels**
- **THEN** the system triggers label printing for only those 2 item IDs, displays any returned `print_warnings`, and opens any returned `pdf_urls`

#### Scenario: Reprinting all untransferred items when none are selected
- **WHEN** a user in `transferring` phase clicks **Reprint Labels** with zero items selected
- **THEN** the system triggers label printing for all untransferred items in the session, displays any returned `print_warnings`, and opens any returned `pdf_urls`

#### Scenario: Reprint Labels hidden when printers are disabled
- **WHEN** `printers_enabled` is `false` in `transferring` phase
- **THEN** the **Reprint Labels** control is not displayed
