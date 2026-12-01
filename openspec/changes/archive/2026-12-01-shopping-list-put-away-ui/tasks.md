# Tasks

## 1. API types and due-date helpers

- [x] 1.1 Add `ShoppingListItem`, `ShoppingListResponse`, `ShoppingListMutationResponse`, `ShoppingListAddResponse`, `ShoppingListDeleteResponse`, and `ShoppingListPutAwayResponse` to `web/src/api.ts`, and add `["shopping-list"]` invalidation to `invalidateInventoryQueries`; verify with `cd web && npm run build`.
- [x] 1.2 Create `web/src/utils/dueDate.ts` with `addDaysISO`, `todayISO`, and `computeDefaultDueISO` copied unchanged from `ShoppingPurchaseModal.tsx`, then import them there; verify Shopping Mode behavior is untouched with `cd web && npx vitest run src/pages/ShoppingPage.test.tsx`.
- [x] 1.3 Add `web/src/utils/dueDate.test.ts` covering freezer precedence, calculated-days precedence, default days, no-days empty result, and same-day/zero-day cases; verify with `cd web && npx vitest run src/utils/dueDate.test.ts`.

## 2. Shopping List data and active list

- [x] 2.1 Add the `["shopping-list"]` query with `enabled: status === "shopping_list"` and disable the `/api/products` query for that status; add the client-side filter/sort helper using `q`, category/location descendants, and all six sort keys; verify with a `ProductsPage` test asserting `/api/shopping-list` is requested and `/api/products?status=shopping_list` is not.
- [x] 2.2 Render the active list from unchecked items, keep the `products-table` / `products-card-list` test IDs, hide onboarding, bulk controls, select-all, merge, reclassify, and bulk delete, and implement the three ordered empty states; verify with tests for empty list, non-matching filter, and "Nothing left to buy" plus the pending section.
- [x] 2.3 Add check-off (`PUT {checked:true}`), uncheck (`PUT {checked:false}`), pending-only "No longer needed" notice, inline errors, and manual non-low-stock Remove (`DELETE`) with still-on-list notice; verify check-off/uncheck, Remove visibility, and no-store-layout tests in `ProductsPage.test.tsx`.
- [x] 2.4 Add the full `SHOPPING_LIST_ITEMS` fixture and migrate the existing Shopping List tests at the scroll/Start-Shopping cases to mock `/api/shopping-list`; verify the scroll/filter/sort test still navigates and restores scroll and Start/Resume Shopping still pass.

## 3. Ready to put away queue

- [x] 3.1 Add `web/src/components/shopping/ShoppingListPendingSection.tsx` showing product link, pending quantity/date, "still need N", quantity editor, Undo, and Put away; verify it renders only when pending items exist and stacks controls on mobile.
- [x] 3.2 Wire the pending quantity editor to `PUT {checked:true, quantity:n}` on explicit save and Undo to `{checked:false}`; verify with a `ProductsPage` test that saving sends the corrected quantity and Undo returns a manual/low-stock item.

## 4. Put-Away dialog and result handling

- [x] 4.1 Add `web/src/components/shopping/ShoppingPutAwayModal.tsx` with the locked defaults, `HierarchySelect` location creation, freezer-aware due-date recomputation until edited, notes, and label mode; verify defaults and payload fields with `ShoppingPutAwayModal.test.tsx`.
- [x] 4.2 Keep `label_print_mode` initialized from the item and always send it while hiding the label select when printers are disabled; verify the printers-disabled parity test asserts the select is absent and the payload still contains the item's mode.
- [x] 4.3 Handle `ApiError` 409 through `onConflict`, other errors inline with `role="alert"`, and add accessibility (dialog role, modal, labelled heading, Escape/backdrop close, initial focus); verify with the 409 callback test and an inline-error test.
- [x] 4.4 Wire page-level `onSaved` to close, invalidate, show `print_warnings`, call `openPDFForPrint` for every `pdf_urls` entry regardless of `printersEnabled`, and report remaining pending quantity; verify PDF/warning assertions in `ProductsPage.test.tsx` and the 409 refresh/notice test.

## 5. Docs and screenshot

- [x] 5.1 Rewrite `docs/use/shopping-list.md` under 600 words with the new screenshot alt text and sections for checking off, putting away, Shopping Mode vs Shopping List, and removing items; keep `screens: []` and verify with `make docs-check`.
- [x] 5.2 Update `web/scripts/docs/screenshots.ts` to stage/uncheck the demo item with `page.request` inside a `try / finally`; verify with `make docs-screenshots` that `docs/assets/shopping-list.png` shows a checked-off item and `make docs-check` passes.

## 6. Integration verification and changelog

- [x] 6.1 Run `cd web && npm test` and `cd web && npm run build`; all frontend tests, `tsc --noEmit`, and Vite build must pass.
- [x] 6.2 Run `make check`; docs check, release check, Go tests, and Go vet must pass. No Go files are expected to change, but run `gopls check` on any Go file touched.
- [x] 6.3 Add `changelog.d/Added/shopping-list-put-away-ui.md` with the user-facing entry from the proposal; verify with `make release-check`.

## Workflow follow-up

- Archive the change after review and after the screenshot and changelog fragment are committed.
