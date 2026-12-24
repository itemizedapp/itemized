# Spec Delta

## ADDED Requirements

### Requirement: Multilingual receipt parsing and Tier 1 unit aliases
`POST /api/shopping/cart/match-receipt` SHALL pass household `default_language` (when set), instruct vision models on non-English receipts and European comma decimals (`10,99`, `1,44 kg`) while keeping JSON numbers as standard floats and prices as minor-unit integers, parse unambiguous comma-decimal float strings, and map Tier 1 receipt unit abbreviations to canonical units.

#### Scenario: Prompt includes household language and comma-decimal guidance
- **WHEN** household `default_language` is `"de"` and a receipt is submitted to `POST /api/shopping/cart/match-receipt`
- **THEN** the prompt identifies German (`de`) as the household language and instructs handling comma decimals (`10,99` → `1099`, `1,44 kg` → `1.44`) while returning minor-unit integers and dot decimals

#### Scenario: Unambiguous comma-decimal float strings are parsed
- **WHEN** the LLM returns `"measurement_value": "1,44"` or `"quantity": "2,5"`
- **THEN** the parser interprets them as `1.44` and `2.5` rather than discarding them

#### Scenario: Tier 1 European unit abbreviations normalize to canonical units
- **WHEN** the LLM returns receipt units such as `"Stk."`, `"Stück"`, `"pce"`, `"pièce"`, `"ud."`, `"uds"`, `"stuks"`, `"Gramm"`, `"Kilogramm"`, or `"Litro"`
- **THEN** they normalize to canonical units `"ct"`, `"ct"`, `"ct"`, `"ct"`, `"ct"`, `"ct"`, `"ct"`, `"g"`, `"kg"`, and `"l"` respectively
