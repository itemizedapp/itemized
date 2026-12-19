# Tasks

## 1. Product Detail Metadata Card Layout

- [x] 1.1 Move populated `product`-scoped custom fields inside the Metadata Summary card in `web/src/pages/ProductDetailPage.tsx` below a hairline `border-t` divider, sharing the top row's responsive `gridCols` and label-over-value typography (`text-xs` label over `text-sm font-semibold break-words` value, preserving `SensitiveValueDisplay` and `data-testid="product-custom-fields"`), omitting the divider/row when empty.
- [x] 1.2 Add/update Vitest component tests in `web/src/pages/ProductDetailPage.test.tsx` verifying that populated product custom fields render inside the Metadata Summary card, sensitive product custom fields render masked with Reveal/Hide inside the tile, and unset custom fields omit the divider/row (`cd web && npm test`).

## 2. Verification & Changelog

- [x] 2.1 Add changelog fragment `changelog.d/Changed/product-custom-fields-layout.md` following `.agents/rules/changelog.md` and validate with `make release-check`.
- [x] 2.2 Run full verification suite: `go test ./...`, `go vet ./...`, `gopls check` on Go files, `cd web && npm test`, `make docs-build`, `make build`, and `make docs-check` (without running `make docs-screenshots`).
