# Tasks

## 1. Mobile Items in Stock Card Layout

- [x] 1.1 Update the mobile `Items in Stock` cards (`md:hidden`) in `web/src/pages/ProductDetailPage.tsx` to move the padded selection checkbox (`-m-2 p-2`, `h-5 w-5`) to the top-right of the card header row (`flex items-start justify-between gap-2`), remove the outer left-column checkbox gutter so purchase summary, notes, and item custom fields span full card width, keep checkbox-only selection, move status badges into the bottom-left footer row (`Due YYYY-MM-DD` neutral pill or `Overdue YYYY-MM-DD` rose pill when `due_on_date` is set, omitted with no `—` placeholder when unset, plus existing amber `Opened YYYY-MM-DD` pill when `opened_on_date` is set), and right-align `Consume` + `...` `ActionMenu` with `ml-auto` in a `flex-wrap` footer while leaving the desktop table (`hidden md:block`) unchanged. Verify by inspecting the mobile and desktop branches in `ProductDetailPage.tsx` and checking `npm --prefix web run typecheck` (or `npx tsc --noEmit` inside `web/`).
- [x] 1.2 Update and extend `web/src/pages/ProductDetailPage.test.tsx` for the new mobile card layout: assert the checkbox resides in the top-right header row alongside item identity/location (not a left gutter around purchase/notes), verify `Due YYYY-MM-DD` and `Overdue YYYY-MM-DD` labeled pills appear in the footer alongside `Opened YYYY-MM-DD` when opened, verify neither a due badge nor `—` renders on mobile when `due_on_date` is `null` while the desktop table still renders `—`, verify `Consume` and `...` remain right-aligned (`ml-auto`), and confirm selection highlight and bulk dock behavior remain intact. Verify by running `npm --prefix web test -- --run src/pages/ProductDetailPage.test.tsx`.

## 2. Verification and Build

- [x] 2.1 Run full verification and builds: `npm --prefix web test -- --run`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (without regenerating screenshots), and `make build` (rebuilding `web/dist` and `./itemized`). Verify all commands exit with status 0 and no diagnostics remain.

## 3. Changelog

- [x] 3.1 Add a changelog fragment at `changelog.d/Changed/align-product-detail-mobile-checkbox.md` following `.agents/rules/changelog.md` describing the top-right mobile checkbox placement and labeled bottom-left due/overdue badges on `/products/:id` `Items in Stock` cards, and verify fragment formatting with `make release-check`.
