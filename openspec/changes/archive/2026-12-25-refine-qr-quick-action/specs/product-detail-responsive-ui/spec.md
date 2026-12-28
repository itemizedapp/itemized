# Spec Delta

## ADDED Requirements

### Requirement: Highlighted item deep-linking from QR links
When `/products/:id` is opened with a positive numeric `?item=<itemId>` query parameter matching an in-stock item, the page SHALL visually highlight that item's desktop table row and mobile card (`data-highlighted="true"`) and scroll it into view. When `<itemId>` is absent from in-stock items and matches an entry in `recent_consumed`, the page SHALL auto-expand **Consumed History**, visually highlight that entry beside its **Restore** button, and scroll it into view (displaying the already-consumed floating status toast when `?notice=item_already_consumed` is present). Unknown or non-numeric `item` query values SHALL be ignored cleanly without throwing errors.

#### Scenario: Highlighting an in-stock item from a QR deep link
- **WHEN** a user opens `/products/10?item=42` where item `42` is currently in stock
- **THEN** item `42`'s desktop row and mobile card render with `data-highlighted="true"` and a visible indigo highlight accent, and the matching element is scrolled into view

#### Scenario: Auto-expanding Consumed History and highlighting a consumed item from a QR deep link
- **WHEN** a user opens `/products/10?item=42&notice=item_already_consumed` where item `42` is in `recent_consumed`
- **THEN** **Consumed History** expands automatically, item `42`'s entry renders with `data-highlighted="true"` and a visible indigo highlight accent beside its **Restore** button, the entry is scrolled into view, and the already-consumed status toast is displayed

#### Scenario: Ignoring an unknown or invalid item query parameter
- **WHEN** a user opens `/products/10?item=999999` or `/products/10?item=abc`
- **THEN** `/products/10` renders normally without highlighting any row, auto-expanding **Consumed History**, or showing an error
