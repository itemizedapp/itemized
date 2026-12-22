# Tasks

## 1. Shared Taxonomy Modals & Tree Filter Helper

- [x] 1.1 Inspect `web/src/components/HierarchySelect.tsx` portal rendering (`hierarchy-portal-menu`) and ensure its z-index renders cleanly above `ModalBackdrop` (`z-50`) when opened inside a modal dialog; adjust if needed and verify with `cd web && npm test -- HierarchySelect`.
- [x] 1.2 Create shared taxonomy modal and helper components under `web/src/components/taxonomy/` (`CategoryModal`, `LocationModal`, `CategoryCustomFieldsModal`, `DeleteConfirmModal`, and `filterHierarchyItems`), ensuring every modal uses `ModalBackdrop` (bottom sheet on mobile, centered card on desktop), stops `Escape` propagation (`e.stopPropagation()`) so `Layout`'s global shortcut does not fire, surfaces API errors inline via `role="alert"`, excludes self/descendants from `HierarchySelect` on edit, and supports `Save & Add Another` in create mode (retaining parent and, for locations, `is_freezer`, clearing and refocusing Name, and showing a brief added confirmation). Verify the module compiles cleanly with `cd web && npx tsc --noEmit`.

## 2. Categories Page Refresh

- [x] 2.1 Refactor `CategoriesPage` in `web/src/pages/TaxonomyPages.tsx` to use the `max-w-4xl` layout with a top toolbar (`Filter categories...` search input using `filterHierarchyItems` with clear button + empty-filter state, and primary solid-indigo `+ New Category` button), dashed empty state offering both `+ New Category` and `Load Starter Categories`, row actions (`+` quiet add-child opening `CategoryModal` with parent pre-selected and `ActionMenu` for `Edit`, `Custom Fields` opening `CategoryCustomFieldsModal` with `SlidersHorizontal` icon, removing the inline `Fields` button | destructive `Delete`), and `DeleteConfirmModal` surfacing `409 Conflict` / API errors. Verify by running the updated Categories tests in `web/src/pages/TaxonomyPages.test.tsx` (`cd web && npm test -- TaxonomyPages`).
- [x] 2.2 Update and expand `CategoriesPage` tests in `web/src/pages/TaxonomyPages.test.tsx` to cover modal create + `Save & Add Another`, 1-tap row `+` add-child, ancestor-preserving filtering + empty-filter reset, modal edit (circular-parent exclusion, cancel, `Escape`, validation error), opening `Custom Fields` via the row `ActionMenu` (confirming no inline `Fields` button is rendered) and managing fields inside the modal (inherited read-only fields, add text/image field, reorder, edit, delete with confirmation, close), and delete confirmation + `409` error display; verify with `cd web && npm test -- TaxonomyPages`.

## 3. Locations Page Refresh

- [x] 3.1 Refactor `LocationsPage` in `web/src/pages/TaxonomyPages.tsx` to use the `max-w-4xl` layout with a top toolbar (`Filter locations...` search input using `filterHierarchyItems` with clear button + empty-filter state, and primary solid-indigo `+ New Location` button), preserve the overdue-audit callout and freshness badges, use a dashed empty state offering both `+ New Location` and `Load Starter Locations`, render row actions (`+` quiet add-child pre-selecting parent and pre-checking `Freezer` when the parent has `is_freezer: true`, `Audit` when `item_count > 0`, and `ActionMenu` for `Edit`, `Print Label` when `printersEnabled` | destructive `Delete`), and use `DeleteConfirmModal` surfacing `409 Conflict` / API errors. Verify with `cd web && npm test -- TaxonomyPages`.
- [x] 3.2 Update and expand `LocationsPage` tests in `web/src/pages/TaxonomyPages.test.tsx` to cover modal create + `Save & Add Another` (retaining parent and freezer toggle), 1-tap row `+` add-child including freezer pre-check under a freezer parent, ancestor-preserving filtering, modal edit (circular-parent exclusion, cancel, error), `Audit` launch, `Print Label` gating, and delete confirmation + `409` error display; verify with `cd web && npm test -- TaxonomyPages`.

## 4. Location Detail Page Refresh

- [x] 4.1 Refactor `LocationDetailPage` in `web/src/pages/TaxonomyPages.tsx` to mirror `ProductDetailPage`: add an `<ArrowLeft>` back link to `/locations`, display the location short `name` with parent path breadcrumb subtitle (plus freezer indicator and audit freshness/overdue badges), render primary solid-indigo `Audit`, neutral secondary `Edit` (opening `LocationModal` in edit mode), and shared `[...]` `ActionMenu` (`Add Sub-location`, `Print Label` when `printersEnabled` | destructive rose `Delete Location` via `DeleteConfirmModal` redirecting to `/locations` on success), and add a `Sub-locations` card listing direct child locations (sorted by name, links to `/locations/:childId`, freezer icon, item count) with an `+ Add Sub-location` button above `Items Stored Here`. Preserve named item display and scroll restoration. Verify with `cd web && npm test -- TaxonomyPages`.
- [x] 4.2 Update and expand `LocationDetailPage` tests in `web/src/pages/TaxonomyPages.test.tsx` to cover the back link to `/locations`, parent breadcrumb subtitle, `Edit` modal flow, `ActionMenu` (`Add Sub-location`, `Print Label` gated on `printers_enabled`, `Delete Location` confirmation + redirect + `409` error handling), and `Sub-locations` card links and `+ Add Sub-location` action (including freezer pre-check); verify with `cd web && npm test -- TaxonomyPages`.

## 5. Verification

- [x] 5.1 Run full frontend and backend verification: `cd web && npm test && npm run build`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), and `make build` (rebuilding `web/dist` and the `./itemized` binary), confirming all checks pass cleanly.

## 6. Changelog

- [x] 6.1 Add a changelog fragment at `changelog.d/Changed/align-taxonomy-pages-ux.md` following `.agents/rules/changelog.md` summarizing the aligned modal-based taxonomy UX, 1-tap add-child with `Save & Add Another`, tree filtering, custom fields modal, delete confirmation with error surfacing, and refreshed Location Detail view, and verify with `make release-check`.

## Workflow follow-up

- Review and archive `align-taxonomy-pages-ux` after implementation and verification complete.
