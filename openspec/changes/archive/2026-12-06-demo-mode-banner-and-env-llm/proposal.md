# Proposal

## Why

1. In demo mode, the reset-countdown banner currently renders inside the main content column below `<header>`, so it sits beside the desktop sidebar (`itemized` logo) and beneath the fixed mobile header instead of framing the entire application at the very top of the window.
2. Demo mode currently hardcodes all LLM configuration to empty and disables LLM endpoints (`llm_enabled: false`, `receipt_scan_enabled: false`), preventing public demo operators (such as `demo.itemizedapp.com`) from showcasing AI UPC classification, bulk product reclassification, and receipt price matching using server-side environment variables while keeping their API key strictly non-extractable.

## What Changes

- **Top-of-window Demo Banner (`web/src/components/Layout.tsx`)**:
  - Restructure the outer application shell into a vertical flex column (`flex h-dvh flex-col overflow-hidden`) with the `demo-banner` rendered first across the full viewport width—above both the `itemized` brand logo (in the desktop sidebar and mobile slide-out drawer) and the top `<header>` on both desktop and mobile viewports.
  - On mobile (`< 1024px`) in demo mode, let the demo banner absorb `env(safe-area-inset-top)` with an opaque surface, position `<header>` statically beneath the banner so multi-line banner wrapping never overlaps or leaves gaps, keep the sidebar logo bar height at `h-16`, and anchor the mobile slide-out drawer inside the shell below the banner so the banner remains above the `itemized` logo even when the drawer is open.
  - Preserve the existing non-demo layout (`fixed inset-x-0 top-0 z-30` mobile header with `pt-[env(safe-area-inset-top)]` and matching main column top offset) unchanged when `demoMode` is `false`.
- **Environment-Configured Read-Only LLM in Demo Mode (`internal/api/`, `internal/llm/`, `web/src/components/settings/`)**:
  - Update `Server.llmConfig` so that in demo mode it reads LLM configuration exclusively from environment variables (`LLM_PROVIDER`, `LLM_MODEL`, `LLM_RECEIPT_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`) and ignores the SQLite `settings` table.
  - Update `GET /api/auth/status` in demo mode to report `llm_enabled: llmCfg.Enabled()` and `receipt_scan_enabled: llmCfg.ReceiptEnabled()` rather than hardcoded `false`.
  - Allow `POST /api/upc/classify`, `POST /api/products/reclassify/suggest`, `POST /api/shopping/cart/match-receipt`, and `POST /api/shopping/cart/apply-receipt` to run in demo mode when the corresponding env-configured LLM feature is enabled (preserving HTTP 403 on receipt endpoints when receipt matching is unconfigured in demo mode, and `enabled: false` / HTTP 400 on classification endpoints when unconfigured).
  - Enforce a per-IP demo rate limit (`DemoLLMLimiter`: 5 requests/minute per client IP, independent of `DemoUPCLimiter`) across `POST /api/upc/classify`, `POST /api/products/reclassify/suggest`, and `POST /api/shopping/cart/match-receipt`, returning HTTP 429 when exceeded.
  - Guarantee API key non-extractability across UI and API:
    - `GET /api/settings` never returns `llm_api_key` (only boolean `llm_has_api_key`) and redacts `llm_base_url` to `""` in demo mode so internal hostnames or URL-embedded credentials cannot be read.
    - `PATCH /api/settings` continues to ignore all `llm_*` fields in demo mode (blocking SSRF/key exfiltration via overriding `llm_base_url`).
    - `internal/llm` blocks cross-host HTTP redirects on its default `HTTPClient` so `Authorization`, `x-api-key`, and `x-goog-api-key` headers cannot be forwarded to another host on redirect.
    - API keys are sent strictly in HTTP request headers (never query params or prompts), and error responses remain sanitized static messages (`"classification unavailable"`, `"receipt matching failed"`).
  - Update `AiClassificationPanel.tsx` and `SettingsPage.tsx` so demo mode keeps all LLM inputs and Save button disabled/read-only, never populates any API key value, displays `"Configured via environment (read-only in demo mode)"` and `"Configured via environment"` / `"Managed by environment"` placeholders when an env LLM is configured, and continues showing `"Disabled in demo mode"` when unconfigured.
- **Documentation & Release Metadata**:
  - Update `docs/get-started/demo-mode.md`, `docs/self-hosting/configuration.md`, and `docs/api.md`, regenerate `web/src/generated/help/index.ts`, and add `changelog.d/Changed/demo-mode-banner-and-env-llm.md`.

## Capabilities

### New Capabilities

<!-- None -->

### Modified Capabilities

- `demo-mode`: Reposition the demo banner to the very top of the window above both the `itemized` logo and header on desktop and mobile, and allow read-only environment-configured LLM (`LLM_*` env vars) with API key protection and per-IP demo rate limiting.
- `upc-and-classification`: Allow opt-in LLM product classification and receipt matching model configuration to be active in Demo Mode when configured strictly via `LLM_*` environment variables.
- `receipt-price-scanning`: Allow receipt matching and application in Demo Mode when configured strictly via `LLM_PROVIDER` and `LLM_RECEIPT_MODEL` environment variables, while rejecting with HTTP 403 when unconfigured in Demo Mode.

## Impact

- **Backend**: `internal/api/server.go`, `internal/api/workflows.go`, `internal/api/catalog.go`, `internal/api/receipt.go`, `internal/llm/llm.go`, `internal/api/demo_test.go`, `internal/api/receipt_test.go`, `internal/llm/llm_test.go`.
- **Frontend**: `web/src/components/Layout.tsx`, `web/src/components/Layout.test.tsx`, `web/src/components/settings/AiClassificationPanel.tsx`, `web/src/pages/SettingsPage.tsx`, `web/src/pages/SettingsPage.test.tsx`.
- **Documentation & Generated Assets**: `docs/get-started/demo-mode.md`, `docs/self-hosting/configuration.md`, `docs/api.md`, `web/src/generated/help/index.ts`.
- **Release Metadata**: `changelog.d/Changed/demo-mode-banner-and-env-llm.md`.
