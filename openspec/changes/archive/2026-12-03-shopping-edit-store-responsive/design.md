# Design

## Context

See `proposal.md` for motivation. In `web/src/pages/ShoppingPage.tsx`:
- `Pencil` is already imported for `Ready` cart cards (`Edit`), while `Settings2` is used only on `Edit Store`.
- The store-bar wrapper uses `flex flex-wrap items-center gap-2` with an unsized `<select>` and full-text `Edit Store` + `New Store` buttons, causing `New Store` to wrap onto a second line on narrow viewports when a store is selected.
- Existing app buttons (`web/src/pages/ProductDetailPage.tsx`, `web/src/components/Layout.tsx`, `web/src/components/BarcodeScanner.tsx`) handle narrow-viewport icon-only collapse using `<span className="hidden sm:inline">...</span>` paired with `aria-label` and `title`.

## Goals / Non-Goals

**Goals:**
- Use the `Pencil` icon consistently on `Edit Store`.
- Guarantee the store `<select>`, `Edit Store`, and `New Store` remain on a single horizontal row on narrow viewports without `New Store` wrapping or losing its text label.
- Avoid runtime layout jitter from JavaScript width measurements.

**Non-Goals:**
- Modifying `StoreLayoutEditorModal`, backend store-layout endpoints, or unrelated action bars.

## Decisions

1. **Replace `Settings2` with `Pencil` on `Edit Store`**:
   - Remove the unused `Settings2` import from `web/src/pages/ShoppingPage.tsx` and render `<Pencil className="h-4 w-4 sm:h-3.5 sm:w-3.5" />`.
   - Using `h-4 w-4` (`16px`) when icon-only on `< sm` matches the `16px` line height of `text-xs` on `New Store`, keeping both buttons identical in height (`30px`) with `py-1.5`.

2. **Tailwind `hidden sm:inline` + single-row flex layout over `ResizeObserver`**:
   - Inner store-bar container: `flex w-full items-center gap-2` (replacing `flex-wrap` so `New Store` never spills to a second line).
   - Store `<select>`: `min-w-0 flex-1 truncate rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:flex-initial`.
   - `Edit Store` button: `inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 sm:px-2.5`, with `aria-label="Edit Store"`, `title="Edit Store"`, and `<span className="hidden sm:inline">Edit Store</span>`.
   - `New Store` button: add `shrink-0 whitespace-nowrap` to its solid secondary classes so the label always stays visible on one line.
   - *Alternative considered*: JS `ResizeObserver` measuring wrap overflow — rejected because it introduces first-paint flicker, effect state, and fragile JSDOM mocks, whereas `hidden sm:inline` + `min-w-0 flex-1 sm:flex-initial` follows the codebase's existing responsive pattern and prevents wrapping at all narrow widths regardless of store name length.

## Risks / Trade-offs

- **Long store names on very narrow phones (`320px`)**: The store `<select>` truncates inside `min-w-0 flex-1` rather than wrapping `New Store` → Intentional trade-off to preserve single-row layout and keep `New Store` unambiguous.
- **Icon-only `Edit Store` on `< sm`**: Relies on the `Pencil` icon plus `aria-label` / `title` → Matches `Edit` on `ProductDetailPage.tsx` and sits directly adjacent to the selected store dropdown.
