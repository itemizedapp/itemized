# Tasks

## 1. Quick Search Modal Single-X Control

- [x] 1.1 Update `QuickSearchContent` (`mode === "modal"`) in `web/src/components/QuickSearch.tsx` to replace the dual inline clear `X` and trailing close `X` buttons with a single trailing `X` button in the fixed header slot: when `query.length > 0`, set `aria-label` and `title` to `t("quickSearch.clearSearch")` and clear `query` while refocusing `inputRef`; when `query.length === 0` and `onClose` is provided, set `aria-label` and `title` to `t("quickSearch.closeQuickSearch")` and call `onClose`. Keep the same button classes across both states so the target does not shift, adjust the modal input padding to remove the unused `pr-8` reservation, and leave `mode === "page"`, `Escape`, and backdrop dismissal unchanged. Verify TypeScript compiles with `cd web && npx tsc --noEmit`.
- [x] 1.2 Add unit tests in `web/src/components/QuickSearch.test.tsx` verifying: (a) empty modal renders a single header `X` button (`Close Quick Search`) that calls `onClose`; (b) non-empty input (including whitespace-only input) renders a single header `X` button (`Clear search`, with no `Close Quick Search` button present) that clears the input, keeps the modal open, and refocuses the input; (c) clicking the `X` button again once empty calls `onClose`; (d) `Escape` still dismisses the modal immediately when text is entered. Verify with `cd web && npx vitest run src/components/QuickSearch.test.tsx src/components/Layout.test.tsx src/pages/SearchPage.test.tsx`.

## 2. Full Verification

- [x] 2.1 Run full verification: `cd web && npx tsc --noEmit && npx vitest run`, `go test ./...`, `go vet ./...`, `gopls check` on Go files (resolving `gopls` from `PATH` or `$(go env GOPATH)/bin/gopls`), `make docs-build` (without regenerating screenshots), `make docs-check`, and `make build`. Confirm all checks and builds pass cleanly.

## 3. Changelog

- [x] 3.1 Add a user-facing changelog fragment at `changelog.d/Fixed/fix-quick-search-double-x.md` following `.agents/rules/changelog.md` (no `Upgrade note:` needed since there are no schema migrations, env vars, or operator steps), and verify with `make release-check`.
