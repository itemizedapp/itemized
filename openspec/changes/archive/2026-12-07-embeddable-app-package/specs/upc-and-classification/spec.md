## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Opt-in LLM product classification
LLM product classification SHALL be disabled by default and SHALL not be required to run the application. Product classification and bulk reclassification SHALL be active (`llm_enabled: true` in `/api/auth/status`) only when both a shared provider (`anthropic`, `openai`, `gemini`, or `openai-compatible` with custom base URL such as Ollama) and a product classification model (`llm_model` / `LLM_MODEL`) are configured (from an operator `LLMOverride` when present, from settings or environment outside Demo Mode, or strictly from `LLM_*` environment variables in Demo Mode); leaving `llm_model` blank SHALL disable product classification independently of receipt scanning. When configured with a provider, `llm_model`, and optional API key, the system SHALL normalize a raw UPC title, optional description, and quantity into a standardized generic product name following the comma-inverted `Item`, `Item, Variety`, or `Item, Variety, Detail` convention (omitting brands, sizes, packaging, and broad store-department prefixes such as `Meat,`, `Produce,`, `Bakery,`, `Beverage,`, `Snack,`, `Prepared Foods,`, `Canned,`, or `Frozen,` while preserving actual dish or product-type nouns such as `Soup,`, `Salad,`, `Sauce,`, `Stew,`, `Broth,`, `Juice,`, or `Soda,` and never changing the fundamental product type; preferring plural for countable items and singular for uncountable items), a structured measurement (`value`, `unit_type`, `unit`), an optional matching `category_id` from the household's existing categories, and an optional `matched_product_id` from the household's existing catalog. The classification request to the LLM SHALL include relevant candidate existing products (prioritizing leading-prefix matches over secondary modifier matches) and common naming prefixes from the household's catalog (always including any existing non-department prefix matching the input's leading prefix) so the LLM can match an existing generic product or align new names with established catalog prefixes. Any returned `matched_product_id` SHALL be strictly validated against the household's existing products (falling back to `null` if invalid). For the `gemini` provider, the system SHALL send the API key in the `x-goog-api-key` HTTP request header rather than a URL query parameter, and classification failure warnings returned to API clients SHALL be sanitized so raw upstream URLs, credentials, or response bodies are not exposed.

#### Scenario: Purchase flow works when LLM is unconfigured
- **WHEN** no LLM provider or classification model is configured and a user scans an unknown barcode
- **THEN** the system skips LLM classification without error and presents the raw OpenFoodFacts title for manual product selection or creation

#### Scenario: Leaving product classification model blank disables classification while preserving receipt scanning
- **WHEN** `llm_provider = "openai"` and `llm_receipt_model = "gpt-4o-mini"` are configured while `llm_model` is blank
- **THEN** `GET /api/auth/status` returns `llm_enabled: false` and `receipt_scan_enabled: true`, UPC lookups skip LLM classification, and `POST /api/products/reclassify/suggest` rejects requests as unconfigured

#### Scenario: LLM classification returns structured suggestion
- **WHEN** an LLM provider and `llm_model` are configured, no existing product matches, and classification succeeds
- **THEN** the system returns a standardized `Item, Variety, Detail` product name, `matched_product_id: null`, optional measurement, and a `category_id` that is either `null` or an exact existing category ID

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
