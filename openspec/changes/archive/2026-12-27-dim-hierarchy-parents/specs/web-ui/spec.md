# Spec Delta

## ADDED Requirements

### Requirement: Dimmed parent prefixes on hierarchical paths across high-impact views
Whenever a `" > "`-delimited category or location hierarchy path is rendered in `ProductsPage` (desktop table and mobile cards), `QuickSearch` (modal and `/search`), `ProductDetailPage`, `ShoppingPage`, `ScannerDrawer`, `StoreLayoutEditorModal`, or the `CategoriesPage` default location badge, the leaf segment SHALL preserve the container's existing text color without brightening de-emphasized text, and the ancestor prefix including the trailing `" > "` separator SHALL be visually dimmed relative to the leaf while preserving the full `"Parent > Child"` text content for accessibility, tooltips, and copying. Single-segment names containing no `" > "` separator SHALL render without a dimmed prefix. Excluded (strikethrough) category rows in `StoreLayoutEditorModal` SHALL remain uniformly muted without brightening the leaf or stacking extra dimming on already-excluded text.

#### Scenario: Leaf inherits container color on muted metadata and primary surfaces
- **WHEN** a user views a nested path such as `Kitchen > Fridge > Top Shelf` on a muted metadata surface (`ProductDetailPage` category subtitle or item location, `ProductsPage` mobile card metadata, or `QuickSearch` result metadata) or a brighter primary surface (`ProductsPage` desktop table)
- **THEN** the leaf segment (`Top Shelf`) retains the container's existing text color without brightening de-emphasized metadata
- **AND** the ancestor prefix (`Kitchen > Fridge > `) is visually dimmed relative to the leaf
- **AND** the element's accessible text content remains `Kitchen > Fridge > Top Shelf`

#### Scenario: Quick Search styles single-location, fallback, and category paths consistently with multi-location breakdowns
- **WHEN** `QuickSearch` (in modal mode or on `/search`) displays matching products with nested categories and either single, fallback (`default_location_name`), or multi-location breakdowns
- **THEN** the category path, single/fallback location path, and every entry in the multi-location breakdown dim ancestor prefixes relative to each leaf segment while keeping the metadata row's existing text color on each leaf

#### Scenario: Shopping Mode dims parent prefixes across List, Hidden, In Cart, and Put Away
- **WHEN** a user views `/shopping` with nested categories or locations
- **THEN** category section headers on the List tab, category names on Hidden/Dismissed rows, default locations on List and In Cart cards, and item/default locations on Put Away (single items, collapsed groups sharing one location, and expanded group rows) all dim ancestor prefixes relative to each leaf segment while preserving each row's existing text color

#### Scenario: Scanner Drawer dims parent prefixes on search matches, staged transfers, and candidates
- **WHEN** a user views matching products (Purchase, Consume, Open, or Transfer), staged transfer items, or action candidate items in `ScannerDrawer` with nested categories or locations
- **THEN** each displayed category or location path dims its ancestor prefix relative to its leaf segment while preserving the row's existing text color

#### Scenario: Store Layout Editor dims parents on active rows and leaves excluded rows uniformly muted
- **WHEN** a user opens `StoreLayoutEditorModal` with nested categories where some rows are active and others are excluded (directly or inherited from an excluded parent)
- **THEN** active rows render their ancestor prefix dimmed relative to the leaf segment
- **AND** excluded strikethrough rows render uniformly muted without stacking extra dimming on the ancestor prefix or brightening the leaf segment

#### Scenario: Categories page dims parent prefixes in default location badges
- **WHEN** `CategoriesPage` displays a category row whose default location badge is a nested path (e.g., `Kitchen > Refrigerator`)
- **THEN** `Kitchen > ` is dimmed relative to `Refrigerator` while preserving the badge's existing text color on `Refrigerator`

#### Scenario: Single-level names render without a dimmed parent prefix
- **WHEN** any high-impact surface renders a category or location name with no `" > "` separator (such as `Pantry`)
- **THEN** the name renders with no dimmed parent span and preserves the container's existing text color
