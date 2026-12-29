# Design

## Context

See `proposal.md` for motivation and scope. The current layout defines the persistent sidebar as `w-64` (`256px`) and `<main>` padding as `p-4` (`16px` each side, `32px` total), giving `288px` of fixed chrome overhead whenever the sidebar is shown:

| Viewport | Current Shell (`lg` = `1024px`) | Available `<main>` Content Width | Current Table Switch (`md` = `768px`) |
|---|---|---|---|
| `768px–895px` | Mobile nav (no sidebar) | `736px–863px` | Table (clipped `Consume` action) |
| `896px–1023px` | Mobile nav (no sidebar) | `864px–991px` | Table (paradoxically wider than `1024px`) |
| `1024px–1199px` | Desktop sidebar (`256px`) | `736px–911px` | Table (clipped & heavily wrapped) |
| `>= 1200px` | Desktop sidebar (`256px`) | `>= 912px` | Table (fits cleanly) |

In addition, `SectionNavLayout` (used by `/settings` and `/help`) renders its own `w-60` (`240px`) left sub-navigation at `md` (`768px`). Lowering the main shell sidebar threshold to `896px` without raising `SectionNavLayout` would display both sidebars simultaneously in `896px–1023px` (`256px + 240px = 496px` of navigation chrome).

Finally, `ModalBackdrop` renders `fixed inset-0` inline (without a portal) and page toasts on `ProductsPage`, `ProductDetailPage`, and `ShoppingPage` also render `position: fixed` inside `<main>`.

## Goals / Non-Goals

**Goals:**
- Establish a clean, non-inverted 3-zone responsive progression:
  - `< 896px` (`< nav`): mobile navigation (drawer, header `Inventory | Shopping` tabs, bottom `Scan` dock, mobile status strip/filter chips) + single-column cards.
  - `896px–1199px` (`nav+`, content `< 912px`): persistent desktop sidebar + single-column cards + toolbar sort (and complete bulk selection via `Select all` / `Deselect all` inside the desktop `More` popover).
  - `>= 1200px` (`nav+`, content `>= 912px`): persistent desktop sidebar + full 8-column `ProductsPage` table (with `Items in Stock` and `Price History` switching slightly earlier at their own container widths).
- Prevent double-sidebar layout crush on `/settings` and `/help` between `896px` and `1023px`.
- Keep all inline `position: fixed` modals and page toasts viewport-fixed (no CSS containment traps).
- Prevent container-width rebound when the sidebar disappears at `895px`.

**Non-Goals:**
- Converting `ProductsPage` cards to a 2-column grid in the middle zone (single-column `grid-cols-1` was selected for cleaner scan lines and badge alignment).
- Changing `isMobileDevice()` in `web/src/utils/scannerPreferences.ts` (`max-width: 767px` + `pointer: coarse` determines touch/phone camera auto-start, not layout breakpoints).
- Changing the desktop screenshot capture viewport (`1280x800` in `web/scripts/docs/screenshots.ts`), which remains in desktop sidebar + full table view.
- Converting `ModalBackdrop` to a React portal.

## Decisions

### 1. Custom Tailwind v4 `@theme` breakpoint `--breakpoint-nav: 56rem` (`896px`)
- **Decision**: Define `@theme { --breakpoint-nav: 56rem; }` in `web/src/index.css` and migrate all shell-coupled `lg:` classes across the 7 shell/dock/overlay files (`Layout.tsx`, `ProductsPage.tsx`, `ProductDetailPage.tsx`, `ShoppingPage.tsx`, `BulkActionBar.tsx`, `ActionMenu.tsx`, `ContextualHelpDrawer.tsx`) to `nav:`.
- **Rationale**: Keeps every navigation-dependent control (sidebar, mobile drawer, fixed/static header, top `Inventory | Shopping` tabs, mobile Quick Search icon, bottom dock, segmented status strip, mobile filter chips, desktop action clusters, overlay popovers/sheets, contextual help drawer, and toast bottom clearance) locked to one semantic breakpoint. Portrait tablets (`768px`, `820px`, `834px`) remain on touch-friendly mobile nav; half-screen 1080p windows (`960px`) and landscape tablets (`1024px+`) get the persistent desktop sidebar with at least `608px` of content width.
- **Alternatives considered**: Using built-in `md` (`768px`) is too narrow with a `256px` sidebar (`480px` content width); keeping `lg` (`1024px`) keeps portrait/landscape small windows on mobile nav longer than desired.

### 2. Local `@container` wrappers for tables (never `@container` on `<main>`)
- **Decision**: Place `@container` locally on non-modal wrappers around each table/card pair rather than on `<main>`:
  - `ProductsPage`: local `@container` div wrapping `products-card-list` and `products-table` (keeping `BulkActionBar`, modals, and toasts outside it), plus the existing `@container` on `products-toolbar` for `products-mobile-sort`.
  - `ProductDetailPage`: `@container` on the `Items in Stock` card container.
  - `PriceHistorySection`: `@container` on the purchase history ledger wrapper.
- **Rationale**: `container-type: inline-size` establishes layout containment in CSS, which turns an ancestor into the containing block for any `position: fixed` descendant. Putting `@container` on `<main>` would trap inline `ModalBackdrop` dialogs and fixed bottom toasts inside `<main>` instead of covering the sidebar and top header. Local wrappers keep tables responsive to their actual available width (including inside Home Assistant Ingress iframes) without affecting modals or toasts.
- **Alternatives considered**: Viewport-only custom breakpoint `--breakpoint-table: 75rem` (`1200px`). Simpler CSS, but tables wouldn't adapt to container width changes (such as sidebar changes or embedded iframe sizing).

### 3. Preventing container-width rebound at the nav boundary
- **Decision**:
  - `ProductsPage` uses `@[912px]` (table shown when container `>= 912px`, cards + `products-mobile-sort` below `912px`). At `895px` mobile nav, the maximum content width is `895 - 32 = 863px < 912px`, so `ProductsPage` can never rebound into a table below `896px`.
  - `Items in Stock` (`ProductDetailPage.tsx`) uses `nav:@[740px]` (~`1060px` viewport with desktop sidebar + padding + card padding).
  - `PriceHistorySection` uses `nav:@[680px]` (~`1000px` viewport with desktop sidebar + padding + card padding).
- **Rationale**: Because collapsing the `256px` sidebar at `895px` makes the content area suddenly `256px` wider, narrower pure container thresholds (`@[740px]` or `@[680px]`) would flip `cards -> table -> cards -> table` across the nav boundary. Stacking `nav:@[...]` guarantees no table ever renders while in mobile-nav mode while still letting narrower tables expand once the desktop content pane has sufficient room.

```text
Viewport:   0px            896px (nav)    1024px (lg)       1200px
            +----------------+--------------+-----------------+---------->
Shell:      | Mobile nav     | Desktop persistent sidebar (256px)
Products:   | 1-col Cards    | 1-col Cards                    | Table (@[912px])
Items:      | Cards          | Cards        | Table (~1060px, nav:@[740px])
Prices:     | Cards          | Cards        | Table (~1000px, nav:@[680px])
Settings/   | Dropdown       | Dropdown     | Split-pane sidebar (lg:)
  Help:     |                |              |
            +----------------+--------------+-----------------+---------->
```

### 4. Single-column cards in the middle zone + desktop `More` `Select all`
- **Decision**: Keep `products-card-list` as `grid-cols-1` across the entire card range (`0px–1199px`). Add `Select all (N)` / `Deselect all` above a plain hairline divider at the top of the desktop `BulkActionBar` `More` popover (matching the existing `leadingItem` in the mobile `ActionMenuSheet`).
- **Rationale**: Single-column cards preserve vertical alignment of product names, badges, multi-location rows, and `Open`/`Consume` actions without cramped wrapping. Adding `Select all` / `Deselect all` to the desktop `More` popover closes the usability gap in `896px–1199px`, where neither the table header checkbox nor the mobile `More` sheet is rendered.

### 5. Raise `SectionNavLayout` and `splitPane` from `md` (`768px`) to `lg` (`1024px`)
- **Decision**: Change `md:` classes in `web/src/components/SectionNavLayout.tsx` and the `splitPane` branch on `<main>` in `web/src/components/Layout.tsx` (`md:overflow-hidden md:p-0` -> `lg:overflow-hidden lg:p-0`) to `lg:`.
- **Rationale**: Prevents showing both the `256px` main sidebar and the `240px` secondary sidebar simultaneously in `896px–1023px`, while preserving the existing `1024px` minimum Settings/Help split-pane width (`528px` content pane).

## Risks / Trade-offs

- **[Risk] Tailwind v4.0.6 stacked variant compilation (`nav:@[740px]:block`, `nav:@[680px]:hidden`)** → During implementation, inspect the compiled CSS in `web/dist/assets/*.css` to verify valid nested `@media (width >= 56rem)` + `@container (width >= ...)` rules are emitted.
- **[Risk] `products-mobile-sort` and `products-card-list`/`products-table` live in separate `@container` divs** → Both divs are direct children of the same full-width page wrapper inside `<main>`, so their inline sizes are identical and both switch in lockstep at `@[912px]`.
- **[Risk] Existing unit tests assert literal Tailwind class names (`lg:static`, `lg:hidden`, `md:block`, `md:hidden`)** → Update every affected assertion in `Layout.test.tsx`, `ProductsPage.test.tsx`, `ProductDetailPage.test.tsx`, and any component tests for `BulkActionBar`, `ActionMenu`, `ContextualHelpDrawer`, `SectionNavLayout`, and `PriceHistorySection` alongside the component changes.
- **[Trade-off] Slight asymmetry for `Items in Stock` / `Price History` (`nav:@[...]`) vs `ProductsPage` (`@[912px]`)** → Keeps each table tailored to its actual column count rather than forcing compact 5–6 column tables into cards all the way up to `1200px`.
