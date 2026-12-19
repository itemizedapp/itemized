# Proposal

## Why

On the Product detail page (`/products/:id`), populated `product`-scoped custom fields currently render outside the Metadata Summary card as bare inline text floating in the page gutter. Unlike Variants and Items (whose custom fields sit cleanly inside their respective cards or table cells), this breaks visual consistency with the rest of the page's card-based layout.

## What Changes

- Move populated `product`-scoped custom fields inside the existing **Metadata Summary** card on `/products/:id` below a hairline horizontal divider (`border-t`).
- Render each populated field as a label-over-value tile matching the built-in summary fields (`Label Mode` and `Measurement`), aligned to the card's responsive column grid.
- Render sensitive product custom fields using the existing masked `••••` **Reveal / Hide** toggle inside the value slot (no Copy button).
- Omit the divider and second row completely when no `product`-scoped custom fields are populated.
- Keep Variant and Item inline custom field rendering unchanged.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: Integrate populated `product`-scoped custom fields into a divided second row inside the Product detail Metadata Summary card using the card's responsive grid and label-over-value typography.

## Impact

- **Frontend:** `web/src/pages/ProductDetailPage.tsx` and `web/src/pages/ProductDetailPage.test.tsx`.
- **Changelog:** `changelog.d/Changed/product-custom-fields-layout.md`.
- **Backend / Database:** None (no API, schema, or migration changes).
