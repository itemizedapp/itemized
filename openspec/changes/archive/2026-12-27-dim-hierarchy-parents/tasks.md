# Tasks

## 1. Shared Component Extraction and Products List

- [x] 1.1 Create `web/src/components/HierarchyPath.tsx` exporting `splitHierarchyPath` and an inheriting `HierarchyPath` component (`dimParents`, `parentClassName`, `leafClassName`, defaulting to `opacity-60` relative parent dimming and no forced leaf color), add unit tests in `web/src/components/HierarchyPath.test.tsx` covering single-level names, multi-level paths, `dimParents={false}`, custom classes, and full `textContent` preservation, and verify `npm --prefix web test -- HierarchyPath.test.tsx` passes.
- [x] 1.2 Update `web/src/components/LocationBreakdown.tsx` to re-export `HierarchyPath`, `LocationPath`, and `splitLocationHierarchy` from `HierarchyPath.tsx` and remove hardcoded leaf/parent color overrides inside `LocationBreakdownList`; update `web/src/pages/ProductsPage.tsx` so desktop table `Location` cells keep `text-slate-700 dark:text-slate-300` while mobile card metadata retains `text-slate-600 dark:text-slate-400`, and verify `npm --prefix web test -- ProductsPage.test.tsx` passes.

## 2. Quick Search and Hierarchical Dropdown

- [x] 2.1 Update `web/src/components/QuickSearch.tsx` so category names and single/fallback location lines render through `<HierarchyPath>` (matching the inline `<LocationBreakdownList>` on multi-location rows) while preserving truncation and `textContent`; add assertions in `web/src/components/QuickSearch.test.tsx` and verify `npm --prefix web test -- QuickSearch.test.tsx` passes.
- [x] 2.2 Update `web/src/components/HierarchySelect.tsx` to wrap the selected trigger value, cross-hierarchy search results (both unselected and indigo-selected rows), and drilled-in parent breadcrumb header in `<HierarchyPath>`; add assertions in `web/src/components/HierarchySelect.test.tsx` covering trigger, unselected/selected search results, drilled-in header, and top-level nodes without `" > "`, and verify `npm --prefix web test -- HierarchySelect.test.tsx` passes.

## 3. Product Detail, Shopping Mode, Scanner, Store Layout, and Categories

- [x] 3.1 Update `web/src/pages/ProductDetailPage.tsx` to render header `product.category_name`, mobile item `it.location_name`, desktop item `it.location_name`, and recently consumed `it.location_name` with `<HierarchyPath>`; add targeted assertions in `web/src/pages/ProductDetailPage.test.tsx` and verify `npm --prefix web test -- ProductDetailPage.test.tsx` passes.
- [x] 3.2 Update `web/src/pages/ShoppingPage.tsx` to render List category section headers (`group.category_name`), List and In Cart `item.default_location_name`, Hidden/dismissed `d.category_name`, and Put Away `locLabel` (single items, collapsed uniform-location groups, and expanded group item rows) with `<HierarchyPath>`; add targeted assertions in `web/src/pages/ShoppingPage.test.tsx` and verify `npm --prefix web test -- ShoppingPage.test.tsx` passes.
- [x] 3.3 Update `web/src/components/ScannerDrawer.tsx` to render purchase/action search hit categories (`p.category_name`), staged transfer item locations (`it.location_name`), and action candidate item locations (`it.location_name`) with `<HierarchyPath>`, and verify `npm --prefix web test -- Scanner.test.tsx` passes.
- [x] 3.4 Update `web/src/components/shopping/StoreLayoutEditorModal.tsx` to render `row.hierarchyName` with `<HierarchyPath name={row.hierarchyName} dimParents={!effectivelyExcluded} />` and update `web/src/pages/TaxonomyPages.tsx` (`CategoriesPage`) to render the default location badge (`c.default_location_name`) with `<HierarchyPath>`; add assertions covering active vs. excluded rows and default location badges (in `web/src/pages/StoreLayoutsPage.test.tsx` and `web/src/pages/TaxonomyPages.test.tsx`) and verify both test files pass.

## 4. Verification and Changelog

- [x] 4.1 Run `npm --prefix web test`, `go test ./...`, `go vet ./...`, `gopls check` on Go files, `make docs-build` (rebuilding generated docs, in-app help, and `README.md` without regenerating screenshots), `make docs-check`, and `make build` (rebuilding `web/dist` and the `itemized` binary), fixing any errors reported.
- [x] 4.2 Add a changelog fragment at `changelog.d/Changed/dim-hierarchy-parents.md` following `.agents/rules/changelog.md` summarizing the dimmed parent prefix styling across high-impact views.
