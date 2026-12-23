# Spec Delta

## ADDED Requirements

### Requirement: Language selector in Account Preferences
**Settings -> Account** SHALL include a **Language** selector with `Default (<resolved>)` and Tier 1 languages labeled in native autonyms (`English`, `Deutsch`, `Français`, `Español`, `Nederlands`). Changes SHALL apply immediately, cache in `localStorage["itemized_language"]`, and persist via `PATCH /api/auth/account` outside Demo Mode (reverting on API failure).

#### Scenario: Authenticated user changes UI language
- **WHEN** an authenticated user selects `Deutsch` in **Settings -> Account**
- **THEN** the UI immediately renders in German, `localStorage["itemized_language"]` is set to `"de"`, and `PATCH /api/auth/account` is called with `{"language": "de"}`

#### Scenario: User resets to Default
- **WHEN** a user with `language: "de"` selects the `Default (...)` option in **Settings -> Account**
- **THEN** `PATCH /api/auth/account` is called with `{"language": ""}`, `localStorage["itemized_language"]` is cleared or updated to reflect auto/default, and the UI resolves via the instance default and browser fallback chain

### Requirement: Default Language selector in Admin General Settings
**Settings -> Admin -> General** SHALL include a **Default Language** selector with `Auto (Browser language)` (`""`) and Tier 1 languages labeled in native autonyms. When `default_language_source === "env"`, it SHALL be disabled and display `"Managed by DEFAULT_LANGUAGE environment variable"`; otherwise saving SHALL persist via `PATCH /api/settings` and refresh settings and auth status caches.

#### Scenario: Admin configures instance default language
- **WHEN** `default_language_source` is not `"env"` and an admin selects `Français` and saves General Settings
- **THEN** `PATCH /api/settings` sends `{"default_language": "fr"}` and users with no personal language preference resolve to French

#### Scenario: Env-managed default language locks the selector
- **WHEN** `DEFAULT_LANGUAGE=nl` is set and an admin views **Settings -> Admin -> General**
- **THEN** the **Default Language** selector displays `Nederlands`, is disabled/read-only, and displays `"Managed by DEFAULT_LANGUAGE environment variable"`

### Requirement: Localized React UI chrome and accessible labels
All user-visible React UI text—navigation links, headers, page content, modals, buttons, status badges, flash/error banners, unit labels, empty states, form labels, placeholders, tooltips, and `aria-label` attributes—SHALL be sourced from the translation catalogs rather than hardcoded English literals, with English loaded synchronously by default so existing unit tests and initial renders remain stable.

#### Scenario: Pre-auth and authenticated chrome render in active locale
- **WHEN** the active locale is Spanish (`es`)
- **THEN** the Login/Setup screens, sidebar/mobile navigation, page headings, buttons, modals, and accessible labels render from the Spanish catalog
