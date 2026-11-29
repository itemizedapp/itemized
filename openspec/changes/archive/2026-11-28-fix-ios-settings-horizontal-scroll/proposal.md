# Proposal

## Why

On iOS in standalone PWA mode, `/settings?tab=printing` still allows horizontal scrolling into ~60px of empty dark space to the right of the cards even though desktop browsers at mobile width cannot scroll horizontally. On iOS WebKit, native `<select>` elements rendered at `16px` font size (for anti-zoom) with long `<option>` labels (such as `"Brother QL — QL-720NW / 810W / 820NWB (TCP :9100)"`) leak shadow-DOM text overflow into the nearest scrollable ancestor's `scrollWidth`; because `<main id="main-content">` uses `overflow-y-auto` (which implicitly computes `overflow-x` to `auto` in CSS), iOS makes `<main>` horizontally scrollable into blank space.

## What Changes

- **Prevent horizontal scrolling on the primary scroll containers**: Explicitly set `overflow-x-hidden` alongside `overflow-y-auto` on `<main id="main-content">` in `Layout.tsx` and on the right content pane in `SectionNavLayout.tsx` (`md:overflow-x-hidden`), plus `overflow-x-hidden` on `LabelPrintingPanel.tsx` section cards, so iOS WebKit shadow-DOM overflow can never create spurious horizontal page scrolling while inner elements that explicitly opt into horizontal scrolling remain unaffected.
- **Clip native `<select>` shadow-DOM overflow on iOS**: Add `max-width: 100%; overflow: hidden; text-overflow: ellipsis;` on `select` in `web/src/index.css` so long `<option>` text is clipped cleanly inside `<select>` bounds on iOS WebKit.

## Capabilities

### New Capabilities

_(None — refines the existing `web-ui` capability.)_

### Modified Capabilities

- `web-ui`: Explicitly prevent horizontal scrolling on the main content scroll container (`overflow-x-hidden` alongside `overflow-y-auto`) and clip native `<select>` text overflow so iOS Safari and standalone PWAs never exhibit spurious blank horizontal scrolling on pages with long `<select>` options.

## Impact

- **Frontend (React / CSS)**:
  - `web/src/index.css`
  - `web/src/components/Layout.tsx` (+ `web/src/components/Layout.test.tsx`)
  - `web/src/components/SectionNavLayout.tsx`
  - `web/src/components/settings/LabelPrintingPanel.tsx` (+ `web/src/pages/SettingsPage.test.tsx`)
