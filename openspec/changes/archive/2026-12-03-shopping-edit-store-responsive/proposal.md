# Proposal

## Why

In `/shopping`'s top store bar, the **Edit Store** button currently uses a sliders icon (`Settings2`) instead of the pencil icon (`Pencil`) used by other edit actions across the app. Additionally, when a store is selected on narrower viewports, the store selector, **Edit Store**, and **New Store** wrap onto two lines so **New Store** spills onto a second row.

## What Changes

- **Switch `Edit Store` icon to `Pencil`**: Replace `Settings2` on **Edit Store** with `Pencil` (removing the unused `Settings2` import) so it matches other edit buttons in `/shopping` and across the app.
- **Keep the store bar on a single row**: Update the store-bar controls wrapper to stay on one horizontal line (`flex w-full items-center gap-2`, truncating the store `<select>` with `min-w-0 flex-1 truncate sm:flex-initial` and keeping both buttons `shrink-0`) so **New Store** never wraps onto a second line.
- **Collapse `Edit Store` to icon-only on narrow viewports**: Hide the visible `Edit Store` text label below the `sm` breakpoint (`<span className="hidden sm:inline">Edit Store</span>`) with `aria-label="Edit Store"` and `title="Edit Store"`, while keeping **New Store** spelled out (`whitespace-nowrap`) at all viewport widths so it is never confused with other `+` add actions.
- **Add frontend unit tests**: Verify the `Pencil` icon, accessible labels, responsive collapse classes, non-wrapping store bar layout, and spelled-out **New Store** button in `web/src/pages/ShoppingPage.test.tsx`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `shopping-mode`: Add responsive icon-only collapse, `Pencil` icon consistency, and single-row store-bar layout requirements for `Edit Store` and `New Store` without conflicting with in-flight deltas on existing requirements.

## Impact

- **Frontend**: `web/src/pages/ShoppingPage.tsx`
- **Tests**: `web/src/pages/ShoppingPage.test.tsx`
- **Changelog**: `changelog.d/Changed/shopping-edit-store-responsive.md`
- **Backend / Database / Docs**: None (button names and user-facing labels remain `Edit Store` and `New Store`).
