# Proposal

## Why

The Label Printing settings page (`/settings?tab=printing`) still produces horizontal scrolling on both mobile and desktop: on mobile, unconstrained form controls (`Printer driver` `<select>`, inline dimension/DPI rows, printer endpoint strings, and 3×3 grid cell buttons) expand past the card's width, creating blank horizontal scroll space to the right; on desktop, the 6-column Selected Cell Elements table renders as soon as viewport width hits `768px` (`md`), even though the 256px sidebar + 240px Settings sub-nav leave less horizontal space than the table needs, clipping the `Actions` column and forcing horizontal scrolling.

## What Changes

- **Eliminate mobile horizontal overflow across Label Printing**: Constrain all remaining unconstrained controls in `LabelPrintingPanel.tsx` (`Printer driver` `<select>`, `Printer name` `<input>`, inline width/height/DPI/media rows, printer list rows/endpoints, and 3×3 label grid buttons) with `min-w-0 max-w-full` / `flex-wrap` / `break-all` so nothing expands past the mobile viewport width.
- **Container-responsive Selected Cell Elements (no horizontal scroll on desktop or mobile)**: Switch the Selected Cell Elements container from a viewport breakpoint (`md:hidden` / `hidden md:block`) to a CSS container query (`@container`, rendering stacked multi-line cards below `@[680px]` and the compact 6-column table only at `@[680px]` and wider, with tightened table control sizing so all 6 columns including `Actions` fit with zero horizontal scrolling).

## Capabilities

### New Capabilities

_(None — refines the existing `label-printing` capability.)_

### Modified Capabilities

- `label-printing`: Ensure the Label Printing settings page (both Label Printers form/list and Label Designer) renders without horizontal scrolling on mobile or desktop by constraining all form controls and switching Selected Cell Elements between stacked multi-line cards and the 6-column table based on actual container width (`@container`).

## Impact

- **Frontend (React / TypeScript)**:
  - `web/src/components/settings/LabelPrintingPanel.tsx`
  - `web/src/pages/SettingsPage.test.tsx`
