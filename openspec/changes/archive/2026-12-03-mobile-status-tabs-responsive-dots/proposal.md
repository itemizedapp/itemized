# Proposal

## Why

On portrait phones (e.g., 375–390px), the mobile inventory status tab strip (`In Stock | Due Soon | Overdue | All`) uses an equal-width 4-column grid (`grid-cols-4`) with inline numeric count pills. This leaves excess empty space around the short `All` tab while squeezing `Due Soon` and `Overdue`, causing labels to truncate to `Due So...` and `Overd...` whenever counts are present.

## What Changes

- Switch the mobile-only (`lg:hidden`) inventory status tab strip in `ProductsPage` from equal-width `grid-cols-4` to a proportional flex layout (`flex-auto`, `whitespace-nowrap`, without `truncate`) wrapped in a `@container`, preserving `h-9` button height parity with Shopping Mode's tab bar.
- On narrow containers (`< 420px`), replace inline numeric count pills on `Due Soon` and `Overdue` (when `count > 0`) with compact semantic amber/rose indicator dots (`h-2 w-2`), while keeping exact counts accessible via `sr-only` text and button `title` attributes.
- On wider mobile/tablet containers (`>= 420px`, below `lg`), display the numeric amber/rose count pills instead of the indicator dots; when `count === 0` (or on `In Stock` / `All`), render neither dot nor pill.
- Update frontend unit tests in `web/src/pages/ProductsPage.test.tsx` to cover proportional flex layout, responsive dot vs. count pill rendering, zero-count omission, and filter preservation on tab switch.

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `web-ui`: Refine the mobile inventory segmented status tab strip (`In Stock | Due Soon | Overdue | All`) to use proportional flex sizing without label truncation and responsive amber/rose indicator dots on narrow phones that upgrade to numeric count pills on wider viewports.

## Impact

- **Frontend**: `web/src/pages/ProductsPage.tsx` (`products-mobile-status-tabs`), `web/src/pages/ProductsPage.test.tsx`.
- **Backend / API / Schema**: None.
- **Other views**: Desktop sidebar badges and Shopping Mode's 3-tab strip (`List | In Cart | Put Away`) are unchanged.
