# Design

## Context

See `proposal.md` for why horizontal overflow still occurs on `/settings?tab=printing` on both mobile and desktop.

Two distinct CSS layout issues remain in `web/src/components/settings/LabelPrintingPanel.tsx`:
1. **Mobile overflow from unconstrained controls in Label Printers and 3×3 Grid**:
   - The `Printer driver` `<select>` (`className="${INLINE_INPUT_CLASS} sm:col-span-8"`) has no `w-full max-w-full min-w-0`. On iOS (where form controls use `font-size: 16px`), its longest `<option>` (`"Brother QL — QL-720NW / 810W / 820NWB (TCP :9100)"`) pushes its CSS Grid track wider than the viewport.
   - The printer list item metadata wrapper lacks `min-w-0` and `break-all` on long `font-mono` endpoints, and the inline width/height/unit and DPI/media flex groups lack `flex-wrap max-w-full`.
   - The 3×3 label layout grid buttons lack `min-w-0 overflow-hidden`, allowing long cell labels/badges to push grid tracks beyond `1fr` on narrow phones.
2. **Desktop overflow in Selected Cell Elements table**:
   - On desktop, Settings renders inside a 3-column shell (256px app sidebar + 240px Settings sub-nav + content pane). Using the viewport breakpoint `md:` (`768px`) switches to the 6-column table when the actual Selected Cell Elements box is only ~520–650px wide—too narrow for 6 columns, clipping the right-most `Actions` column and forcing horizontal scrolling.

## Goals / Non-Goals

**Goals:**
- Zero horizontal scrolling on `/settings?tab=printing` across mobile (375px+) and desktop viewports.
- Never clip the `Actions` column or any form control in Label Printers or Label Designer.

**Non-Goals:**
- Changing Settings split-pane sidebar widths or removing any Label Designer controls.
- Changing any backend APIs or Go code.

## Decisions

### 1. Constrain every form control, printer row, and 3×3 grid cell in `LabelPrintingPanel.tsx`
- **Decision**:
  - Add `w-full max-w-full min-w-0` to `Printer name` `<input>`, `Printer driver` `<select>`, and `endpoint` `<input>` (plus `min-w-0` on the form grid and `<section>` cards).
  - Add `flex-wrap max-w-full` to the inline width/height/unit and DPI/media flex wrappers.
  - Add `min-w-0` to the printer list item text wrapper and `break-all` to the `font-mono` endpoint `<span>`.
  - Add `min-w-0 overflow-hidden` to each 3×3 grid `<button>` and `max-w-full break-words` to cell badges/labels.
- **Why**: Eliminates every remaining element whose intrinsic `min-content` width can exceed the card width on 375–390px iOS viewports.

### 2. Switch Selected Cell Elements from viewport `md:` to CSS `@container` (`@[680px]`)
- **Decision**:
  - Mark the Selected Cell Elements wrapper with `@container`.
  - Render the stacked multi-line element cards (`data-testid="label-elements-mobile-list"`) with `@[680px]:hidden` instead of `md:hidden`.
  - Render the 6-column table (`data-testid="label-elements-desktop-table"`) with `hidden @[680px]:block` instead of `hidden overflow-x-auto md:block` (removing horizontal scrolling completely), and tighten table controls (`w-24` prefix input, compact `px-2 py-1.5` selects) so all 6 columns fit comfortably inside `680px`.
- **Why**: Container queries (already used in `ProductsPage.tsx`) measure the actual available width inside the Selected Cell Elements box, accounting for the sidebar and Settings sub-nav automatically. On mobile and medium desktop windows where the box is `< 680px`, multi-line cards render cleanly with zero horizontal scroll; on wide desktop monitors (`>= 680px` container width), the full 6-column table renders cleanly with zero clipping.
- **Alternatives considered**:
  - *Using `xl:` viewport breakpoint*: Still breaks if a user resizes the browser window or has a larger font size, whereas `@[680px]` directly measures the card's real width.
  - *Removing the desktop table altogether*: Unnecessary when wide desktop screens have plenty of room for the compact table; `@[680px]` gives the best of both worlds.

## Risks / Trade-offs

- **[Risk] Exact container threshold (`680px`) could be slightly tight with very long translated or custom strings** → Mitigation: Tighten table cell padding and `w-24` prefix width so the table's natural width is ~600–620px, leaving a comfortable ~60px buffer at `@[680px]`.
