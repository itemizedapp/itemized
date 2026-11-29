# Design

## Context

See `proposal.md` for why iOS standalone PWA still exhibits ~60px of blank horizontal scroll space on `/settings?tab=printing` even though desktop browsers at mobile width do not.

In CSS, setting `overflow-y: auto` with default `overflow-x: visible` automatically computes `overflow-x` to `auto`. In `Layout.tsx`, `<main id="main-content">` has `overflow-y-auto` without `overflow-x-hidden`. On iOS WebKit, native `<select>` controls forced to `font-size: 16px` (for anti-zoom) with long `<option>` strings (e.g. `"Brother QL — QL-720NW / 810W / 820NWB (TCP :9100)"`) report shadow-DOM text overflow into the nearest scrollable ancestor's `scrollWidth`, causing iOS to make `<main>` horizontally scrollable into blank space.

## Goals / Non-Goals

**Goals:**
- Prevent spurious blank horizontal scrolling on `<main id="main-content">` and split-pane content panes on iOS Safari and standalone PWAs.
- Clip long `<select>` text cleanly inside `<select>` boundaries across the app.

**Non-Goals:**
- Disabling horizontal scrolling inside inner elements that explicitly declare `overflow-x-auto` (e.g., wide data tables or code blocks in Help).
- Reducing iOS form control font size below `16px` (which would re-introduce iOS auto-zoom on focus).

## Decisions

### 1. Explicit `overflow-x-hidden` on primary vertical scroll containers
- **Decision**:
  - In `web/src/components/Layout.tsx`, add `overflow-x-hidden` alongside `overflow-y-auto` on `<main id="main-content">`.
  - In `web/src/components/SectionNavLayout.tsx`, add `md:overflow-x-hidden` alongside `md:overflow-y-auto` on `contentRef`.
  - In `web/src/components/settings/LabelPrintingPanel.tsx`, add `overflow-x-hidden` on both `<section>` cards (`Label Printers` and `Label Designer`).
- **Why**: Stops `overflow-y: auto` from implicitly turning `overflow-x` into `auto` on the page scroll container, guaranteeing that WebKit shadow-DOM overflow cannot make the entire page pan horizontally while preserving vertical scrolling and any inner explicit `overflow-x-auto` regions.

### 2. Base CSS `<select>` text-overflow clipping in `web/src/index.css`
- **Decision**: In `@layer base` of `web/src/index.css`, add:
  ```css
  select {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  ```
- **Why**: Complements the existing `input[type="date"]` iOS overflow rule in `web/src/index.css` so native `<select>` controls clip long option labels inside their border box everywhere in the app rather than leaking intrinsic text width into ancestors on iOS WebKit.

## Risks / Trade-offs

- **[Risk] `overflow-x-hidden` on `<main>` could mask a genuinely overflowing element in future pages** → Mitigation: We already fixed every layout width issue in `LabelPrintingPanel.tsx` (verified at mobile widths on desktop without `overflow-x-hidden`), and inner tables/code blocks that intentionally scroll horizontally use their own `overflow-x-auto` wrappers.
