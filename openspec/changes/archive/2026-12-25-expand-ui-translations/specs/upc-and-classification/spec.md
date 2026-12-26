# Spec Delta

## MODIFIED Requirements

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
