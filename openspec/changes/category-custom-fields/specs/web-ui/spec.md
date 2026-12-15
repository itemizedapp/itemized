# Spec Delta

## ADDED Requirements

### Requirement: Category custom field management UI on Categories page
Users SHALL be able to view inherited fields and add, edit, reorder, and delete direct custom fields (name, `product` or `item` scope, `text`/`number`/`boolean` type, and `sensitive` flag) for any category on `/categories`.

#### Scenario: Adding a custom field from the Categories page
- **WHEN** a user opens custom fields management for a category on `/categories`, adds `"PIN"` with scope `Item`, type `Text`, and `Sensitive` checked, and saves
- **THEN** the UI sends `POST /api/categories/{id}/fields`, displays the new field under that category, and renders inherited parent fields read-only

#### Scenario: Deleting a category custom field requires confirmation
- **WHEN** a user clicks delete on a custom field on `/categories` and confirms
- **THEN** the UI sends `DELETE /api/categories/{id}/fields/{fieldId}` and removes the field from the category view

### Requirement: Editing product-scoped and item-scoped custom fields across inventory views
Product create/edit/detail views and the Variant modal SHALL render `product`-scoped custom fields (with Variant inputs showing inherited Product values as placeholders and allowing clear-to-inherit), while Add Item, Item Edit, Purchase, and Product detail item rows SHALL render `item`-scoped custom fields.

#### Scenario: Editing a variant custom field override on Product detail
- **WHEN** a user opens the Variant modal for a product in a category with `product`-scoped field `calories = 180`
- **THEN** the Variant modal shows `180` as the inherited placeholder, allows saving a variant override or clearing it back to inherit `180`, and refreshes the Product detail view

#### Scenario: Adding an item shows item-scoped fields only
- **WHEN** a user opens Add Item or Purchase for a category with both `product`-scoped and `item`-scoped custom fields
- **THEN** the form displays only the `item`-scoped fields, keeps them optional, and submits entered values with the purchase/item request

### Requirement: Masked display, reveal, and copy for sensitive custom fields
UI views displaying populated `sensitive` custom fields SHALL render their values masked as `••••` by default and provide explicit Reveal and Copy controls that fetch plaintext via `?include_sensitive=true` only when requested.

#### Scenario: Revealing and copying a sensitive item custom field
- **WHEN** a user views an item with a populated sensitive `pin` field on Product detail or opens Item Edit
- **THEN** the UI renders `••••` until the user clicks Reveal (fetching `GET /api/products/{id}?include_sensitive=true`) and allows copying the revealed value to the clipboard
