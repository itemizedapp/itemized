# upc-and-classification Specification

## Purpose

Resolves unrecognized retail UPC/EAN barcodes directly against OpenFoodFacts and optionally normalizes product names, measurements, and category matches using a user-configured LLM provider.

## Requirements

### Requirement: Direct UPC lookup via OpenFoodFacts
When a scanned retail barcode is not already associated in `barcodes`, the system SHALL query OpenFoodFacts with `product_type=all` (covering OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts), follow bounded HTTPS redirects to trusted Open Facts domains while rejecting untrusted hosts, and return the normalized title, description, measurement, and optional `source` if found.

#### Scenario: Successful OpenFoodFacts lookup
- **WHEN** an unrecognized retail barcode is looked up and the upstream response returns food product data (`product_type: "food"`)
- **THEN** the system returns the normalized title, description, measurement, and `source: "OpenFoodFacts"` for use in product creation

#### Scenario: Successful sibling Open Facts lookup via redirect
- **WHEN** an unrecognized retail barcode is looked up via `?product_type=all` and `world.openfoodfacts.org` responds with an HTTP 302 redirect to a sibling Open Facts host (such as `world.openbeautyfacts.org` or `world.openproductsfacts.org`)
- **THEN** the system follows the redirect and returns the normalized title, description, measurement, and matching `source` (`OpenBeautyFacts`, `OpenProductsFacts`, or `OpenPetFoodFacts`)

#### Scenario: Redirect to untrusted external host is rejected
- **WHEN** the upstream lookup responds with an HTTP redirect to a host outside the configured base host and trusted Open Facts domains
- **THEN** the system rejects the redirect instead of forwarding the request to the untrusted host, treating the lookup as unavailable so the Purchase workflow degrades gracefully

#### Scenario: Barcode not found or upstream unavailable
- **WHEN** the Open Facts lookup returns no match (`status: 0` or HTTP 404) or is unreachable
- **THEN** the system returns a not-found result without failing the Purchase workflow so the user can still create or select a product manually

### Requirement: Opt-in LLM product classification
LLM product classification SHALL be disabled by default and SHALL not be required to run the application. Product classification and bulk reclassification SHALL be active (`llm_enabled: true` in `/api/auth/status`) only when both a shared provider (`anthropic`, `openai`, `gemini`, or `openai-compatible` with custom base URL such as Ollama) and a product classification model (`llm_model` / `LLM_MODEL`) are configured (from an operator `LLMOverride` when present, from settings or environment outside Demo Mode, or strictly from `LLM_*` environment variables in Demo Mode); leaving `llm_model` blank SHALL disable product classification independently of receipt scanning. When configured with a provider, `llm_model`, and optional API key, the system SHALL normalize a raw UPC title, optional description, and quantity into a standardized generic product name following the comma-inverted `Item`, `Item, Variety`, or `Item, Variety, Detail` convention (omitting brands, sizes, packaging, and broad store-department prefixes such as `Meat,`, `Produce,`, `Bakery,`, `Beverage,`, `Snack,`, `Prepared Foods,`, `Canned,`, or `Frozen,` while preserving actual dish or product-type nouns such as `Soup,`, `Salad,`, `Sauce,`, `Stew,`, `Broth,`, `Juice,`, or `Soda,` and never changing the fundamental product type; preferring plural for countable items and singular for uncountable items), a structured measurement (`value`, `unit_type` in `"volume"`, `"weight"`, `"length"`, or `"count"`, and matching `unit`—where `"count"` accepts `"ct"` only, discarding invalid tuples), an optional matching `category_id` from the household's existing categories, and an optional `matched_product_id` from the household's existing catalog. The classification request to the LLM SHALL include relevant candidate existing products (prioritizing leading-prefix matches over secondary modifier matches) and common naming prefixes from the household's catalog (always including any existing non-department prefix matching the input's leading prefix) so the LLM can match an existing generic product or align new names with established catalog prefixes. Any returned `matched_product_id` SHALL be strictly validated against the household's existing products (falling back to `null` if invalid). For the `gemini` provider, the system SHALL send the API key in the `x-goog-api-key` HTTP request header rather than a URL query parameter, and classification failure warnings returned to API clients SHALL be sanitized so raw upstream URLs, credentials, or response bodies are not exposed.

#### Scenario: Purchase flow works when LLM is unconfigured
- **WHEN** no LLM provider or classification model is configured and a user scans an unknown barcode
- **THEN** the system skips LLM classification without error and presents the raw OpenFoodFacts title for manual product selection or creation

#### Scenario: Leaving product classification model blank disables classification while preserving receipt scanning
- **WHEN** `llm_provider = "openai"` and `llm_receipt_model = "gpt-4o-mini"` are configured while `llm_model` is blank
- **THEN** `GET /api/auth/status` returns `llm_enabled: false` and `receipt_scan_enabled: true`, UPC lookups skip LLM classification, and `POST /api/products/reclassify/suggest` rejects requests as unconfigured

#### Scenario: LLM classification returns structured suggestion
- **WHEN** an LLM provider and `llm_model` are configured, no existing product matches, and classification succeeds
- **THEN** the system returns a standardized `Item, Variety, Detail` product name, `matched_product_id: null`, optional measurement, and a `category_id` that is either `null` or an exact existing category ID

#### Scenario: LLM classification extracts count measurement for pack-count retail products
- **WHEN** an LLM provider and `llm_model` are configured and a scanned barcode's title or quantity describes count-based packaging (e.g., `"18 Large Eggs"` or `"36 Dishwasher Pods"`)
- **THEN** the classification prompt permits `product_unit_type: "count"` with `product_unit: "ct"`, valid `(value, "count", "ct")` responses are preserved on the suggestion, and invalid count units (such as `"dozen"` or `"pods"`) are discarded

#### Scenario: LLM classification matches an existing household product
- **WHEN** an LLM provider and `llm_model` are configured and the scanned OpenFoodFacts title/description corresponds to an existing product passed in the catalog candidate context (e.g., `"Mustard, Dijon"`)
- **THEN** the system returns `matched_product_id` set to that existing product's exact ID alongside a standardized fallback `product_name`, optional measurement, and optional `category_id`

#### Scenario: Invalid matched_product_id from LLM is discarded
- **WHEN** the LLM returns a `matched_product_id` that does not exist in the provided catalog candidates
- **THEN** the system sets `matched_product_id` to `null` instead of returning an invalid product reference

#### Scenario: Gemini request authenticates via header and sanitizes errors
- **WHEN** `llm_provider` is `gemini` and a classification request is sent
- **THEN** the outbound HTTP request includes `x-goog-api-key` with no `key=` query parameter in the URL
- **AND** if the upstream request fails, the API returns a generic warning without leaking the API key or raw transport URL

#### Scenario: Environment-configured LLM enables classification in Demo Mode
- **WHEN** `DEMO_MODE=true` and both `LLM_PROVIDER` and `LLM_MODEL` are set in the environment
- **THEN** `GET /api/auth/status` returns `llm_enabled: true`, and `POST /api/upc/classify` and `POST /api/products/reclassify/suggest` operate using the environment-configured provider subject to the demo LLM rate limit without exposing `LLM_API_KEY`

### Requirement: Bulk LLM product name reclassification
When an LLM provider is configured, `POST /api/products/reclassify/suggest` SHALL accept a non-empty list of `product_ids` and return a name-only standardized `Item, Variety, Detail` suggestion per product using its current name, category name, non-redundant variant names, and prefix-aware household catalog context without mutating records or changing the fundamental product type. When no LLM provider is configured, the endpoint SHALL reject the request.

#### Scenario: Generating standardized name suggestions for selected products
- **WHEN** an authenticated user sends `POST /api/products/reclassify/suggest` with a list of existing `product_ids` while an LLM provider is configured
- **THEN** the system returns HTTP 200 with a suggestion entry per requested product containing `product_id`, `current_name`, and `suggested_name` (or a sanitized per-item error if classification failed), leaving all stored products unchanged

#### Scenario: Prefix-aware catalog context and category context preserve dish types during bulk reclassification
- **WHEN** a product named `"Soup, Italian Bean"` (in category `"Canned Goods & Soups"`) is reclassified while `"Soup"` has fewer products than the global top-30 prefixes and many `"Beans, ..."` products exist
- **THEN** the LLM prompt includes `"Soup"` in `common_prefixes`, prioritizes other `"Soup, ..."` products in `existing_products` ahead of `"Beans, ..."`, includes the product's category name, omits redundant variant names identical to the product name, and instructs the LLM not to change the fundamental product type

#### Scenario: Rejecting bulk reclassification when LLM is disabled
- **WHEN** an authenticated user sends `POST /api/products/reclassify/suggest` while no LLM provider is configured
- **THEN** the system rejects the request with HTTP 400 Bad Request (or HTTP 422 Unprocessable Entity) indicating that LLM classification is not configured

### Requirement: Timeout-resilient bulk reclassification batching
`POST /api/products/reclassify/suggest` SHALL process requests in bounded upstream LLM sub-batches using a default upstream timeout of at least 120 seconds, split and retry timed-out multi-item sub-batches while the caller context remains active, and return sanitized per-item error entries (preserving `current_name` as `suggested_name`) when individual items still time out.

#### Scenario: Splitting and retrying a timed-out multi-item sub-batch
- **WHEN** `POST /api/products/reclassify/suggest` sends a multi-item sub-batch to the configured LLM provider and that upstream call hits its client timeout while the caller's HTTP request context is still active
- **THEN** the system splits the timed-out sub-batch into smaller sub-batches and retries them, returning HTTP 200 with the recovered suggestions for items that succeed and sanitized per-item error entries (with `suggested_name` equal to `current_name`) for any individual items that still time out

#### Scenario: Large direct bulk request is split into bounded LLM sub-batches
- **WHEN** an authenticated client sends `POST /api/products/reclassify/suggest` with more products than the per-call LLM batch limit (for example, 12 products)
- **THEN** the system splits the request into bounded upstream LLM sub-batches and returns HTTP 200 with one suggestion entry per requested product in the original requested order

### Requirement: Independent receipt matching model configuration
Administrators SHALL be able to configure a receipt matching model (`llm_receipt_model` or `LLM_RECEIPT_MODEL`) under the shared provider independently of `llm_model`. Receipt matching SHALL report `receipt_scan_enabled: true` on `GET /api/auth/status` when both provider and receipt model are non-empty (from an operator `LLMOverride` when present, settings/env outside Demo Mode, or `LLM_*` env vars in Demo Mode).

#### Scenario: Different models configured for classification and receipt matching
- **WHEN** an administrator saves `llm_provider = "openai"`, `llm_model = "gpt-4o-mini"`, and `llm_receipt_model = "gpt-4o"` via `PATCH /api/settings`
- **THEN** `GET /api/settings` returns both models, `GET /api/auth/status` returns `llm_enabled: true` and `receipt_scan_enabled: true`, classification uses `"gpt-4o-mini"`, and receipt matching uses `"gpt-4o"`

#### Scenario: Clearing receipt model disables receipt matching while keeping classification enabled
- **WHEN** an administrator clears `llm_receipt_model` to `""` while keeping `llm_provider = "anthropic"` and `llm_model = "claude-3-5-haiku-latest"`
- **THEN** `GET /api/auth/status` returns `llm_enabled: true` and `receipt_scan_enabled: false`, UPC classification and bulk reclassification continue working, and receipt matching is hidden and rejected

#### Scenario: Disabling shared provider or running Demo Mode disables both features
- **WHEN** `llm_provider` is set to `""` (`Disabled`) or the server runs in Demo Mode without `LLM_PROVIDER` and model environment variables
- **THEN** `GET /api/auth/status` returns `llm_enabled: false` and `receipt_scan_enabled: false` even if model strings exist in SQLite settings

#### Scenario: Environment-configured receipt model enables receipt matching in Demo Mode
- **WHEN** `DEMO_MODE=true` with `LLM_PROVIDER` and `LLM_RECEIPT_MODEL` set in the environment (and `LLM_MODEL` unset)
- **THEN** `GET /api/auth/status` returns `llm_enabled: false` and `receipt_scan_enabled: true`

### Requirement: Operator-managed read-only LLM configuration
When an operator supplies an `LLMOverride` programmatically, the system SHALL resolve LLM configuration exclusively from that override without touching SQLite `settings`, return `"llm_managed": true` with blanked `llm_provider`, `llm_model`, `llm_receipt_model`, and `llm_base_url` in `GET /api/settings`, reject `llm_*` updates in `PATCH /api/settings` with HTTP `403`, and render a read-only notice in Settings -> AI & Classification.

#### Scenario: Managed LLM hides provider details in settings while staying active
- **WHEN** an instance runs with `LLMOverride` configuring both classification and receipt models
- **THEN** `GET /api/auth/status` returns `llm_enabled: true` and `receipt_scan_enabled: true`
- **AND** `GET /api/settings` returns `"llm_managed": true` with `llm_provider: ""`, `llm_model: ""`, `llm_receipt_model: ""`, `llm_base_url: ""`, and `"llm_has_api_key"` reflecting whether an API key is present

#### Scenario: Admin cannot override or exfiltrate managed LLM settings
- **WHEN** an administrator submits `PATCH /api/settings` containing `llm_base_url` or `llm_api_key` while `LLMOverride` is active
- **THEN** the system responds with HTTP `403 Forbidden` and leaves the SQLite `settings` table and active `LLMOverride` unchanged

#### Scenario: Settings UI renders read-only managed notice
- **WHEN** an administrator opens Settings -> AI & Classification while `llm_managed` is `true`
- **THEN** all LLM inputs and the save button are disabled and the panel indicates that AI configuration is managed by the operator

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

### Requirement: Household-language localized OpenFoodFacts lookup
When household `default_language` is set to a supported locale, `POST /api/upc/lookup` SHALL prefer OpenFoodFacts `product_name_<lang>` and `generic_name_<lang>` over generic fields, mapping regional codes to primary ISO 639-1 keys (`pt-BR` to `pt`, `zh-CN`/`zh-TW` to `zh`) and checking `nb` then `no` for `nb`. Individual `users.language` SHALL NOT affect lookup language.

#### Scenario: Localized product_name and generic_name are preferred
- **WHEN** household `default_language` is `"de"` and OpenFoodFacts returns both `product_name: "Organic Whole Milk"` and `product_name_de: "Bio Vollmilch"` (with `generic_name_de: "Vollmilch"`)
- **THEN** `POST /api/upc/lookup` returns `Title` built from `"Bio Vollmilch"` and `Description: "Vollmilch"`

#### Scenario: Regional household language maps to primary OpenFoodFacts field
- **WHEN** household `default_language` is `"pt-BR"` or `"zh-TW"` and OpenFoodFacts returns `product_name_pt` or `product_name_zh`
- **THEN** `POST /api/upc/lookup` prefers `product_name_pt` / `generic_name_pt` (or `product_name_zh` / `generic_name_zh`) before falling back to generic `product_name`

#### Scenario: Norwegian Bokmal checks nb before falling back to no
- **WHEN** household `default_language` is `"nb"` and OpenFoodFacts omits `product_name_nb` but returns `product_name_no`
- **THEN** `POST /api/upc/lookup` uses `product_name_no` before falling back to generic `product_name`

#### Scenario: Missing localized field falls back to default field
- **WHEN** household `default_language` is `"fr"` and OpenFoodFacts has no non-empty `product_name_fr`
- **THEN** `POST /api/upc/lookup` falls back to `product_name` (and `generic_name` / `categories`)

#### Scenario: Unset household default uses standard OpenFoodFacts fields
- **WHEN** household `default_language` is `""` (`auto`) even if the requesting user has `users.language: "es"`
- **THEN** `POST /api/upc/lookup` uses the default `product_name` and `generic_name` fields

### Requirement: Household-language LLM product naming and reclassification
`POST /api/upc/classify` and `POST /api/products/reclassify/suggest` SHALL use only household `default_language` (never `users.language`). When set to any of the 18 supported locales, prompts SHALL require comma-inverted generic names in that language (and script for CJK) with natural capitalization rules where applicable and localized examples. When unset (`auto`), prompts SHALL preserve the language of existing catalog items or the input title instead of translating to English.

#### Scenario: Household language guides LLM naming and reclassification
- **WHEN** household `default_language` is `"de"` and a user with `users.language: "fr"` triggers `POST /api/upc/classify` or `POST /api/products/reclassify/suggest`
- **THEN** the prompt instructs German (`de`) output with natural German capitalization and German examples, ignoring the user's `"fr"` preference

#### Scenario: CJK household language uses script-appropriate naming instructions
- **WHEN** household `default_language` is `"zh-TW"` or `"ja"`
- **THEN** the prompt instructs output in Traditional Chinese (`zh-TW`) or Japanese (`ja`) with localized comma-inverted examples and without English Title Case rules

#### Scenario: Auto mode preserves existing catalog or input language
- **WHEN** household `default_language` is `""` (`auto`)
- **THEN** the LLM prompt instructs matching the language of `existing_products` / `categories` (or the input title / `current_name` when empty) rather than translating into English
