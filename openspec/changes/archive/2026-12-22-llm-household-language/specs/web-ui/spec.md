# Spec Delta

## MODIFIED Requirements

### Requirement: Default Language selector in Admin General Settings
**Settings -> Admin -> General** SHALL include a **Household Language** selector with `Auto (Browser language)` (`""`) and Tier 1 languages labeled in native autonyms. When `default_language_source === "env"`, it SHALL be disabled and display `"Managed by DEFAULT_LANGUAGE environment variable"`; otherwise saving SHALL persist via `PATCH /api/settings` (`default_language`) and refresh settings and auth status caches.

#### Scenario: Admin configures instance default language
- **WHEN** `default_language_source` is not `"env"` and an admin selects `Français` under **Household Language** and saves General Settings
- **THEN** `PATCH /api/settings` sends `{"default_language": "fr"}` and users with no personal language preference resolve to French

#### Scenario: Env-managed default language locks the selector
- **WHEN** `DEFAULT_LANGUAGE=nl` is set and an admin views **Settings -> Admin -> General**
- **THEN** the **Household Language** selector displays `Nederlands`, is disabled/read-only, and displays `"Managed by DEFAULT_LANGUAGE environment variable"`
