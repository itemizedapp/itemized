# Proposal

## Why

In `Scan` (`Purchase` mode), the destination toggle currently shows `Add to Cart` on the left and `Put Away Immediately` on the right (`web/src/components/ScannerDrawer.tsx`). Across the app's workspace switcher (`web/src/components/Layout.tsx`), `Inventory` sits on the left and `Shopping` sits on the right; flipping the toggle so **`Put Away Immediately`** is on the left and **`Add to Cart`** is on the right keeps the left-to-right spatial flow consistent across the application (inventory on the left, shopping mode/cart on the right).

## What Changes

- Reorder the two radio buttons inside the `Purchase destination` radiogroup in `web/src/components/ScannerDrawer.tsx` so **`Put Away Immediately`** renders on the left (first) and **`Add to Cart`** renders on the right (second).
- Preserve all existing behavior: route-aware defaults (`Add to Cart` when opened from `/shopping`, `Put Away Immediately` when opened elsewhere), switching between destinations without losing resolved product context, `use_item_names` shortcut auto-switching to `Put Away Immediately`, emerald active styling, and ARIA roles.
- Add left-to-right DOM order assertions in `web/src/components/Scanner.test.tsx` alongside the existing default-selection tests.
- Update `docs/use/barcode-scanning.md` phrasing (`**Put Away Immediately** / **Add to Cart**`) to match the updated visual order.

## Capabilities

### New Capabilities
- None

### Modified Capabilities
- `barcode-scanning`: Specify the left-to-right ordering of **`Put Away Immediately`** (left) and **`Add to Cart`** (right) in `Streamlined Purchase workflow`.

## Impact

- **Frontend**: `web/src/components/ScannerDrawer.tsx`, `web/src/components/Scanner.test.tsx`
- **Documentation**: `docs/use/barcode-scanning.md` (and rebuilt generated docs/in-app help via `make docs-build`)
- **Changelog**: `changelog.d/Changed/reorder-scan-purchase-destination-toggle.md`
- **Backend / Database / External Dependencies**: None
