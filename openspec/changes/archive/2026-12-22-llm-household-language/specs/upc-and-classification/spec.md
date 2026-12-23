# Spec Delta

## ADDED Requirements

### Requirement: Household-language localized OpenFoodFacts lookup
When household `default_language` is set (`en`, `de`, `fr`, `es`, `nl`), `POST /api/upc/lookup` SHALL prefer OpenFoodFacts `product_name_<lang>` and `generic_name_<lang>` over generic `product_name` and `generic_name`, falling back when absent. Individual `users.language` SHALL NOT affect lookup language.

#### Scenario: Localized product_name and generic_name are preferred
- **WHEN** household `default_language` is `"de"` and OpenFoodFacts returns both `product_name: "Organic Whole Milk"` and `product_name_de: "Bio Vollmilch"` (with `generic_name_de: "Vollmilch"`)
- **THEN** `POST /api/upc/lookup` returns `Title` built from `"Bio Vollmilch"` and `Description: "Vollmilch"`

#### Scenario: Missing localized field falls back to default field
- **WHEN** household `default_language` is `"fr"` and OpenFoodFacts has no non-empty `product_name_fr`
- **THEN** `POST /api/upc/lookup` falls back to `product_name` (and `generic_name` / `categories`)

#### Scenario: Unset household default uses standard OpenFoodFacts fields
- **WHEN** household `default_language` is `""` (`auto`) even if the requesting user has `users.language: "es"`
- **THEN** `POST /api/upc/lookup` uses the default `product_name` and `generic_name` fields

### Requirement: Household-language LLM product naming and reclassification
`POST /api/upc/classify` and `POST /api/products/reclassify/suggest` SHALL use only household `default_language` (never `users.language`). When set, prompts SHALL require comma-inverted generic names in that language with natural capitalization and localized examples. When unset (`auto`), prompts SHALL preserve the language of existing catalog items or the input title instead of translating to English.

#### Scenario: Household language guides LLM naming and reclassification
- **WHEN** household `default_language` is `"de"` and a user with `users.language: "fr"` triggers `POST /api/upc/classify` or `POST /api/products/reclassify/suggest`
- **THEN** the prompt instructs German (`de`) output with natural German capitalization and German examples, ignoring the user's `"fr"` preference

#### Scenario: Auto mode preserves existing catalog or input language
- **WHEN** household `default_language` is `""` (`auto`)
- **THEN** the LLM prompt instructs matching the language of `existing_products` / `categories` (or the input title / `current_name` when empty) rather than translating into English
