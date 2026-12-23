# Spec Delta

## ADDED Requirements

### Requirement: Document household language behavior for UPC lookup and AI
`docs/configure/upc-and-ai.md`, `docs/configure/settings.md`, and `docs/self-hosting/configuration.md` SHALL refer to the instance setting as **Household Language** (keeping `DEFAULT_LANGUAGE` and `default_language`). `docs/configure/upc-and-ai.md` SHALL explain that OpenFoodFacts lookup, LLM naming/reclassification, and receipt parsing follow **Household Language** rather than user preferences, preserving catalog/input language on **Auto**.

#### Scenario: Docs checks pass with updated Household Language guides
- **WHEN** `make docs-check` runs after updating `docs/configure/upc-and-ai.md`, `docs/configure/settings.md`, and `docs/self-hosting/configuration.md`
- **THEN** all three guides refer to **Household Language**, stay within word limits with lowercase `itemized` outside sentence starts, and pass all docs checks
