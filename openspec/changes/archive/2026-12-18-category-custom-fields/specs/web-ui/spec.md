# Spec Delta

## ADDED Requirements

### Requirement: Category custom field management UI on Categories page
Users SHALL be able to view inherited fields and add, edit, reorder, and delete direct custom fields (name with default placeholder `"Field name (e.g. Serial Number)"`, `product` or `item` scope, `Text`/`Number`/`Yes/No` type labels backed by `text`/`number`/`boolean`, `required` flag defaulting to off, and `sensitive` flag) for any category on `/categories`.

#### Scenario: Adding a custom field from the Categories page
- **WHEN** a user opens custom fields management for a category on `/categories`, adds `"Serial Number"` with scope `Item`, type `Text`, and `Sensitive` checked (leaving `Required` unchecked or checking it), and saves
- **THEN** the UI sends `POST /api/categories/{id}/fields`, displays the new field under that category (with `Yes/No` shown for boolean types and a `Required` badge when enabled), and renders inherited parent fields read-only

#### Scenario: Deleting a category custom field requires confirmation
- **WHEN** a user clicks delete on a custom field on `/categories` and confirms
- **THEN** the UI sends `DELETE /api/categories/{id}/fields/{fieldId}` and removes the field from the category view

### Requirement: Editing product-scoped and item-scoped custom fields across inventory views
Product create/edit/detail views and the Variant modal SHALL render `product`-scoped custom fields (with Variant inputs showing inherited Product values as placeholders and allowing clear-to-inherit), while Add Item, Item Edit, Purchase, and Product detail item rows SHALL render `item`-scoped custom fields. When Purchase, Add Item, or Cart Review is creating a new Product or attaching a new Variant (`variantId == null`), the form SHALL also expose `product`-scoped custom fields inside the New Product section and/or Variant & Barcode Details section (showing inherited Product defaults as placeholders when attaching a new Variant to an existing Product). Required fields SHALL display a required indicator, hide clear controls when no inherited fallback exists, and enforce validation matching Product, Variant (inheritable from Product), and Item rules.

#### Scenario: Editing a variant custom field override on Product detail
- **WHEN** a user opens the Variant modal for a product in a category with `product`-scoped field `calories = 180`
- **THEN** the Variant modal shows `180` as the inherited placeholder, allows saving a variant override or clearing it back to inherit `180`, and refreshes the Product detail view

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
UI views displaying populated `sensitive` custom fields SHALL render their values masked as `••••` by default and provide an explicit Reveal/Hide toggle that fetches plaintext via `?include_sensitive=true` only when Reveal is requested, without a separate Copy button.

#### Scenario: Revealing and hiding a sensitive item custom field
- **WHEN** a user views an item with a populated sensitive `pin` field on Product detail or opens Item Edit
- **THEN** the UI renders `••••` until the user clicks Reveal (fetching `GET /api/products/{id}?include_sensitive=true`), shows plaintext with a Hide toggle and no Copy button, and returns to `••••` when Hide is clicked
