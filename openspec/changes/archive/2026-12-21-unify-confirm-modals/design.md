# Design

## Context

See `proposal.md` for motivation and scope. Currently:
- `web/src/components/taxonomy/DeleteConfirmModal.tsx` implements the preferred custom confirmation dialog on top of `ModalBackdrop` (`role="dialog"`, `aria-modal="true"`, mobile bottom-sheet / desktop centered card, `Escape` dismissal disabled while deleting, inline `role="alert"` error banner), used only in `web/src/pages/TaxonomyPages.tsx` (3 sites).
- `web/src/pages/StoreLayoutsPage.tsx` renders a hand-rolled copy of that modal without `Escape` handling, mobile bottom-sheet rounding/safe-area padding, or inline modal error display.
- 6 call sites still call native `window.confirm()`: 3 in `ProductDetailPage.tsx`, 2 in `ProductsPage.tsx` (including non-delete bulk `Consume All`), and 1 inside `CategoryCustomFieldsModal.tsx` (which itself renders inside a `ModalBackdrop`).
- Zero `window.alert()` or `window.prompt()` calls exist in `web/src/`.

## Goals / Non-Goals

**Goals:**
- Consolidate all 10 confirmation dialogs onto one shared `web/src/components/ConfirmModal.tsx`.
- Eliminate every `window.confirm()` call and test spy from `web/src/`.
- Support non-destructive primary confirmation styling (`variant="primary"`, indigo) alongside destructive styling (`variant="destructive"`, rose) so rose remains reserved for destructive deletes.
- Ensure safe nested-modal stacking and `Escape` key scoping when `ConfirmModal` is opened from inside `CategoryCustomFieldsModal`.
- Add missing `try/catch` and inline error display on `ProductDetailPage` header `Delete Product`, single-item delete, and `StoreLayoutsPage` `Delete Store`.

**Non-Goals:**
- No backend Go, API, or SQLite schema changes.
- Do not convert multi-step or domain-specific modals (e.g., `Merge Products`, `Reclassify`, Shopping `Finish & Print` review prompt).
- Do not add confirmation prompts to actions that currently execute immediately with Undo toasts or without confirmation (e.g., single Consume, Delete Variant, Revoke API token).

## Decisions

### 1. Shared `ConfirmModal` API (`web/src/components/ConfirmModal.tsx`)

Promote and generalize `DeleteConfirmModal` directly into `web/src/components/ConfirmModal.tsx`:

```ts
export interface ConfirmModalProps {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  cancelLabel?: string; // default "Cancel"
  variant?: "destructive" | "primary"; // default "destructive"
  busy: boolean;
  error?: string | null;
  backdropClassName?: string; // optional override (e.g., "z-[60]" for nested modals)
  onCancel: () => void;
  onConfirm: () => void;
}
```

- **Default `busyLabel`**: `"Deleting..."` when `variant === "destructive"`, `"Working..."` when `variant === "primary"`.
- **Confirm button colors**:
  - `"destructive"`: `bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50`
  - `"primary"`: `bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50`
- **Dismissal guard**: Cancel button, Confirm button, backdrop click, and `Escape` key handler are all disabled when `busy === true`.
- **Remove `DeleteConfirmModal.tsx`**: Delete `web/src/components/taxonomy/DeleteConfirmModal.tsx` and remove its export from `web/src/components/taxonomy/index.ts` rather than keeping a deprecated wrapper, since `TaxonomyPages.tsx` is its sole consumer.

**Alternative considered:** Leaving `DeleteConfirmModal` in `components/taxonomy/` and importing it across pages, or keeping a re-export shim. Rejected because it blurs module boundaries and leaves dead alias code in a tiny internal repo.

### 2. Call-Site Mapping Across All 10 Sites

| # | File | Trigger | Title | Description | `confirmLabel` | `busyLabel` | `variant` | On Error |
|---|---|---|---|---|---|---|---|---|
| 1 | `TaxonomyPages.tsx` (`CategoriesPage`) | Category row Delete | `Delete Category` | `Delete <name>? Any custom fields defined directly on this category will also be removed.` | `Delete Category` | `Deleting...` | `destructive` | Stay open; inline `error` |
| 2 | `TaxonomyPages.tsx` (`LocationsPage`) | Location row Delete | `Delete Location` | `Delete <name>? Locations referenced by products, items, or sub-locations cannot be deleted until cleared.` | `Delete Location` | `Deleting...` | `destructive` | Stay open; inline `error` |
| 3 | `TaxonomyPages.tsx` (`LocationDetailPage`) | Location detail Delete | `Delete Location` | `Delete <name>? Locations referenced by products, items, or sub-locations cannot be deleted until cleared.` | `Delete Location` | `Deleting...` | `destructive` | Stay open; inline `error` |
| 4 | `StoreLayoutsPage.tsx` | Store card Delete | `Delete Store` | `Delete <name>? Historical prices stay intact, and any client using it will fall back to All Stores without changing items in your list or cart.` | `Delete Store` | `Deleting...` | `destructive` | Stay open; inline `error` (replaces `pageError`) |
| 5 | `CategoryCustomFieldsModal.tsx` | Custom field Delete | `Delete Custom Field` | `Delete custom field "<name>"? This also deletes all stored values for this field.` | `Delete Field` | `Deleting...` | `destructive` | Stay open; inline `error` |
| 6 | `ProductDetailPage.tsx` | Header `Delete Product` | `Delete Product` | `Delete <product.name> and all its items?` | `Delete Product` | `Deleting...` | `destructive` | Stay open; inline `error` (adds missing `try/catch`) |
| 7 | `ProductDetailPage.tsx` | Single item `Delete Item` | `Delete Item` | `Delete this item?` | `Delete Item` | `Deleting...` | `destructive` | Stay open; inline `error` |
| 8 | `ProductDetailPage.tsx` | Bulk `Delete Item` | `Delete Items` (or `Delete Item` when count === 1) | `Delete N selected item(s)?` | `Delete Items` / `Delete Item` | `Deleting...` | `destructive` | Close after settle; keep failed IDs selected & show `errorMsg` |
| 9 | `ProductsPage.tsx` | Bulk `Delete Product` | `Delete Products` (or `Delete Product` when count === 1) | `Delete N selected product(s) and all its/their items?` | `Delete Products` / `Delete Product` | `Deleting...` | `destructive` | Close after settle; keep failed IDs selected & show `bulkError` |
| 10 | `ProductsPage.tsx` | Bulk `Consume All` | `Consume All Items` | `Consume all M item(s) for 1 selected product (<name>)?` or `Consume all M item(s) across N selected products?` | `Consume All` | `Consuming...` | `primary` | Close after settle; keep failed IDs selected, show `bulkError`, keep Undo toast for succeeded items |

**Single-target vs. bulk error semantics:**
- Single-target deletes (1–7) keep `ConfirmModal` open on failure so the user immediately sees the error inside the active dialog and can retry or cancel.
- Bulk actions (8–10) stay open and `busy` while `Promise.allSettled` runs, then close after settlement and preserve existing partial-failure selection retention and status/undo toast feedback.

**Alternative considered:** Closing bulk modals only on full success. Rejected because partial failures leave only failed IDs selected on the underlying page, and displaying the error/undo feedback together on the page matches existing spec scenarios.

### 3. Nested Modal Handling in `CategoryCustomFieldsModal.tsx`

`CategoryCustomFieldsModal` renders inside a `ModalBackdrop` (`z-50`) and registers a `document` `keydown` listener for `Escape`. To prevent backdrop bubbling and double-dismissal:
- Wrap `CategoryCustomFieldsModal`'s return JSX in a React Fragment (`<>...</>`) and render `<ConfirmModal ... />` as a **sibling after** the outer `<ModalBackdrop>`.
- Pass `backdropClassName="z-[60]"` (or rely on DOM order plus higher `z-index` for clarity) so `ConfirmModal` always paints cleanly above the outer dialog. Note: check `ModalBackdrop.tsx` — if `className` appends `z-[60]`, Tailwind resolves conflict by stylesheet order or we can add an optional `zIndex` / `modalClassName` or replace `z-50` cleanly in `ModalBackdrop.tsx`. Using a clean `zIndexClassName` prop on `ModalBackdrop` (default `"z-50"`) avoids fragile Tailwind class override ambiguity.
- Guard `CategoryCustomFieldsModal`'s `Escape` listener so it returns early when `deleteTarget !== null` (and include `deleteTarget` in the `useEffect` dependency array), ensuring `Escape` dismisses only `ConfirmModal`.

### 4. `ProductDetailPage.tsx` State Model

Replace inline `window.confirm()` calls with a compact discriminated state:
```ts
type ProductDetailConfirm =
  | { kind: "delete_product" }
  | { kind: "delete_item"; itemId: number }
  | { kind: "bulk_delete_items"; itemIds: number[] }
  | null;
```
Paired with `confirmBusy: boolean` and `confirmError: string | null`. Capturing `itemIds` when opening `bulk_delete_items` guarantees the count and target list remain stable while the dialog is open. Apply the same snapshot pattern in `ProductsPage.tsx` (`bulkConfirm: { kind: "delete" | "consume_all"; targetIds: number[]; totalUnits?: number; singleName?: string } | null`).

## Risks / Trade-offs

- **Nested modal `Escape` ordering** -> Guarding the outer `useEffect` listener on `deleteTarget !== null` guarantees `Escape` never closes both dialogs regardless of listener registration order. Add a dedicated Vitest test verifying `Escape` closes only `ConfirmModal` and leaves `CategoryCustomFieldsModal` open.
- **Tailwind `z-index` conflict on nested `ModalBackdrop`** -> Add an optional `zIndexClassName` prop (default `"z-50"`) to `ModalBackdrop` rather than appending `z-[60]` alongside `z-50` in the same `className` string.
- **Updating existing Vitest suites** -> `ProductDetailPage.test.tsx` and `ProductsPage.test.tsx` currently mock `window.confirm`. Tests must be updated to locate the `role="dialog"` `ConfirmModal` and click Cancel or the Confirm button (or press `Escape`).
