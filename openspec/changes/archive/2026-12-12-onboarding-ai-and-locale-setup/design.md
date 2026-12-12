# Design

## Context

See `proposal.md` for motivation. Key existing constraints in the codebase:
- `GET /api/auth/status` returns `user` (`role: "admin" | "member"`), `demo_mode`, `llm_enabled`, `receipt_scan_enabled`, and `currency_code` for every authenticated user.
- `GET /api/settings` and `PATCH /api/settings` are admin-only (`auth.RequireAdmin`). `GET /api/settings` already distinguishes between resolved `timezone` (e.g., `"UTC"`) and `timezone_configured` (`""` until explicitly persisted), and rejects invalid IANA timezones or `"Local"` with HTTP `422`.
- `internal/api/server.go` uses `LLMOverride` for embedded/managed deployments and `DemoMode` for public demos; both must prevent viewing or mutating `llm_*` settings.
- `internal/llm/llm.go` and `internal/llm/receipt.go` share `Config` (`Provider`, `Model`, `ReceiptModel`, `APIKey`, `BaseURL`), `Classifier.HTTPClient` with cross-host redirect rejection (`rejectCrossHostRedirect`), and sanitized API error reporting in `internal/api/`.

## Goals / Non-Goals

**Goals:**
- Keep the empty-catalog onboarding card on `/` lean by adding a 1-click timezone/currency confirmation step and an optional AI route to `/settings?tab=ai` (for admins only), so both new and existing households benefit from the upgraded Settings panel.
- Make **Settings → AI & Classification** self-explanatory with visible labels, free-tier quick-setup presets (Google Gemini, Groq, Ollama), and an explicit **Test Connection** button before saving.
- Protect stored API keys when testing unsaved Settings drafts and smooth over transient `429`/`503` upstream spikes during live classification and receipt parsing.

**Non-Goals:**
- Adding SQLite schema migrations or new environment variables.
- Embedding an inline LLM form or modal directly inside the onboarding card.
- Building dynamic `/models` discovery endpoints against every provider API (presets populate editable text inputs that users can override or test immediately).
- Using unauthenticated third-party volunteer/community LLM proxies (reliability, JSON/vision support, and privacy are unsuitable for household inventory).

## Decisions

### 1. Admin-only onboarding steps & state detection (`ProductsPage.tsx`)
- **Decision:** On `/` when `isEmptyCatalog && isAdmin`, fetch `GET /api/settings` (gated on `isAdmin` so `member` users never trigger HTTP `403` requests). Detect the browser's IANA timezone via `Intl.DateTimeFormat().resolvedOptions().timeZone` (verified against `Intl.supportedValuesOf("timeZone")` when supported by the browser).
- **Timezone & Currency step:**
  - Considered: linking straight to `/settings?tab=general` without a 1-click action. Rejected because most Docker/self-hosted users only need to switch from `UTC` to their browser's local timezone and confirm `USD`.
  - When `settings.timezone_configured` is empty, render a 1-click button labeled with the target timezone (e.g., `Use America/New_York` when browser TZ differs from server TZ, or `Confirm UTC` when they match / browser TZ is unavailable) alongside a `Change in Settings` link to `/settings?tab=general`. Clicking sends `PATCH /api/settings` with `{ timezone: targetTz }` and invalidates `["settings"]` and `["auth-status"]`, turning `timezone_configured` non-empty and switching the step to a green checkmark.
- **Optional AI step:**
  - Hidden in `demoMode` (visitors cannot configure LLM keys) and for non-admins.
  - Reads `llmEnabled` and `receiptScanEnabled` from `authStatus`. When either is `true` (including via `LLM_PROVIDER` env vars or `LLMOverride`), marks the step completed with a summary of enabled features and a link to `/settings?tab=ai`; otherwise shows a `Set up AI` link to `/settings?tab=ai`.

### 2. Turnkey presets & labeling in Settings (`AiClassificationPanel.tsx`)
- **Decision:** Add a small preset selector row at the top of `AiClassificationPanel` (`AI_PRESETS`) with three options:
  1. **Google Gemini (Recommended · Free tier):** `provider = "gemini"`, `llm_model = "gemini-flash-lite-latest"`, `llm_receipt_model = "gemini-flash-lite-latest"`, `base_url = ""`. Shows link to `https://aistudio.google.com/apikey` (`target="_blank" rel="noopener noreferrer"`) and a concise privacy notice noting free-tier requests may be used by Google to improve its models.
  2. **Groq (Free tier · Fast naming):** `provider = "openai-compatible"`, `base_url = "https://api.groq.com/openai/v1"`, `llm_model = "openai/gpt-oss-20b"`, `llm_receipt_model = ""`. Shows link to `https://console.groq.com/keys` and notes Groq's free tier is recommended for text classification.
  3. **Ollama (Local · Private):** `provider = "openai-compatible"`, `base_url = "http://ollama:11434/v1"`, leaving `llm_model`/`llm_receipt_model` editable and noting no API key is required.
- **Rationale:** Google Gemini is the only zero-credit-card option supporting both fast JSON classification and multimodal receipt parsing under one key; using `gemini-flash-lite-latest` avoids dated snapshot retirements and provides much higher free-tier reliability than flagship Flash for both UPC normalization and constrained receipt matching. Presets only populate React form state (never auto-saving) and remain fully editable.
- **UI polish:** Wrap every input in explicit `<label>` elements with concise helper text (including explaining that leaving Receipt Matching Model blank disables receipt matching, and clarifying Base URL is optional except for `openai-compatible` endpoints like Groq/Ollama).

### 3. Guarded `POST /api/settings/llm/test` endpoint & probes (`internal/api/`, `internal/llm/`)
- **Decision:** Register `POST /api/settings/llm/test` behind `adminOnly(...)` in `internal/api/server.go`.
  - Reject with `403 Forbidden` if `s.DemoMode` or `s.LLMOverride != nil`.
  - Validate request JSON (`llm_provider`, `llm_model`, `llm_receipt_model`, `llm_base_url`, `llm_api_key`). Return `422` if `llm_provider` is not one of `anthropic`, `openai`, `gemini`, `openai-compatible`, or if both `llm_model` and `llm_receipt_model` are blank.
  - **Stored-key security guard:** If `llm_api_key` is omitted or blank in the request, check the currently saved `s.llmConfig(ctx)`. Reuse `saved.APIKey` **only** if `strings.EqualFold(reqProvider, saved.Provider)` and `strings.TrimRight(reqBaseURL, "/") == strings.TrimRight(saved.BaseURL, "/")`. If an admin edits the provider or points `llm_base_url` at a different host without supplying a new `llm_api_key`, send an empty API key rather than exfiltrating the previously stored credential to an arbitrary URL.
  - **Probes:** Add `TestClassification(ctx, cfg)` (minimal JSON prompt `Return {"ok":true}` with small `maxTokens`) and `TestReceiptVision(ctx, cfg)` (minimal multimodal request with a static embedded 67-byte 1×1 transparent PNG and prompt `Return {"ok":true}`) on `llm.Classifier`, using a bounded per-probe timeout (e.g., 25s) and **no retries** so the UI button responds promptly with exact upstream status feedback.
  - Response shape (`200 OK`): `{ "ok": bool, "classification": { "tested": bool, "ok": bool, "error"?: string }, "receipt": { "tested": bool, "ok": bool, "error"?: string } }`, sanitizing any failure strings through the existing error sanitizer (`internal/api/errors.go` / safe generic wording without raw URLs or keys).

### 4. Bounded transient retry on `429` / `503` (`internal/llm/`)
- **Decision:** Introduce a shared request-execution helper in `internal/llm/` (`doRequestWithRetry`) used by `callOpenAI`, `callAnthropic`, `callGemini`, and their `*WithImages` counterparts (bypassed by `TestClassification`/`TestReceiptVision` via a flag or direct call so connection tests fail fast).
  - Retries up to **2 times** (3 total attempts) only on HTTP `429` and `503`.
  - Each attempt builds a fresh `*http.Request` (or resets body bytes) because `http.Request.Body` is consumed on read.
  - Delay between attempts: exponential backoff (`1s`, `2s`), or numeric `Retry-After` seconds clamped to `[250ms, 5s]`, using a `select` on `time.After(delay)` and `ctx.Done()` plus an injectable `sleepFn` field/hook on `Classifier` so unit tests run in milliseconds without real sleeps.
  - Non-transient errors (`400`, `401`, `403`, `404`, network/redirect errors) return immediately on attempt 1.

## Risks / Trade-offs

- **Groq / third-party default model rotation** → Presets populate editable text inputs rather than locked enums, and **Test Connection** immediately surfaces an outdated model ID so users can adjust it without waiting for an app release.
- **Google AI Studio free-tier training policy** → Prominently surfaced in the Gemini preset banner and `docs/configure/upc-and-ai.md`, pointing privacy-strict users to paid keys or local Ollama.
- **Existing frontend test mocks** → `ProductsPage.test.tsx` and `SettingsPage.test.tsx` may mock `/api/auth/status` or `/api/settings`; adding the admin-gated `/api/settings` query in `ProductsPage` requires updating test fixtures cleanly while ensuring non-admin tests do not expect `/api/settings` calls.
- **Retry latency during interactive barcode scans** → Bounding retries to 2 attempts with 1s + 2s backoff keeps worst-case recovery around ~3s plus inference time, well within the existing client timeout while rescuing transient Gemini `503` spikes.
