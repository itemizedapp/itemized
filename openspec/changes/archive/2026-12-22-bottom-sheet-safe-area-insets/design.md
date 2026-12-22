# Design

## Context

See `proposal.md` - Why for motivation. In `web/src/`:

- `web/index.html` enables `viewport-fit=cover`, allowing fixed overlays to render into the iOS home-indicator region.
- `ModalBackdrop.tsx` renders only the dim backdrop (`fixed inset-0 ...`) with `role="dialog"` and `aria-modal="true"`. Each bottom-sheet modal duplicates its own flex alignment (`items-end justify-center sm:items-center`), corner rounding (`rounded-t-2xl sm:rounded-2xl`), height (`max-h-[92dvh]`), surface colors, and optional safe-area inset padding.
- `CategoryModal`, `LocationModal`, and `CategoryCustomFieldsModal` already apply `pb-[env(safe-area-inset-bottom)] sm:pb-0` on their sheet container; `ConfirmModal` and `ActionMenu` use their own padded safe-area rules (`pb-[calc(...+env(safe-area-inset-bottom))]`); the remaining 10 `ModalBackdrop` bottom sheets and `ContextualHelpDrawer` omit bottom safe-area clearance.
- `StoreLayoutEditorModal` currently uses `rounded-2xl`, `max-h-[88vh]`, and a duplicate inner `role="dialog" aria-modal="true"`.

## Goals / Non-Goals

**Goals:**
- Provide a single reusable `ModalSheet` primitive exported alongside `ModalBackdrop` so future bottom-sheet modals inherit safe-area handling, responsive corner rounding, and `dvh` sizing automatically.
- Ensure every bottom-sheet modal and bottom-docked drawer clears `env(safe-area-inset-bottom)` on mobile without changing desktop centered-dialog appearance.
- Preserve existing modal widths, dark/light surface shades, `data-testid` hooks, and footer layout behavior.

**Non-Goals:**
- Migrating `ConfirmModal` or `ActionMenu` (they already handle `env(safe-area-inset-bottom)` with specialized padding/chrome and backdrop behavior).
- Changing non-bottom-sheet centered dialogs (`QuickSearch`, `Layout` shortcuts help, `ProductsPage` merge/reclassify modals).
- Modifying pinned footer behavior or modal form logic.

## Decisions

### 1. Export `ModalSheet` from `web/src/components/ModalBackdrop.tsx`
Add a `ModalSheet` component wrapping `ModalBackdrop`:

```tsx
export interface ModalSheetProps {
  onClose: () => void;
  ariaLabel: string;
  zIndexClassName?: string;
  maxWidthClassName?: string; // e.g. "max-w-md" | "max-w-xl" | "max-w-2xl" (default "max-w-2xl")
  surface?: "slate-950" | "slate-900"; // default "slate-950"
  padded?: boolean; // compact p-5 modal without flex-col scroll shell (default false)
  maxHeight?: boolean; // apply max-h-[92dvh] (default true when !padded)
  testId?: string;
  panelClassName?: string;
  children: React.ReactNode;
}
```

- Backdrop classes: `flex items-end justify-center sm:items-center sm:p-4`. Adding `sm:p-4` gives centered dialogs horizontal breathing room on narrow `sm` viewports without affecting `< sm` edge-to-edge bottom sheets.
- Panel classes (default flex-column sheet, `padded={false}`): `flex w-full ${maxWidthClassName} flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl dark:border-slate-800 ${surfaceClass} sm:rounded-2xl sm:pb-0` plus `max-h-[92dvh]` when `maxHeight` is true.
- Panel classes (compact padded sheet, `padded={true}`): `w-full ${maxWidthClassName} rounded-t-2xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl dark:border-slate-800 ${surfaceClass} sm:rounded-2xl sm:pb-5`.
- *Alternative considered:* Patching safe-area classes onto each modal individually (rejected because duplicated sheet shells caused this drift originally).

### 2. Apply safe-area padding on the sheet shell rather than only on pinned footers
- Protects both footer-present states (including sticky footers added in `ScannerDrawer`, `AddItemModal`, and `CartReviewModal`) and footer-less states (idle `ScannerDrawer`, `BarcodeScanModal`, `ShoppingPage` Set Location).
- Produces zero visual seam because every sheet footer uses the same background color as its enclosing shell (`bg-white dark:bg-slate-950` or `dark:bg-slate-900`), giving `0.75rem + env(safe-area-inset-bottom)` clearance beneath footer buttons on `< sm` and `0.75rem` on `sm+`.
- Matches the established pattern already used by `CategoryModal`, `LocationModal`, and `CategoryCustomFieldsModal`.
- *Alternative considered:* Adding `pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3` only on footer divs (rejected because footer-less states and non-sticky modals would remain exposed).

### 3. Surface mapping across adopted modals
- `slate-950` (default): `ScannerDrawer`, `AddItemModal`, `CartReviewModal`, `ItemEditModal`, `VariantModal`, `ReceiptMatchModal`, `BarcodeScanModal`, `ShoppingPage` "Review items before finishing" (`padded`, `max-w-md`, `panelClassName="space-y-4"`), `ShoppingPage` "Set Location".
- `slate-900`: `StoreLayoutEditorModal` (`max-w-xl`), `CategoryModal` (`max-w-md`, `maxHeight={false}`), `LocationModal` (`max-w-md`, `maxHeight={false}`), `CategoryCustomFieldsModal` (`max-w-xl`).
- `StoreLayoutEditorModal` cleanup: switching to `ModalSheet` aligns mobile corners to `rounded-t-2xl sm:rounded-2xl`, upgrades `max-h-[88vh]` to `max-h-[92dvh]`, and removes the duplicate inner `role="dialog" aria-modal="true"`.

### 4. Keep `ContextualHelpDrawer` standalone
`ContextualHelpDrawer` is a non-backdrop `<aside>` anchored to `bottom-0` on `< lg` viewports and docked as a right-hand rail on `lg+`. Adding `pb-[env(safe-area-inset-bottom)] lg:pb-0` directly to its `<aside>` class matches its `lg` breakpoint without forcing it through `ModalBackdrop`.

## Risks / Trade-offs

- [Footer background mismatch] → If a future modal sets a footer background shade that differs from its enclosing `ModalSheet` surface, the shell's bottom safe-area band would show the shell background beneath the footer. Keep footer background colors matched to the `ModalSheet` `surface` prop.
- [Nested dialog queries in tests] → Removing the duplicate `role="dialog"` from `StoreLayoutEditorModal` changes the number of dialog elements rendered when it is open from 2 to 1. Update `StoreLayoutsPage.test.tsx` if any test relies on nested dialogs.
- [jsdom does not compute CSS `env()`] → Unit tests verify the responsive Tailwind class tokens (`pb-[env(safe-area-inset-bottom)]`, `sm:pb-0`, `lg:pb-0`, etc.), matching the convention in `Layout.test.tsx`.
