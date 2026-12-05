# Spec Delta

## ADDED Requirements

### Requirement: Receipt matching action in Shopping Mode In Cart
When `receipt_scan_enabled` is `true` and `In Cart` contains at least one item, `/shopping` SHALL display a **`Match Receipt`** action with a visible **Beta** badge in the `In Cart` toolbar (visible on both desktop and mobile viewports without modifying the 2-column mobile bottom dock) that opens the receipt matching modal. When `receipt_scan_enabled` is `false` or the cart is empty, **`Match Receipt`** SHALL be hidden.

#### Scenario: Match Receipt button appears when receipt matching is enabled and cart is non-empty
- **WHEN** `receipt_scan_enabled` is `true` and `/shopping` **`In Cart`** has 1 or more staged cart entries
- **THEN** the `In Cart` toolbar renders **`Match Receipt`** with a **Beta** badge on both mobile and desktop viewports while keeping the mobile bottom dock (`Scan to Cart` | `Finish & Print`) unchanged, and clicking it opens `ReceiptMatchModal`

#### Scenario: Match Receipt button hidden when receipt model is unconfigured or cart is empty
- **WHEN** `receipt_scan_enabled` is `false` (for example, `llm_receipt_model` is blank or Demo Mode is active) OR `In Cart` has zero items
- **THEN** `/shopping` does not display the **`Match Receipt`** button
