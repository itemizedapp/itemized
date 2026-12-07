# Tasks

## 1. Backend: Environment-Configured LLM, Key Protection, and Demo Rate Limiting

- [x] 1.1 Update `Server.llmConfig`, `handleAuthStatus`, `handleGetSettings` (redacting `llm_base_url` to `""` in demo mode), and `EnableDemoMode` (`DemoLLMLimiter` at 5 requests/minute per IP) in `internal/api/server.go`, and verify with `go test ./internal/api -run TestDemoMode`.
- [x] 1.2 Enforce `DemoLLMLimiter` (HTTP 429 on limit exceeded) in `handleUPCClassify` (`internal/api/workflows.go`), `handleReclassifySuggest` (`internal/api/catalog.go`), and `handleMatchReceipt` (`internal/api/receipt.go`), and allow `handleMatchReceipt` and `handleApplyReceipt` in demo mode when env-configured `ReceiptEnabled()` is true (returning HTTP 403 when unconfigured in demo mode); verify with `go test ./internal/api -run 'TestDemoMode|TestReceipt'`.
- [x] 1.3 Add cross-host HTTP redirect blocking (`CheckRedirect` rejecting redirects where `!strings.EqualFold(req.URL.Host, via[0].URL.Host)`) on the default HTTP client in `internal/llm/llm.go` (`NewClassifier` and `client`) and add a unit test in `internal/llm/llm_test.go` confirming auth headers (`Authorization`, `x-api-key`, `x-goog-api-key`) are never forwarded across hosts; verify with `go test ./internal/llm`.
- [x] 1.4 Expand `internal/api/demo_test.go` and `internal/api/receipt_test.go` to cover env-configured LLM in demo mode (`GET /api/auth/status`, SQLite `llm_*` rows ignored, `GET /api/settings` redaction of `llm_api_key` and `llm_base_url`, `PATCH /api/settings` immutability, `POST /api/upc/classify`, `POST /api/products/reclassify/suggest`, `POST /api/shopping/cart/match-receipt` + `POST /api/shopping/cart/apply-receipt`, sanitized upstream error responses, and 5/min per-IP `DemoLLMLimiter` independent of `DemoUPCLimiter`); verify with `go test ./internal/api`.

## 2. Frontend: Top-of-Window Demo Banner and Read-Only Env LLM Settings UI

- [x] 2.1 Restructure `web/src/components/Layout.tsx` into a vertical flex shell (`flex h-dvh flex-col overflow-hidden`) so `demo-banner` renders full-width at the very top of the window above the `itemized` logo (desktop sidebar and mobile slide-out drawer) and `<header>` on both desktop and mobile viewports, absorbs `env(safe-area-inset-top)` with an opaque surface (`bg-amber-50 dark:bg-amber-950`) and static `<header>` beneath it in demo mode, and preserves the existing fixed mobile header layout when `demoMode` is `false`. Update `web/src/components/Layout.test.tsx` to verify banner DOM placement above logo and header on desktop and mobile (including with the mobile drawer open) and non-demo preservation; verify with `cd web && npm test -- Layout`.
- [x] 2.2 Update `web/src/components/settings/AiClassificationPanel.tsx` and `web/src/pages/SettingsPage.tsx` so demo mode keeps all LLM inputs and Save button disabled/read-only, renders `"Configured via environment (read-only in demo mode)"`, `"Managed by environment"` Base URL placeholder, and `"Configured via environment"` / `"Not configured"` API key placeholders without ever populating a secret value when an env LLM is configured, and preserves `"Disabled in demo mode"` when unconfigured. Update `web/src/pages/SettingsPage.test.tsx` and verify with `cd web && npm test -- SettingsPage`.

## 3. Documentation and Help Bundle

- [x] 3.1 Update `docs/get-started/demo-mode.md`, `docs/self-hosting/configuration.md`, and `docs/api.md` to document top-of-window demo banner placement, optional environment-configured LLM activation in demo mode, API key protection, and the 5-requests-per-minute per-IP LLM rate limit, and regenerate `web/src/generated/help/index.ts` via `make docs-build`; verify with `make docs-check`.

## 4. Verification and Changelog

- [x] 4.1 Run full project verification: `go test ./...`, `go vet ./...`, `gopls check` on all Go files (`$(command -v gopls || echo "$(go env GOPATH)/bin/gopls") check ./...` or across modified packages), `cd web && npm test`, and `make docs-check`, confirming zero failures or diagnostics.
- [x] 4.2 Add changelog fragment `changelog.d/Changed/demo-mode-banner-and-env-llm.md` per `.agents/rules/changelog.md` (with an indented `Upgrade note:` explaining that setting `LLM_PROVIDER` with `LLM_MODEL` and/or `LLM_RECEIPT_MODEL` alongside `DEMO_MODE=true` enables read-only LLM features with a 5-requests-per-minute per-IP rate limit while unconfigured demo instances remain unchanged) and validate with `make release-check`.

## Workflow follow-up

- After implementation and verification pass, run `openspec archive demo-mode-banner-and-env-llm` and verify with `make check`.
