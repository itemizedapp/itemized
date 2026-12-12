# Proposal

## Why

Fresh `itemized` installs only guide new users through loading starter categories and locations before adding their first product. Administrators easily overlook two high-impact Day-1 configurations: (1) household timezone and currency (self-hosted containers commonly default to `UTC` and `USD`, skewing expiration dates, digest schedules, and logged prices), and (2) optional AI product classification and receipt matching — a major feature whose Settings form currently presents blank, unlabeled inputs with no provider presets, no links to zero-card free tiers, and no way to test credentials before saving. Additionally, Gemini's free tier occasionally returns transient `503` or `429` "model is busy" responses that currently fail on the first attempt without retrying.

## What Changes

- Expand the empty-catalog onboarding card on `/` (`ProductsPage`) for administrators with two lean steps between starter taxonomy setup and adding the first item:
  - A **Confirm timezone & currency** step showing the current timezone and currency, offering a 1-click button to apply the browser-detected IANA timezone (or confirm the current setting) via `PATCH /api/settings`, plus a link to `/settings?tab=general`.
  - An optional **Enable AI naming & receipt matching** step highlighting free-tier availability, linking directly to `/settings?tab=ai`, and displaying a completed state when `llm_enabled` or `receipt_scan_enabled` is active (omitted in Demo Mode and hidden alongside the timezone step for non-admin household members).
- Upgrade **Settings → AI & Classification** (`AiClassificationPanel`) with visible field labels and helper text, quick-setup presets (**Google Gemini [Recommended · Free tier]**, **Groq [Free tier · Fast naming]**, and **Ollama [Local · Private]**) that populate editable fields alongside direct key-creation links and a concise free-tier privacy notice, plus a **Test Connection** button.
- Add an admin-only `POST /api/settings/llm/test` endpoint (disabled in Demo Mode and when `LLMOverride` is active) that validates the submitted draft (with a guarded fallback to the stored API key only when provider and base URL match the saved configuration), runs lightweight probes for classification and/or receipt vision (using a tiny 1×1 PNG probe), and returns sanitized per-feature pass/fail results.
- Add bounded transient retry with exponential backoff (up to 2 retries honoring bounded `Retry-After` headers and context cancellation) on HTTP `429` and `503` responses in `internal/llm/` for product classification, bulk reclassification, and receipt parsing.
- Update the user guide and API reference (`docs/get-started/getting-started.md`, `docs/configure/upc-and-ai.md`, `docs/api.md`, and regenerated in-app Help / `README.md`).

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `web-ui`: Add admin-only timezone/currency confirmation and optional AI setup guidance to the empty-catalog onboarding card, and add quick-setup presets, visible labels/guidance, and connection testing to Settings → AI & Classification.
- `upc-and-classification`: Add the admin-only `POST /api/settings/llm/test` connection probe endpoint (with guarded key fallback and sanitized errors) and bounded retries on HTTP `429`/`503` responses in `internal/llm/`.
- `documentation`: Update user guide requirements and scenarios so Getting Started and UPC & AI documentation cover the expanded onboarding flow, free-tier quick-setup presets, and connection testing.

## Impact

- **Backend (`internal/llm/`, `internal/api/`):** New transient retry helper for classification and receipt parsing, LLM probe helpers (`TestClassification`, `TestReceiptVision`), and `POST /api/settings/llm/test` handler with unit tests. No SQLite schema changes or new environment variables.
- **Frontend (`web/src/`):** Updated empty-catalog onboarding card in `web/src/pages/ProductsPage.tsx`, upgraded `web/src/components/settings/AiClassificationPanel.tsx`, and updated Vitest tests.
- **Documentation (`docs/`):** Updated `docs/get-started/getting-started.md`, `docs/configure/upc-and-ai.md`, `docs/api.md`, and regenerated Help bundle / `README.md`.
