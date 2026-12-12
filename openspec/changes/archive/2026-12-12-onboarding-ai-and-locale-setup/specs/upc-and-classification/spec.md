## ADDED Requirements

### Requirement: Admin LLM configuration connection test endpoint
The system SHALL provide an admin-only `POST /api/settings/llm/test` endpoint to verify draft or saved LLM classification and receipt vision settings without persisting changes. The endpoint SHALL require an authenticated `admin` session (returning HTTP `401` when unauthenticated and `403` for non-admin members), SHALL reject requests with HTTP `403 Forbidden` when Demo Mode is active or `LLMOverride` is configured, and SHALL reject empty or unsupported `llm_provider` values or payloads where both `llm_model` and `llm_receipt_model` are blank with HTTP `422 Unprocessable Entity`.

When `llm_api_key` is omitted or blank in the test payload, the server SHALL reuse the currently stored `llm_api_key` ONLY when the submitted `llm_provider` (case-insensitive) and normalized `llm_base_url` match the saved configuration; if either differs, the server SHALL NOT forward the stored API key to the submitted target. When `llm_model` is non-empty, the server SHALL send a minimal JSON-output text probe; when `llm_receipt_model` is non-empty, the server SHALL send a minimal multimodal probe using an embedded 1×1 PNG image. The endpoint SHALL return HTTP `200` with structured per-feature results (`ok`, `classification: { tested, ok, error? }`, `receipt: { tested, ok, error? }`) where any upstream failure message is sanitized and never exposes API keys, query parameters, or raw transport URLs.

#### Scenario: Validating classification and receipt vision models succeeds
- **WHEN** an administrator submits `POST /api/settings/llm/test` with a valid provider, `llm_model`, `llm_receipt_model`, and `llm_api_key`
- **THEN** the server runs both the text classification probe and the 1×1 PNG vision probe and returns HTTP `200` with `ok: true`, `classification.ok: true`, and `receipt.ok: true`

#### Scenario: Text-only model fails receipt vision while classification passes
- **WHEN** an administrator submits `POST /api/settings/llm/test` where `llm_model` succeeds on text generation and `llm_receipt_model` rejects image input
- **THEN** the server returns HTTP `200` with `ok: false`, `classification.ok: true`, `receipt.tested: true`, `receipt.ok: false`, and a sanitized `receipt.error`

#### Scenario: Stored API key is never forwarded to a modified base URL or provider
- **WHEN** a saved configuration has `llm_provider: "openai"`, `llm_base_url: ""`, and a stored `llm_api_key`, and an administrator sends `POST /api/settings/llm/test` with `llm_provider: "openai-compatible"`, `llm_base_url: "https://other.example.com/v1"`, and no `llm_api_key`
- **THEN** the outbound probe request does NOT include the stored `llm_api_key`

#### Scenario: Demo Mode, operator-managed override, non-admin, and invalid payload rejections
- **WHEN** a non-admin user calls `POST /api/settings/llm/test`, or an admin calls it while `DEMO_MODE=true` or `LLMOverride` is set, or sends an unsupported provider or empty models
- **THEN** unauthorized callers receive `401`/`403`, Demo Mode and `LLMOverride` return `403`, and invalid provider/empty model requests return `422`

### Requirement: Bounded transient retry on LLM rate-limit and overload responses
Outbound LLM classification, bulk reclassification, and receipt parsing requests in `internal/llm/` SHALL automatically retry up to 2 times with bounded exponential backoff (honoring bounded numeric `Retry-After` headers and aborting immediately if the request context is canceled) when the upstream provider responds with HTTP `429 Too Many Requests` or `503 Service Unavailable`. Non-transient client or auth errors (such as HTTP `400`, `401`, `403`, or `404`) and connection test probes SHALL fail immediately without retrying.

#### Scenario: Transient HTTP 503 followed by HTTP 200 succeeds transparently
- **WHEN** an upstream LLM provider responds with HTTP `503` on the first classification or receipt attempt and HTTP `200` on the retry
- **THEN** the request succeeds and returns the parsed result without surfacing a transient error

#### Scenario: Persistent HTTP 503 or HTTP 429 stops after bounded retries
- **WHEN** an upstream LLM provider responds with HTTP `503` or `429` on the initial attempt and both retries
- **THEN** the client stops after 3 total attempts and returns the sanitized upstream error

#### Scenario: Auth errors do not retry and context cancellation aborts backoff
- **WHEN** an upstream provider returns HTTP `401`, or the caller cancels the request context while waiting between retries
- **THEN** HTTP `401` fails on the first attempt with no retry, and a canceled context stops waiting immediately and returns the context error
