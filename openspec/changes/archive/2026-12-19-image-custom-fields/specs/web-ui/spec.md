# Spec Delta

## MODIFIED Requirements

### Requirement: Category custom field management UI on Categories page
Users SHALL be able to view inherited fields and add, edit, reorder, and delete direct custom fields (name with default placeholder `"Field name (e.g. Serial Number)"`, `product` or `item` scope, `Text`/`Number`/`Yes/No`/`Image` type labels backed by `text`/`number`/`boolean`/`image`, `required` flag defaulting to off, and `sensitive` flag) for any category on `/categories`.

#### Scenario: Adding a custom field from the Categories page
- **WHEN** a user opens custom fields management for a category on `/categories`, adds `"Serial Number"` with scope `Item`, type `Text`, and `Sensitive` checked (leaving `Required` unchecked or checking it), and saves
- **THEN** the UI sends `POST /api/categories/{id}/fields`, displays the new field under that category (with `Yes/No` shown for boolean types, `Image` shown for image types, and a `Required` badge when enabled), and renders inherited parent fields read-only

#### Scenario: Adding an image custom field from the Categories page
- **WHEN** a user adds `"Cooking Instructions"` with scope `Product` and type `Image` on `/categories`
- **THEN** the UI sends `POST /api/categories/{id}/fields` with `field_type: "image"` and displays `Image` as the field type label

#### Scenario: Deleting a category custom field requires confirmation
- **WHEN** a user clicks delete on a custom field on `/categories` and confirms
- **THEN** the UI sends `DELETE /api/categories/{id}/fields/{fieldId}` and removes the field from the category view

### Requirement: Editing product-scoped and item-scoped custom fields across inventory views
Product create/edit/detail views and the Variant modal SHALL render `product`-scoped custom fields (with Variant inputs showing inherited Product values as placeholders—or an inherited thumbnail indicator for `image` fields—and allowing clear-to-inherit), while Add Item, Item Edit, Purchase, and Product detail item rows SHALL render `item`-scoped custom fields. When Purchase, Add Item, or Cart Review is creating a new Product or attaching a new Variant (`variantId == null`), the form SHALL also expose `product`-scoped custom fields inside the New Product section and/or Variant & Barcode Details section (showing inherited Product defaults as placeholders when attaching a new Variant to an existing Product). Required fields SHALL display a required indicator, hide clear controls when no inherited fallback exists, and enforce validation matching Product, Variant (inheritable from Product), and Item rules.

For `image`-typed fields, forms SHALL provide a mobile-friendly photo picker (`accept="image/*"`), automatically downscale selected images client-side (longest edge `1600px`, JPEG quality `0.82`) to bake EXIF orientation and strip metadata before uploading via `POST /api/custom-field-images`, validate against `media_max_file_size` from `GET /api/auth/status`, display a thumbnail preview with Replace/Clear (or Inherit on variants) controls, and disable upload controls with a clear notice when `media_uploads_enabled` is `false` (such as in Demo Mode).

#### Scenario: Editing a variant custom field override on Product detail
- **WHEN** a user opens the Variant modal for a product in a category with `product`-scoped field `calories = 180`
- **THEN** the Variant modal shows `180` as the inherited placeholder, allows saving a variant override or clearing it back to inherit `180`, and refreshes the Product detail view

#### Scenario: Overriding and clearing an inherited product image on a variant
- **WHEN** a product has a `cooking_instructions` image set and the user opens the Variant modal for one of its variants
- **THEN** the modal shows the inherited product thumbnail indicator, lets the user upload a replacement image for that variant only, and offers an **Inherit** button to clear the variant override back to the product's image

#### Scenario: Demo Mode disables image field uploads in forms
- **WHEN** `GET /api/auth/status` returns `media_uploads_enabled: false` and a user views a form with an `image` custom field
- **THEN** the photo picker is disabled and displays a notice that image uploads are disabled in demo mode

#### Scenario: Adding an item shows item-scoped fields only
- **WHEN** a user opens Add Item or Purchase for an existing product without creating a new variant in a category with both `product`-scoped and `item`-scoped custom fields
- **THEN** the form displays only the `item`-scoped fields, requires any marked `required`, and submits entered values with the purchase/item request

#### Scenario: Purchasing and creating a new product exposes product-scoped custom fields
- **WHEN** a user creates a new product during Purchase (`creatingNew`) and selects a category with `product`-scoped custom fields
- **THEN** the New Product section renders those optional `product`-scoped inputs and submits entered values in `new_product.custom_fields`

#### Scenario: Attaching a new variant during Purchase, Add Item, or Cart Review exposes variant custom field overrides
- **WHEN** a user expands Variant & Barcode Details with no existing variant selected (`variantId == null`) in Purchase, Add Item, or Cart Review for a category with `product`-scoped custom fields
- **THEN** the Variant section renders those optional `product`-scoped inputs (showing inherited Product defaults as placeholders for existing products) and submits entered values in `variant_custom_fields`

### Requirement: Masked display and reveal/hide toggle for sensitive custom fields
UI views displaying populated `sensitive` custom fields SHALL render non-image values masked as `••••` by default and render `sensitive` `image` values as a blurred/frosted placeholder tile with a lock indicator (fetching neither the `image_id` nor image bytes until revealed). Both SHALL provide an explicit Reveal/Hide toggle that fetches sensitive values via `?include_sensitive=true` only when Reveal is requested, without a separate Copy button.

#### Scenario: Revealing and hiding a sensitive item custom field
- **WHEN** a user views an item with a populated sensitive `pin` field on Product detail or opens Item Edit
- **THEN** the UI renders `••••` until the user clicks Reveal (fetching `GET /api/products/{id}?include_sensitive=true`), shows plaintext with a Hide toggle and no Copy button, and returns to `••••` when Hide is clicked

#### Scenario: Clicking a blurred sensitive image reveals and allows hiding and zooming
- **WHEN** a user views a product or item with a populated `sensitive: true` image field on `/products/:id`
- **THEN** the UI displays a blurred/frosted placeholder tile without requesting `/api/custom-field-images/{id}` until clicked; clicking it fetches `GET /api/products/{id}?include_sensitive=true`, renders the real image thumbnail with zoom-on-click and a Hide control, and clicking Hide restores the blurred placeholder

### Requirement: Product custom fields integrated in Product detail metadata summary card
Populated `product`-scoped custom fields on `/products/:id` SHALL render inside the Metadata Summary card below a horizontal divider, using the same responsive column grid and label-over-value typography as built-in summary fields (`Label Mode`, `Measurement`), with masked `••••` Reveal/Hide controls for sensitive non-image fields, clickable thumbnails opening a zoom lightbox modal for non-sensitive `image` fields, and blurred/frosted click-to-reveal placeholders for sensitive `image` fields. When no `product`-scoped custom fields are populated, the divider and second row SHALL be omitted.

#### Scenario: Populated product custom fields render in a divided row inside the Metadata Summary card
- **WHEN** a user views `/products/:id` for a product with populated non-sensitive `product`-scoped custom fields (for example `Organic: No` and `Color: Yellow`)
- **THEN** the fields appear inside the Metadata Summary card below a horizontal divider using the same responsive grid columns and muted-label-over-bold-value layout as `Label Mode` and `Measurement`, with no bare custom-field strip floating outside the card

#### Scenario: Non-sensitive image custom field renders a zoomable thumbnail
- **WHEN** a user views `/products/:id` for a product with a populated `cooking_instructions` image field and clicks the thumbnail
- **THEN** a lightbox modal opens displaying the full image (served via subpath-safe `/api/custom-field-images/{id}`) and closes on close button, backdrop click, or `Escape`

#### Scenario: Sensitive product custom fields render masked with Reveal/Hide inside the summary tile
- **WHEN** a product has a populated `sensitive` `product`-scoped custom field on `/products/:id`
- **THEN** its tile inside the Metadata Summary card shows the field label over masked `••••` (or a blurred/frosted placeholder for `image` fields) with the Reveal/Hide toggle (and no Copy button), fetching sensitive values via `?include_sensitive=true` only on Reveal

#### Scenario: Empty product custom fields omit the divider and second row
- **WHEN** a user views `/products/:id` for a product whose category has no `product`-scoped custom fields or no populated values
- **THEN** the Metadata Summary card displays only the top summary row without a divider or empty second row
