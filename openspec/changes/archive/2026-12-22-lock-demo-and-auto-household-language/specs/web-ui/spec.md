# Spec Delta

## MODIFIED Requirements

### Requirement: Default Language selector in Admin General Settings
**Settings -> Admin -> General** SHALL include a **Household Language** selector with `Auto (Browser language)` (`""`) and Tier 1 autonyms. It SHALL be disabled when `default_language_source` is `"env"` (`"Managed by DEFAULT_LANGUAGE environment variable"`) or `"demo"` / Demo Mode without env override (localized notice pointing to Account Preferences). Otherwise saving SHALL persist via `PATCH /api/settings` (`default_language`) and refresh caches.

#### Scenario: Admin configures instance default language
- **WHEN** `default_language_source` is neither `"env"` nor `"demo"` (and `demo_mode` is false) and an admin selects `Français` under **Household Language** and saves General Settings
- **THEN** `PATCH /api/settings` sends `{"default_language": "fr"}` and users with no personal language preference resolve to French

#### Scenario: Env-managed default language locks the selector
- **WHEN** `DEFAULT_LANGUAGE=nl` or `DEFAULT_LANGUAGE=auto` is set and an admin views **Settings -> Admin -> General**
- **THEN** the **Household Language** selector displays `Nederlands` (or `Auto (Browser language)` for `auto`), is disabled/read-only, and displays `"Managed by DEFAULT_LANGUAGE environment variable"`

#### Scenario: Demo mode locks the household language selector
- **WHEN** `demo_mode` is `true` with `default_language_source: "demo"` and a visitor views **Settings -> Admin -> General**
- **THEN** the **Household Language** selector displays `Auto (Browser language)`, is disabled/read-only, omits `default_language` when saving other General Settings, and displays a localized notice directing visitors to Account Preferences for local language preview
