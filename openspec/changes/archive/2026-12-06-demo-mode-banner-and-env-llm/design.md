# Design

## Context

See `proposal.md` for motivation and scope. Two existing implementation patterns shape this design:

1. **Shell layout (`web/src/components/Layout.tsx`)**: The outer layout currently uses a horizontal flex container (`flex h-dvh overflow-hidden`) with `<aside>` (`BrandLogo` + `itemized`) on the left and the main column (`<header>`, `demo-banner`, `<main>`) on the right. On mobile (`< 1024px`), `<header>` uses `fixed inset-x-0 top-0 z-30` with `pt-[env(safe-area-inset-top)]` and a matching `pt-[calc(4rem+env(safe-area-inset-top))]` offset on the main column, while the slide-out drawer uses `fixed inset-0 z-50`.
2. **Demo LLM gating (`internal/api/server.go`, `internal/api/receipt.go`, `internal/llm/llm.go`, `web/src/components/settings/AiClassificationPanel.tsx`)**: `Server.llmConfig` currently returns an empty `llm.Config{}` whenever `s.DemoMode` is true, `handleAuthStatus` hardcodes `llm_enabled: false` and `receipt_scan_enabled: false`, receipt endpoints reject all demo requests with `403`, and `internal/llm`'s `http.Client` uses Go's default redirect behavior.

## Goals / Non-Goals

**Goals:**
- Render `demo-banner` full-width at the very top of the viewport above both the `itemized` logo (desktop sidebar and mobile drawer) and `<header>` across all screen sizes and iOS PWA safe-area insets.
- Preserve the existing non-demo mobile fixed-header and iOS safe-area layout without visual or behavioral regression.
- Allow operators to enable LLM classification, bulk reclassification, and receipt price matching in demo mode strictly via `LLM_*` environment variables.
- Ensure `LLM_API_KEY` (and internal `LLM_BASE_URL` targets) cannot be extracted by visitors via UI, API responses, settings mutations, error messages, or HTTP redirects, and protect operator API credits via a per-IP demo LLM rate limiter.

**Non-Goals:**
- Letting demo visitors configure or override LLM providers, models, base URLs, or API keys.
- Enabling OIDC, push notifications, API tokens, or outbound printer connections in demo mode.
- Introducing separate `DEMO_LLM_*` environment variable names.

## Decisions

### 1. Outer vertical shell for top-of-window demo banner (`web/src/components/Layout.tsx`)

Restructure `Layout` so its root element is a vertical flex container (`flex h-dvh flex-col overflow-hidden`):
- Render `demo-banner` as the first visible child above the inner `relative flex min-h-0 flex-1 overflow-hidden` workspace wrapper.
- When `demoMode` is true:
  - Give `demo-banner` an opaque background (`bg-amber-50 dark:bg-amber-950`) and `pt-[calc(0.375rem+env(safe-area-inset-top))] lg:pt-1.5` so iOS status-bar/notch safe-area insets are absorbed cleanly by the top banner.
  - Render `<header>` in normal flex flow (`static h-16`) instead of `fixed top-0`, so even if the banner wraps onto two lines on narrow phones, `<header>` sits immediately beneath it without overlapping or leaving gaps.
  - Use `h-16` (without `pt-[env(safe-area-inset-top)]`) for the sidebar logo bar so it aligns horizontally with `<header>` on desktop and avoids double safe-area padding inside the mobile drawer.
  - Anchor the mobile slide-out drawer inside the workspace wrapper (`absolute inset-0 z-50 flex lg:hidden`) rather than `fixed inset-0`, keeping `demo-banner` visible above the `itemized` logo even while the drawer is open. Crucially, the workspace wrapper (`relative flex min-h-0 flex-1 overflow-hidden`) must **not** specify a `z-*` class so it does not create a stacking context that traps `z-50` beneath the `z-40` mobile bottom dock.
- When `demoMode` is false:
  - Retain the exact existing classes (`fixed inset-x-0 top-0 z-30` mobile `<header>`, `pt-[calc(4rem+env(safe-area-inset-top))]` main column and sidebar logo bar, `fixed inset-0 z-50` mobile drawer).

*Alternatives considered:*
- Keeping `demo-banner` fixed at `top: 0` with CSS `calc(...)` offsets on `<header>`, `<aside>`, and `<main>`: rejected because multi-line banner wrapping on narrow mobile viewports changes banner height dynamically, whereas a flex-column shell adapts automatically with zero hardcoded banner height.

### 2. Reuse existing `LLM_*` environment variables (env-only in demo mode)

Update `Server.llmConfig(ctx)` in `internal/api/server.go`: when `s.DemoMode` is true, read `LLM_PROVIDER`, `LLM_MODEL`, `LLM_RECEIPT_MODEL`, `LLM_API_KEY`, and `LLM_BASE_URL` directly via `os.Getenv` (trimmed) and ignore SQLite `settings` rows completely.
- `handleAuthStatus` computes `llmCfg := s.llmConfig(r.Context())` in demo mode and returns `llm_enabled: llmCfg.Enabled()` and `receipt_scan_enabled: llmCfg.ReceiptEnabled()`.
- `handleMatchReceipt` and `handleApplyReceipt` check `cfg := s.llmConfig(r.Context())`; if `!cfg.ReceiptEnabled()`, they return HTTP 403 (`"disabled in demo mode"`) when `s.DemoMode` is true and HTTP 400 (`"receipt matching is not configured"`) otherwise.

*Alternatives considered:*
- Adding `DEMO_LLM_*` environment variables: rejected to avoid configuration duplication for self-hosters who already know `LLM_PROVIDER`, `LLM_MODEL`, `LLM_RECEIPT_MODEL`, `LLM_BASE_URL`, and `LLM_API_KEY`.

### 3. API key non-extractability and SSRF defense-in-depth

To guarantee a visitor cannot extract `LLM_API_KEY` or probe internal LLM endpoints:
- **`GET /api/settings`**: Already omits `llm_api_key` and returns only `llm_has_api_key` (boolean). In addition, when `s.DemoMode` is true, `handleGetSettings` redacts `llm_base_url` to `""` so internal hostnames (e.g., `http://ollama:11434/v1`) or URL-embedded credentials cannot be read from `/api/settings`.
- **`PATCH /api/settings`**: Continues ignoring all `llm_*` keys when `s.DemoMode` is true (`allowed[k] = !s.DemoMode`), blocking visitors from changing `llm_base_url` to an attacker-controlled server that would receive `Authorization`, `x-api-key`, or `x-goog-api-key`.
- **Cross-host HTTP redirect protection (`internal/llm/llm.go`)**: Configure `CheckRedirect` on the default `HTTPClient` in `NewClassifier()` and `c.client()` to reject any redirect where `!strings.EqualFold(req.URL.Host, via[0].URL.Host)`, preventing credential header forwarding on 3xx redirects.
- **Header-only auth and sanitized errors**: Providers already send keys strictly via headers (`Authorization`, `x-api-key`, `x-goog-api-key`, never query params or prompts), and API handlers return static generic messages (`"classification unavailable"`, `"receipt matching failed"`).

### 4. Per-IP demo LLM rate limiting (`DemoLLMLimiter`)

Initialize `DemoLLMLimiter` in `EnableDemoMode` with `demoLLMRateLimit = 5` and `demoLLMRateWindow = time.Minute`, independent of `DemoUPCLimiter`.
- Enforce `s.DemoLLMLimiter.Allow("ip:" + clientIP(r, s.TrustProxy))` in `handleUPCClassify`, `handleReclassifySuggest`, and `handleMatchReceipt` when `s.DemoMode && s.DemoLLMLimiter != nil` (after confirming the feature is enabled, before invoking the LLM).
- Return HTTP 429 with `"LLM rate limit exceeded (5 per minute in demo mode)"` when exceeded.

*Alternatives considered:*
- Sharing `DemoUPCLimiter` between Open Facts lookups and LLM calls: rejected because a Purchase scan triggers both `/api/upc/lookup` and `/api/upc/classify`, which would halve the effective allowance to 2 scans per minute.

### 5. Read-only Settings UI in demo mode (`AiClassificationPanel.tsx`, `SettingsPage.tsx`)

Keep all inputs and the Save button `disabled={demoMode}` in `AiClassificationPanel.tsx`:
- When `demoMode && Boolean(settings?.llm_provider)`: render `"Configured via environment (read-only in demo mode)"`, display read-only `llm_provider`, `llm_model`, and `llm_receipt_model`, show `"Managed by environment"` as the `Base URL` placeholder (with empty value since `GET /api/settings` redacts it), and keep the API key password input empty with placeholder `settings?.llm_has_api_key ? "Configured via environment" : "Not configured"`.
- When `demoMode && !settings?.llm_provider`: preserve `"Disabled in demo mode"` and existing placeholders so unconfigured demo behavior is unchanged.
- Update the demo notice banner in `SettingsPage.tsx` to state that LLM *configuration* (not necessarily LLM usage) is disabled.

## Risks / Trade-offs

- **Operator API credit usage in public demos** → Mitigated by keeping LLM opt-in (disabled unless `LLM_*` env vars are set) and enforcing the 5 req/min per-IP `DemoLLMLimiter`; documented in `docs/get-started/demo-mode.md` with guidance to use low-cost models or provider spend caps.
- **Custom `http.Client` overrides in tests** → `NewClassifier()` attaches `CheckRedirect` to its default `HTTPClient`; `c.client()` also ensures any fallback client includes it, while test suites injecting a mock `HTTPClient` with an in-memory `RoundTripper` continue to work seamlessly.
- **Mobile stacking context regression** → Verified via explicit requirement and `Layout.test.tsx` assertions checking drawer vs. banner DOM order and non-demo fixed header preservation.
