# Design

## Context

`web/src/components/ScannerDrawer.tsx` (lines 1532–1565) renders the `Purchase destination` segmented toggle (`role="radiogroup" aria-label="Purchase destination"`) using a two-column grid (`grid grid-cols-2`) with `Add to Cart` as the first child (left) and `Put Away Immediately` as the second child (right). Meanwhile, the app's primary workspace navigation in `web/src/components/Layout.tsx` places `Inventory` on the left and `Shopping` on the right. See `proposal.md` for motivation and `specs/barcode-scanning/spec.md` for the behavioral contract.

## Goals / Non-Goals

**Goals:**
- Flip the `Purchase destination` toggle order in `Scan` (`Purchase` mode) so **`Put Away Immediately`** sits on the left and **`Add to Cart`** sits on the right, matching the `Inventory` | `Shopping` left-to-right flow.
- Keep DOM order, visual order, keyboard focus order, and screen-reader reading order aligned.
- Cover the left-to-right order in Vitest and update user documentation phrasing to match.

**Non-Goals:**
- Changing route-aware destination defaults (`/shopping` still defaults to `"cart"`; all other routes still default to `"immediate"`).
- Changing `purchaseDestination` state values (`"immediate"` | `"cart"`), emerald styling, ARIA roles, form fields, or submission API endpoints.
- Regenerating documentation screenshots (deferred to `release-prepare`).

## Decisions

1. **Swap the two `<button role="radio">` elements directly in JSX (`web/src/components/ScannerDrawer.tsx`)**
   - *Rationale*: Placing the `Put Away Immediately` button before the `Add to Cart` button inside `grid grid-cols-2` keeps visual presentation, DOM traversal, keyboard Tab navigation, and assistive-technology reading order identical.
   - *Alternative considered*: CSS-only reordering via `order-*` or `flex-row-reverse`. Rejected because visual order would diverge from DOM/keyboard/screen-reader order.

2. **Assert radiogroup order explicitly in `web/src/components/Scanner.test.tsx`**
   - *Rationale*: Existing tests in `Scanner.test.tsx` check `aria-checked` state per radio label without checking button order. Asserting `within(destGroup).getAllByRole("radio")` accessible names equal `["Put Away Immediately", "Add to Cart"]` guards against accidental regressions while keeping existing default-selection tests intact.

3. **Align user documentation order (`docs/use/barcode-scanning.md`)**
   - *Rationale*: Update line 35 from `**Add to Cart** / **Put Away Immediately**` to `**Put Away Immediately** / **Add to Cart**` and rebuild generated docs/in-app help via `make docs-build` during implementation so help text matches the UI.

## Risks / Trade-offs

- **Muscle-memory shift for existing users** → Minimal risk: active selection remains highlighted in white/emerald, route-aware defaults are unchanged, and aligning left-to-right placement with `Inventory` | `Shopping` improves spatial consistency across the app.
