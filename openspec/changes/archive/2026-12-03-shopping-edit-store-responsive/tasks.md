# Tasks

## 1. Store Bar Icon & Responsive Layout

- [x] 1.1 Update `web/src/pages/ShoppingPage.tsx` to remove the unused `Settings2` import, change the `Edit Store` button icon to `<Pencil className="h-4 w-4 sm:h-3.5 sm:w-3.5" />` with `aria-label="Edit Store"`, `title="Edit Store"`, and `<span className="hidden sm:inline">Edit Store</span>`, update the store-bar inner row to `flex w-full items-center gap-2` (removing `flex-wrap`), add `min-w-0 flex-1 truncate sm:flex-initial` to the store `<select>`, and keep `Edit Store` (`shrink-0`, `px-2 sm:px-2.5`) and `New Store` (`shrink-0 whitespace-nowrap`) non-wrapping; verify TypeScript compilation passes with `npm --prefix web run build`.
- [x] 1.2 Add unit tests in `web/src/pages/ShoppingPage.test.tsx` verifying that when a Store Layout is selected: (a) `Edit Store` renders a `Pencil` SVG (no `Settings2`), carries `aria-label="Edit Store"` and `title="Edit Store"`, wraps `"Edit Store"` in `hidden sm:inline`, and uses `shrink-0`; (b) `New Store` stays visibly spelled out with `shrink-0` and `whitespace-nowrap` (no `hidden` wrapper); (c) the store-bar controls row is non-wrapping (`flex w-full items-center gap-2`, without `flex-wrap`) and the store `<select>` uses `min-w-0 flex-1` and `sm:flex-initial`. Verify with `npm --prefix web test -- --run src/pages/ShoppingPage.test.tsx`.

## 2. Full Verification

- [x] 2.1 Run the full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and confirm all tests and type/bundle checks pass.
- [x] 2.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero errors or diagnostics.

## 3. Changelog

- [x] 3.1 Add a changelog fragment at `changelog.d/Changed/shopping-edit-store-responsive.md` following `.agents/rules/changelog.md` summarizing the `Pencil` icon on `Edit Store` and responsive icon-only collapse keeping `New Store` spelled out on one line, and validate formatting with `make release-check`.
