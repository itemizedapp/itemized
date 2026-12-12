## MODIFIED Requirements

### Requirement: Empty-catalog onboarding card on the home page
When the household catalog has zero total products (`status_counts.all === 0`) and no active filters on `/`, the web application SHALL render a Get Started onboarding card instead of `"No products match this view."`. The card SHALL provide a 1-click `Load Starter Setup` action (with completion state and links to `/locations` and `/categories`), direct `Scan / Action` and `+ New Product` controls, and a conditional HTTPS/camera notice when `!window.isSecureContext` on non-localhost hosts.

For signed-in `admin` users, the card SHALL also render two guided configuration steps before adding the first item:
1. **Confirm timezone & currency**: Displays the effective household timezone and currency code, provides a 1-click button that saves the browser-detected IANA timezone (or confirms the current effective timezone when it matches or no browser timezone is available) via `PATCH /api/settings` so `timezone_configured` is persisted and the step marks completed, and includes a link to `/settings?tab=general` to customize currency or timezone.
2. **Enable AI naming & receipt matching (Optional)**: Shown only when Demo Mode is inactive, summarizes free-tier benefits for UPC name normalization and receipt matching, links to `/settings?tab=ai`, and displays a completed state when `llm_enabled` or `receipt_scan_enabled` is `true` (including environment-configured or operator-managed configurations).

Non-admin (`member`) users SHALL NOT see the admin-only timezone/currency or AI setup steps.

#### Scenario: Fresh instance displays Get Started card with 1-click starter setup
- **WHEN** a user lands on `/` on a fresh instance with zero products, zero categories, and zero locations
- **THEN** the page displays the Get Started onboarding card instead of `"No products match this view."`, with a `Load Starter Setup` button and links to `/locations` and `/categories`
- **AND** clicking `Load Starter Setup` calls `POST /api/onboarding/starter-taxonomy`, refreshes the sidebar category/location trees, and updates Step 1 to show a completed state

#### Scenario: Admin confirms browser-detected timezone in 1 click on onboarding card
- **WHEN** a signed-in `admin` lands on `/` with an empty catalog, `timezone_configured` is empty, and the browser reports an IANA timezone (for example `"America/New_York"`) while the server defaults to `"UTC"` and `"USD"`
- **THEN** the onboarding card shows the current timezone/currency alongside a 1-click confirmation button and a link to `/settings?tab=general`
- **AND** clicking the 1-click button sends `PATCH /api/settings` with `{ "timezone": "America/New_York" }`, refreshes settings, and updates the timezone step to a completed state

#### Scenario: Admin sees optional AI step linking to Settings or completed state when active
- **WHEN** a signed-in `admin` lands on `/` with an empty catalog outside Demo Mode
- **THEN** if `llm_enabled` and `receipt_scan_enabled` are both `false`, the AI step links to `/settings?tab=ai`
- **AND** if either `llm_enabled` or `receipt_scan_enabled` is `true`, the AI step displays a completed state summarizing the active AI capability with a link to `/settings?tab=ai`

#### Scenario: Demo mode hides AI setup step and non-admins omit admin-only steps
- **WHEN** a `member` user views the empty-catalog onboarding card on `/` (or an admin views it while Demo Mode is active)
- **THEN** non-admin users see only the starter setup step, add-first-item step, and conditional HTTPS notice without timezone or AI setup actions
- **AND** in Demo Mode, the AI setup mutation step is hidden

#### Scenario: Onboarding card triggers Scan / Action and New Product
- **WHEN** a user views the Get Started onboarding card on `/`
- **THEN** clicking `Scan / Action` opens the Scan / Action modal in Purchase mode, and clicking `+ New Product` navigates to `/products/new`

#### Scenario: Conditional non-HTTPS camera warning on onboarding card
- **WHEN** a user views the Get Started onboarding card over plain `http://` on a non-localhost hostname (`window.isSecureContext === false`)
- **THEN** the card displays a concise notice explaining that mobile browsers require HTTPS for camera barcode scanning, with a link to the HTTPS / reverse-proxy help documentation
- **AND** when `window.isSecureContext === true` (HTTPS or localhost), the warning is not shown

#### Scenario: Filtered empty view retains standard empty message
- **WHEN** the household has at least one product (or an active search/category/location filter returns zero matches)
- **THEN** the page displays `"No products match this view."` rather than the Get Started onboarding card

## ADDED Requirements

### Requirement: Guided AI & Classification presets and connection testing in Settings
In **Settings → AI & Classification**, the panel SHALL render visible field labels and helper text for Provider, Product Classification Model, Receipt Matching Model (noting that leaving it blank disables receipt matching), Base URL, and API Key. When editable (not Demo Mode and not `llm_managed`), the panel SHALL provide quick-setup preset buttons that populate editable form fields without auto-saving:
- **Google Gemini (Recommended · Free tier)**: sets Provider to `gemini`, Product Classification Model to `gemini-flash-lite-latest`, Receipt Matching Model to `gemini-flash-lite-latest`, clears Base URL, displays a direct link (`https://aistudio.google.com/apikey`) to create a free API key with no credit card required, and displays a concise free-tier privacy notice stating that free-tier requests may be used by Google to improve its models.
- **Groq (Free tier · Fast naming)**: sets Provider to `openai-compatible`, Base URL to `https://api.groq.com/openai/v1`, pre-fills an editable default classification model, leaves Receipt Matching Model blank with a note that Groq's free tier is recommended for text classification, and displays a direct link (`https://console.groq.com/keys`) to create a free API key.
- **Ollama (Local · Private)**: sets Provider to `openai-compatible`, Base URL to `http://ollama:11434/v1`, clears or leaves API key optional, and indicates no API key is required for local endpoints.

The panel SHALL also provide a **Test Connection** button (disabled in Demo Mode, when `llm_managed` is `true`, or when no provider or neither model is populated) that posts the current form configuration (omitting `llm_api_key` when blank) to `POST /api/settings/llm/test` and renders clear per-feature pass/fail feedback for classification and receipt vision.

#### Scenario: Selecting Google Gemini preset populates free-tier classification and vision models
- **WHEN** an administrator opens **Settings → AI & Classification** (outside Demo Mode and unmanaged) and clicks the **Google Gemini** preset
- **THEN** the form populates `gemini` and `gemini-flash-lite-latest` (for both classification and receipt vision) with an empty Base URL, displays the Google AI Studio API key link and free-tier privacy note, and leaves the values unsaved until the administrator tests or clicks **Save AI Settings**

#### Scenario: Selecting Groq or Ollama preset populates OpenAI-compatible fields
- **WHEN** an administrator clicks the **Groq** or **Ollama** preset
- **THEN** **Groq** sets `openai-compatible`, `https://api.groq.com/openai/v1`, an editable text classification model, blank receipt model, and a Groq Console key link; **Ollama** sets `openai-compatible`, `http://ollama:11434/v1`, and notes that no API key is required

#### Scenario: Testing unsaved AI settings displays per-feature status
- **WHEN** an administrator enters a provider, model(s), and API key and clicks **Test Connection** before saving
- **THEN** the UI sends the draft values to `POST /api/settings/llm/test` and displays whether product classification and (if configured) receipt vision succeeded or failed without mutating saved settings

#### Scenario: Read-only notice and disabled controls in Demo Mode or operator-managed mode
- **WHEN** `demoMode` is active or `settings.llm_managed` is `true`
- **THEN** preset buttons, inputs, **Test Connection**, and **Save AI Settings** are disabled and the existing read-only status notice is shown
