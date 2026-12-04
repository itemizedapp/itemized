# Tasks

## 1. Frontend Implementation & Tests

- [x] 1.1 Update `web/src/pages/ProductsPage.tsx` (`products-mobile-status-tabs`) to wrap the mobile-only status tablist in `@container lg:hidden`, replace `grid-cols-4` with proportional `flex` (`flex-auto`, `whitespace-nowrap`, `h-9`, no `truncate` on tab labels), and render responsive `@[420px]` amber/rose indicator dots (`data-testid="status-pill-dot-due_soon"` and `status-pill-dot-overdue`, `aria-hidden="true"`, with `sr-only @[420px]:hidden` count text and `title` on the tab button) upgrading to numeric count pills (`status-pill-count-due_soon`, `status-pill-count-overdue`) when `count > 0` (omitting both when `count === 0`), and verify TypeScript compilation with `npm --prefix web run build`.
- [x] 1.2 Update and add unit tests in `web/src/pages/ProductsPage.test.tsx` verifying proportional flex layout (no `grid-cols-4` or `truncate`), `h-9` tab height, responsive indicator dots and numeric count pills (`@[420px]:hidden` / `@[420px]:inline-flex`) plus accessible count text when counts `> 0`, omission of dots and count pills when counts are `0`, and active filter preservation on tab switch, and verify with `npm --prefix web test -- --run src/pages/ProductsPage.test.tsx`.

## 2. Verification & Changelog

- [x] 2.1 Run the full frontend test suite and production build (`npm --prefix web test` and `npm --prefix web run build`) and confirm all tests and checks pass.
- [x] 2.2 Run `go test ./...`, `go vet ./...`, and `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`) and confirm zero errors or diagnostics.
- [x] 2.3 Add a changelog fragment at `changelog.d/Fixed/mobile-status-tabs-responsive-dots.md` following `.agents/rules/changelog.md` and validate formatting with `make release-check`.
