# shopping-mode Delta Specification

## MODIFIED Requirements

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

## ADDED Requirements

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
