# Spec Delta

## MODIFIED Requirements

### Requirement: QR quick-action route resolution and error handling
The web application SHALL keep `/go/:kind/:id` for item (`i`), product (`p`), and location (`l`) QR links as a lightweight resolver route, resolving both integer IDs and `legacy_uuid` tokens (including merged product aliases for `p`) via `POST /api/scan/resolve` and immediately redirecting (`replace: true`) to the corresponding primary detail page:
- `/products/:productId?item=:itemId` for an in-stock item (appending `&notice=item_already_consumed` when `consumed_on_date` is set)
- `/products/:productId` for a product
- `/locations/:locationId` for a location

When `:kind` is invalid or the target entity cannot be resolved, the route SHALL display a clear not-found or invalid-link message with a direct link to the Inventory home view (`/`).

#### Scenario: Resolving an integer item QR link
- **WHEN** an authenticated user opens `/go/i/42` for an in-stock item belonging to product `10`
- **THEN** the route resolves item `42` and redirects (`replace: true`) to `/products/10?item=42`

#### Scenario: Resolving a legacy UUID item QR link
- **WHEN** an authenticated user opens `/go/i/<legacy-uuid>` for an in-stock item with ID `42` belonging to product `10`
- **THEN** the route resolves the item by `legacy_uuid` and redirects (`replace: true`) to `/products/10?item=42`

#### Scenario: Resolving an already-consumed item QR link
- **WHEN** an authenticated user opens `/go/i/42` for an item belonging to product `10` with `consumed_on_date` set
- **THEN** the route resolves item `42` and redirects (`replace: true`) to `/products/10?item=42&notice=item_already_consumed`

#### Scenario: Resolving a merged product QR link
- **WHEN** Product A (ID `12`) was merged into Product B (ID `4`) and an authenticated user opens `/go/p/12`
- **THEN** the route resolves the merge alias and redirects (`replace: true`) to `/products/4`

#### Scenario: Resolving a location QR link
- **WHEN** an authenticated user opens `/go/l/3`
- **THEN** the route resolves location `3` and redirects (`replace: true`) to `/locations/3`

#### Scenario: Opening an unknown or invalid QR link
- **WHEN** an authenticated user opens `/go/i/999999` or `/go/x/123`
- **THEN** the screen displays a clear error state indicating the QR target was not found or is invalid, with a button to return to Inventory

## REMOVED Requirements

### Requirement: Item QR quick actions
**Reason**: The separate Item QR Quick Action view duplicated `ProductDetailPage` as a hidden parallel UI with fewer capabilities and diverging styling.
**Migration**: `/go/i/:id` redirects to `/products/:productId?item=:itemId` (and appends `&notice=item_already_consumed` when already consumed), where the scanned item is highlighted and all item actions (`Consume`, `Open`, `Edit`, `Mark Spoiled`, `Print Label`, `Delete Item`, and `Restore` in **Consumed History**) live in one place.

### Requirement: Product QR quick actions
**Reason**: The separate Product QR Quick Action view duplicated `ProductDetailPage` as a hidden parallel UI.
**Migration**: `/go/p/:id` redirects directly to `/products/:productId`.

### Requirement: Location QR quick actions
**Reason**: The separate Location QR Quick Action view duplicated `LocationDetailPage` as a hidden parallel UI.
**Migration**: `/go/l/:id` redirects directly to `/locations/:locationId`.

### Requirement: Display item name on QR quick-action screens
**Reason**: Item names are already displayed directly on `ProductDetailPage` (`Items in Stock` and `Consumed History`) and `LocationDetailPage`.
**Migration**: QR links redirect straight to `/products/:productId` and `/locations/:locationId`, which display `item.name`.
