# Spec Delta

## ADDED Requirements

### Requirement: Product custom fields integrated in Product detail metadata summary card
Populated `product`-scoped custom fields on `/products/:id` SHALL render inside the Metadata Summary card below a horizontal divider, using the same responsive column grid and label-over-value typography as built-in summary fields (`Label Mode`, `Measurement`), with masked `••••` Reveal/Hide controls for sensitive fields. When no `product`-scoped custom fields are populated, the divider and second row SHALL be omitted.

#### Scenario: Populated product custom fields render in a divided row inside the Metadata Summary card
- **WHEN** a user views `/products/:id` for a product with populated non-sensitive `product`-scoped custom fields (for example `Organic: No` and `Color: Yellow`)
- **THEN** the fields appear inside the Metadata Summary card below a horizontal divider using the same responsive grid columns and muted-label-over-bold-value layout as `Label Mode` and `Measurement`, with no bare custom-field strip floating outside the card

#### Scenario: Sensitive product custom fields render masked with Reveal/Hide inside the summary tile
- **WHEN** a product has a populated `sensitive` `product`-scoped custom field on `/products/:id`
- **THEN** its tile inside the Metadata Summary card shows the field label over masked `••••` with the Reveal/Hide toggle (and no Copy button), fetching plaintext via `?include_sensitive=true` only on Reveal

#### Scenario: Empty product custom fields omit the divider and second row
- **WHEN** a user views `/products/:id` for a product whose category has no `product`-scoped custom fields or no populated values
- **THEN** the Metadata Summary card displays only the top summary row without a divider or empty second row
