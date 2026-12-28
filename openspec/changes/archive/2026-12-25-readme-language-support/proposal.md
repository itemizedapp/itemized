# Proposal

## Why

Itemized ships 18 embedded UI and household locales (`v1.23.0`), but the project `README.md` only surfaces language support in a single `DEFAULT_LANGUAGE` row at the bottom of the Configuration table. Visitors browsing the GitHub repository cannot tell at a glance that itemized supports their language or how per-user and household language settings work.

## What Changes

- Update `web/scripts/docs/readme.ts` to import `SUPPORTED_LANGUAGES` from `web/src/i18n/languages.ts` and generate a concise `## Languages` section in `README.md` placed between `## What itemized does` and `## Screenshots`, listing the locale count (`18`) and all supported languages in their native names, summarizing embedded lazy-loaded UI translations (no external CDN), per-user language preference with browser auto-detection, and Household Language behavior for OpenFoodFacts, AI classification, and receipt matching (linking to `docs/configure/settings.md` and `docs/configure/upc-and-ai.md#household-language-behavior`).
- Update the `summary` front matter in `docs/configure/settings.md` to mention language preferences alongside Settings panels so the auto-generated "What itemized does" list in `README.md` also reflects language support.
- Regenerate `README.md` (along with static docs and the in-app Help bundle) via `make docs-build`.
- Out of scope: adding a new `docs/configure/languages.md` page (keeps existing `v1.23.0` doc links intact for `itemized-website`), mentioning currencies (kept implicit), or changing runtime i18n behavior.

## Capabilities

### New Capabilities

### Modified Capabilities

- `documentation`: Extend the `README maintained from docs` requirement so the generated `README.md` includes a `## Languages` section derived from `SUPPORTED_LANGUAGES` in `web/src/i18n/languages.ts` and fails staleness checks if locales drift.

## Impact

- `web/scripts/docs/readme.ts`
- `docs/configure/settings.md`
- Generated `README.md` and regenerated in-app Help bundle (`web/src/help/`)
- No runtime, API, database, or environment variable changes; no `changelog.d/` fragment required.
