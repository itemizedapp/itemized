# Tasks

## 1. LLM Transient Retry & Connection Probes (`internal/llm`)

- [x] 1.1 Add bounded transient retry helper (`doRequestWithRetry`, up to 2 retries on HTTP `429` and `503` honoring bounded `Retry-After` and immediate context cancellation, with injectable sleep hook for fast tests) across `callOpenAI`, `callAnthropic`, `callGemini`, and their `*WithImages` counterparts in `internal/llm/llm.go` and `internal/llm/receipt.go`; verify with `go test ./internal/llm/...` covering `503 -> 200` recovery, bounded stop after 3 attempts, non-retry on `401`, and immediate abort on canceled context.
- [x] 1.2 Add fail-fast `TestClassification(ctx, cfg)` and `TestReceiptVision(ctx, cfg)` probe helpers in `internal/llm/` using a minimal JSON prompt and static 1×1 transparent PNG image (without transient retries); verify with `go test ./internal/llm/...` across `anthropic`, `openai`, `gemini`, and `openai-compatible`.

## 2. Admin LLM Test Endpoint (`internal/api`)

- [x] 2.1 Implement `POST /api/settings/llm/test` in `internal/api/server.go` behind `adminOnly`, rejecting Demo Mode and `LLMOverride` with HTTP `403`, validating provider/models with HTTP `422`, applying the stored `llm_api_key` fallback only when `llm_provider` and normalized `llm_base_url` match the saved configuration, running classification and optional receipt vision probes, and returning sanitized per-feature pass/fail results.
- [x] 2.2 Add unit tests in `internal/api/api_test.go` and `internal/api/llm_override_test.go` verifying admin-only auth (`401`/`403`), Demo Mode and `LLMOverride` `403` rejection, `422` validation, mixed pass/fail results (classification passes while vision fails), and that stored keys are never sent when `llm_base_url` or `llm_provider` changes; document `POST /api/settings/llm/test` in `docs/api.md` and verify `go test ./internal/api/...`.

## 3. Settings AI Presets & Connection Testing (`AiClassificationPanel`)

- [x] 3.1 Update `web/src/components/settings/AiClassificationPanel.tsx` with visible `<label>` elements and helper copy for all 5 fields, quick-setup preset buttons (**Google Gemini** with `gemini-flash-lite-latest` for classification and receipt vision + AI Studio link + free-tier privacy note, **Groq** with `https://api.groq.com/openai/v1` + editable default model + Groq Console link, and **Ollama** with `http://ollama:11434/v1`), and a **Test Connection** button calling `POST /api/settings/llm/test` with inline per-feature status output.
- [x] 3.2 Update `web/src/pages/SettingsPage.test.tsx` to cover applying Gemini/Groq/Ollama presets without auto-saving, submitting draft values to `POST /api/settings/llm/test`, rendering pass/fail feedback, and disabling controls in Demo Mode and `llm_managed` mode; verify `cd web && npm test -- SettingsPage`.

## 4. Home Onboarding Timezone, Currency & Optional AI Steps (`ProductsPage`)

- [x] 4.1 Update the empty-catalog Get Started card in `web/src/pages/ProductsPage.tsx` so signed-in `admin` users see (between starter taxonomy setup and adding the first item): (a) a **Confirm timezone & currency** step with browser IANA timezone detection, current timezone/currency display, a 1-click confirmation button calling `PATCH /api/settings`, completion checkmark when `timezone_configured` is set, and link to `/settings?tab=general`; and (b) an optional **Enable AI naming & receipt matching** step (hidden when `demoMode` is true) linking to `/settings?tab=ai` or showing completed state when `llm_enabled || receipt_scan_enabled`; ensure `member` users do not fetch `/api/settings` or see admin-only steps.
- [x] 4.2 Update `web/src/pages/ProductsPage.test.tsx` to cover admin 1-click timezone confirmation, admin AI step unconfigured vs. active states, Demo Mode hiding AI setup, and `member` users omitting admin-only steps; verify `cd web && npm test -- ProductsPage`.

## 5. User Guide & Help Sync (`docs/`)

- [x] 5.1 Update `docs/get-started/getting-started.md` (covering starter setup, confirming timezone & currency, and optional AI setup on the Get Started card) and `docs/configure/upc-and-ai.md` (covering Google Gemini, Groq, and Ollama quick-setup presets, free-tier privacy note, and **Test Connection**), keeping both pages under 600 words and lowercase `itemized` mid-sentence.
- [x] 5.2 Run `make docs-build && make docs-check` to regenerate `web/src/generated/help/` and `README.md` and confirm all anchor, word-count, brand-casing, and accessibility checks pass.

## 6. Full Verification & Build

- [x] 6.1 Run `go test ./...`, `go vet ./...`, `gopls check` on all Go files, `cd web && npm test`, `make docs-check`, and `make build` (rebuilding `web/dist` and the `./itemized` binary), fixing any diagnostics or failures.

## 7. Changelog Fragment

- [x] 7.1 Add `changelog.d/Added/onboarding-ai-and-locale-setup.md` describing the expanded onboarding steps, Settings AI quick-setup presets, connection testing, and transient retry improvements, then run `make release-check` to confirm fragment formatting passes.
