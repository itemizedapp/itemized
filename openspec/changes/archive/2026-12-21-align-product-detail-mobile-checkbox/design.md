# Design

## Context

See `proposal.md` - Why for motivation. On mobile viewports (`md:hidden`), `web/src/pages/ProductDetailPage.tsx` currently wraps each `Items in Stock` card in a horizontal flex container with a padded selection checkbox (`-m-2 p-2`, `h-5 w-5`) in the left column and places the due date (or `—`) and `Opened YYYY-MM-DD` badge in the top-right header area. Both `web/src/pages/ProductsPage.tsx` (inventory list cards) and `web/src/pages/ShoppingPage.tsx` (Put Away cards) already place their selection checkboxes in the top-right corner of the card header row.

## Goals / Non-Goals

**Goals:**
- Align mobile `Items in Stock` card checkbox placement with `ProductsPage` and `ShoppingPage` (top-right padded checkbox).
- Reclaim the full card width for purchase summaries, notes blocks, and item custom fields on narrow screens.
- Keep due status and `Opened` badges scannable and unambiguous by labeling due dates (`Due YYYY-MM-DD` / `Overdue YYYY-MM-DD`) in the bottom-left footer row and omitting the due badge when unset.
- Preserve the right-aligned action cluster (`Consume` + `...` `ActionMenu`) whether badges sit on the same row, wrap, or are absent.

**Non-Goals:**
- Modifying the desktop `Items in Stock` table (`hidden md:block`, including its leading checkbox column and `Due` column rendering `YYYY-MM-DD`, `YYYY-MM-DD · Overdue`, or `—`).
- Adding whole-card tap-to-select on item cards.
- Changing any API endpoints, bulk action bars, or `ActionMenu` behavior.

## Decisions

### 1. Option A card anatomy (footer badges paired with actions)

Mobile card structure:
- **Header row**: `flex items-start justify-between gap-2` with identity block on the left (`min-w-0 flex-1 space-y-0.5`: item name, variant name, measurement pill, location) and the padded selection checkbox on the top-right (`<label className="-m-2 inline-flex shrink-0 cursor-pointer items-center justify-center p-2">` containing the `h-5 w-5` `<input type="checkbox">`).
- **Middle blocks (full width)**: purchase summary (`item-mobile-purchase-${it.id}`), notes surface, and populated item custom fields sit directly inside the card container without a left checkbox gutter.
- **Footer row**: `mt-2.5 flex flex-wrap items-center gap-2` containing:
  - Left badge cluster (rendered when `it.due_on_date` or `it.opened_on_date` is set): `flex flex-wrap items-center gap-1.5` with `Due YYYY-MM-DD` / `Overdue YYYY-MM-DD` and optional `Opened YYYY-MM-DD`.
  - Right action cluster: `ml-auto flex shrink-0 items-center gap-1.5` holding `Consume` and the `...` `ActionMenu` trigger, ensuring actions remain right-aligned even when badges wrap onto a line above or no badges render.

*Alternatives considered:*
- *Option B (status strip below location, actions-only footer)*: Keeps dates near the top on tall note cards, but diverges from `ProductsPage`'s card anatomy and adds an extra vertical row to typical short cards.
- *Option C (due date beside top-right checkbox)*: Crowds 320–375px viewports when long names/locations meet an `Overdue` badge and checkbox.

### 2. Labeled pill styling for mobile due dates

Keep the desktop `dueStatusClass` helper unchanged for the table's `Due` column (`YYYY-MM-DD`, `YYYY-MM-DD · Overdue`, `—`). Use a separate pill styling for mobile footer badges so all status pills share a consistent `<Label> YYYY-MM-DD` cadence:
- Overdue (`it.due_on_date < localTodayISO()`): existing rose pill (`inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300`) with text `Overdue ${it.due_on_date}`.
- Non-overdue (`it.due_on_date` set): neutral pill (`inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300`) with text `Due ${it.due_on_date}`.
- Unset (`!it.due_on_date`): omit the due badge (no `—` placeholder on mobile).
- Opened (`it.opened_on_date` set): existing amber `openedBadgeClass` pill with text `Opened ${it.opened_on_date}`.

*Alternatives considered:*
- *Plain text `Due YYYY-MM-DD` beside pill `Opened YYYY-MM-DD`*: Creates uneven visual weight inside the same footer strip.
- *Keeping `—` placeholder*: Adds visual noise in the footer without a dedicated "Due" column header to explain it.

### 3. Checkbox-only selection

Unlike `ProductsPage` product cards (where tapping the card body navigates or toggles), item cards contain inline interactive controls (`Consume`, `ActionMenu`, custom-field sensitive Reveal/Hide toggles, and image lightbox triggers). Keeping selection strictly on the padded `-m-2 p-2` top-right checkbox avoids accidental selection when interacting with those controls.

## Risks / Trade-offs

- **Wrapping on very narrow viewports with both `Overdue` and `Opened` badges** → `flex-wrap` on the footer and `ml-auto` on the action cluster let badges occupy the top footer line while `Consume` and `...` stay cleanly right-aligned on the line below with zero horizontal overflow.
- **Tap-target proximity to card edge** → The `-m-2 p-2` label padding matches `ProductsPage` exactly, keeping a generous touch area without shifting visual alignment against the card border.
- **Test selector coupling** → Existing tests asserting `/Overdue/` and `Opened YYYY-MM-DD` inside `item-mobile-card-${id}` continue to match; any test inspecting DOM nesting between the checkbox and header will be updated alongside new assertions for the top-right header placement, `Due YYYY-MM-DD` / `Overdue YYYY-MM-DD` pills, and omitted unset due badge.
