# Design

## Context

See `proposal.md` for motivation. Currently, `ProductsBulkBar` (`web/src/components/ProductsBulkBar.tsx`) renders a horizontal divider (`my-1 border-t border-slate-200 dark:border-slate-800`) followed by a destructive rose `Delete Product` button with a `Trash2` icon in both its desktop popover (`bulk-more-menu`) and mobile upward sheet (`bulk-mobile-sheet`), backed by `ProductsPage.handleBulkDelete` (`web/src/pages/ProductsPage.tsx`) using `window.confirm` and `Promise.allSettled` over `DELETE /api/products/${id}`.

`ItemsBulkBar` (`web/src/components/ItemsBulkBar.tsx`) and `ProductDetailPage` (`web/src/pages/ProductDetailPage.tsx`) already mirror `ProductsBulkBar`'s layout, desktop floating bar, and mobile bottom dock takeover, but lack a bulk delete option. Meanwhile, the backend already exposes `DELETE /api/items/{id}` (`handleDeleteItem` in `internal/api/items.go`) with SQLite `ON DELETE CASCADE` on `shopping_items` and `inventory_audit_items`.

## Goals / Non-Goals

**Goals:**
- Achieve exact visual parity with `ProductsBulkBar`'s divider and rose `Delete Product` item in both desktop (`>= 1024px`) and mobile (`< 1024px`) `More` overflows.
- Present a confirmation prompt in the same `window.confirm` style as `Delete Product`.
- Handle partial failures safely (preserving failed item IDs in selection, refreshing product data, and surfacing floating error/status toasts) without backend API or schema changes.

**Non-Goals:**
- Adding per-item row or card delete buttons.
- Adding soft-delete or an Undo toast for permanent item deletion.
- Building a custom React confirmation modal (explicitly matching `Delete Product`'s `window.confirm` style).
- Adding a `"delete"` action to `POST /api/items/bulk`.

## Decisions

### 1. API Strategy — Reuse `DELETE /api/items/{id}` via `Promise.allSettled`
- **Decision**: Issue `apiFetch(\`/api/items/${itemId}\`, { method: "DELETE" })` for each selected item using `Promise.allSettled`.
- **Rationale**: Mirrors `ProductsPage.handleBulkDelete` (`DELETE /api/products/{id}`) and `ProductDetailPage.handleUndoConsume`. `handleDeleteItem` already performs item deletion, triggers cascading deletes, and calls `publishInventoryChanged()`. `Promise.allSettled` identifies exact `failedIds` so only failed selections remain checked and an explicit error toast (`Failed to delete X of Y item(s).`) can be displayed.
- **Alternative considered**: Extending `POST /api/items/bulk` with `action: "delete"`. Rejected because `handleBulkItems` currently ignores per-item errors instead of reporting partial failures, and `DELETE /api/items/{id}` already exists with zero backend risk.

### 2. `ItemsBulkBar` Visual & Prop Design
- **Decision**:
  - Extend `ItemBulkBusyAction` to `"consume" | "open" | "print_label" | "edit" | "delete" | null`.
  - Add `onDelete: () => void` to `ItemsBulkBarProps`, and import `Trash2` from `lucide-react`.
  - In desktop `items-bulk-more-menu`, render `<div className="my-1 border-t border-slate-200 dark:border-slate-800" />` after the secondary actions (`Mark Spoiled`, optional `Open`, optional `Reprint Labels`), followed by a `role="menuitem"` button matching `ProductsBulkBar`: `flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15`, `<Trash2 className="h-3.5 w-3.5" />`, and `<span>{busyAction === "delete" ? "Deleting..." : "Delete Item"}</span>`. Clicking closes the popover (`setDesktopMoreOpen(false)`) and invokes `onDelete()`.
  - In mobile `items-bulk-mobile-sheet`, render `<div className="my-1 border-t border-slate-200 dark:border-slate-800" />` after the secondary actions, followed by a button matching `ProductsBulkBar`: `flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/15`, `<Trash2 className="h-4 w-4" />`, and `<span>{busyAction === "delete" ? "Deleting..." : "Delete Item"}</span>`. Clicking closes the sheet (`setMobileSheetOpen(false)`) and invokes `onDelete()`.
- **Rationale**: Keeps the singular `"Delete Item"` label consistent with `"Delete Product"` in `ProductsBulkBar.tsx` and the requested UI copy, regardless of selection count.

### 3. Confirmation & Feedback in `ProductDetailPage`
- **Decision**: Implement `handleBulkDelete` in `ProductDetailPage.tsx`:
  - Snapshot `idsToDelete = [...activeSelectedIds]` and return early if `count === 0` or `bulkBusyAction !== null`.
  - Prompt `window.confirm(\`Delete ${count} selected item${count === 1 ? "" : "s"}?\`)` — directly matching `ProductsPage`'s `Delete ${count} selected product${count === 1 ? "" : "s"} and all ${count === 1 ? "its" : "their"} items?` wording and native confirmation style.
  - On confirm: set `bulkBusyAction("delete")`, clear `errorMsg`, run `Promise.allSettled` of `DELETE /api/items/${itemId}`, update `setSelectedIds(failedIds)`, and call `refresh()` (`invalidateInventoryQueries(qc)`).
  - If `failedIds.length > 0`, call `setErrorMsg(\`Failed to delete ${failedIds.length} of ${idsToDelete.length} item(s).\`)`; otherwise call `showStatusToast(count === 1 ? "Deleted 1 item." : \`Deleted ${count} items.\`)`. Reset `bulkBusyAction(null)` in `finally`.
- **Rationale**: Matches `ProductsPage` confirmation and partial-failure semantics while using `ProductDetailPage`'s floating status/error toasts.

## Risks / Trade-offs

- **Accidental permanent deletion**: Mitigated by placing `Delete Item` inside the `More` overflow below a visual divider in rose destructive styling and gating execution behind `window.confirm`.
- **Multiple HTTP requests for large selections**: `Promise.allSettled` sends one `DELETE /api/items/:id` per selected item. Same trade-off already accepted by `ProductsPage` bulk delete and `ProductDetailPage` bulk consume undo; selections on a single product detail page are typically small.
