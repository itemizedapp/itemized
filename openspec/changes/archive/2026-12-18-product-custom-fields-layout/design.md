# Design

## Context

See `proposal.md` for motivation. In `web/src/pages/ProductDetailPage.tsx`, the Metadata Summary card is a single `rounded-2xl border` grid (`grid-cols-2 sm:grid-cols-3|4|5`), and `renderFieldEntries(productCustomFields, ..., "product-custom-fields")` is currently rendered as a separate sibling element outside that card. Variant cards and Item table cells already keep their inline custom fields inside their own containers.

## Goals / Non-Goals

**Goals:**
- Visually integrate populated `product`-scoped custom fields into the Metadata Summary card using the same responsive grid alignment and label-over-value typography as built-in summary fields (`Label Mode`, `Measurement`).
- Keep `data-testid="product-custom-fields"` and `data-testid="product-custom-fields-<key>"` stable so existing selectors and sensitive reveal behavior remain straightforward.

**Non-Goals:**
- Changing custom field layout on Variant cards or Item rows/cells.
- Adding a separate dedicated Details card.
- Any API, schema, or migration changes.

## Decisions

### 1. Divided second row inside the existing Metadata Summary card (Option A)
- **Decision**: Wrap the top summary grid row and an optional second custom-fields grid row inside a single `rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4` container. Separate the second row with `mt-4 border-t border-slate-200 pt-3 dark:border-slate-800` and render it only when at least one `product`-scoped field is populated (or present in `sensitive_fields_set` / `revealedProductCF`).
- **Rationale**: Keeps operational stock counters visually separated from category-defined attributes while making Product custom fields look native to the card layout.
- **Alternatives considered**:
  - *Unified grid without divider*: blends stock counters with user metadata when `Label Mode` or `Measurement` is hidden.
  - *Key-value pills inside the card footer*: busier for long text values compared to matching `Label Mode` / `Measurement`.

### 2. Shared responsive column count and typography
- **Decision**: Reuse the top row's computed `gridCols` (`sm:grid-cols-3|4|5`) with `grid-cols-2 gap-3` on the second row so labels align vertically with `In Stock`, `Min Stock`, `Default Due Days`, etc. Render each entry with `text-xs text-slate-600 dark:text-slate-400` label above `text-sm font-semibold break-words text-slate-900 dark:text-white` value (mounting `SensitiveValueDisplay` in the value slot for `sensitive` fields).
- **Rationale**: Guarantees crisp column alignment on both mobile and desktop viewports while letting long values wrap gracefully without overflowing tiles.

## Risks / Trade-offs

- **Many populated product custom fields** -> The responsive grid naturally wraps into additional rows inside the card without breaking column alignment or pushing stock counters out of place.
- **Existing tests querying `product-custom-fields`** -> Preserving `data-testid="product-custom-fields"` on the second row container and `product-custom-fields-<key>` on sensitive value displays keeps test compatibility intact.
