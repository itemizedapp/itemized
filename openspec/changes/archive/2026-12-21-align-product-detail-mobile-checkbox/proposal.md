# Proposal

## Why

On mobile viewports, the `Items in Stock` cards on `/products/:id` place the selection checkbox in a left column, whereas inventory list cards (`ProductsPage`) and Shopping Put Away cards (`ShoppingPage`) place their selection checkboxes in the top-right corner. The left checkbox gutter also narrows purchase summaries, notes, and item custom fields across the full height of each mobile item card.

## What Changes

- Move the mobile `Items in Stock` card selection checkbox on `/products/:id` to the **top-right** corner of the card header row, matching inventory list cards and Put Away cards, while keeping the padded tap target and checkbox-only selection behavior.
- Remove the outer left-column checkbox gutter on mobile item cards so the purchase summary, notes block, and item custom fields span the full card width.
- Move due status and `Opened` badges from the top-right header area into the bottom-left footer row paired with the right-aligned `Consume` and `...` overflow actions (keeping actions right-aligned when badges wrap on narrow phones or are absent).
- Label mobile due badges explicitly as `Due YYYY-MM-DD` (neutral pill) or `Overdue YYYY-MM-DD` (rose pill), and omit the due badge (and any `—` placeholder) when `due_on_date` is unset.
- Leave the desktop `Items in Stock` table (`>= 768px`) unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `product-detail-responsive-ui`: Update the mobile `Items in Stock` card requirement to place the padded selection checkbox in the top-right corner, span body content full width, move `Due YYYY-MM-DD` / `Overdue YYYY-MM-DD` and `Opened YYYY-MM-DD` badges into the bottom-left footer row paired with right-aligned actions, and omit the due badge when no due date is set.

## Impact

- **Frontend UI**: `web/src/pages/ProductDetailPage.tsx` (mobile `Items in Stock` card block only; no backend or API changes).
- **Tests**: `web/src/pages/ProductDetailPage.test.tsx`.
- **Specs & changelog**: `openspec/specs/product-detail-responsive-ui/spec.md` (via delta spec) and a changelog fragment under `changelog.d/Changed/`.
