# Spec Delta

## ADDED Requirements

### Requirement: Internationalization and translation contribution documentation
`CONTRIBUTING.md` SHALL document in-repo LLM-assisted translation maintenance (domain glossary + parity checks) preserving single-copyright-holder status and welcoming wording fixes and language requests via GitHub Issues rather than PRs. `docs/self-hosting/configuration.md` SHALL document `DEFAULT_LANGUAGE`, `docs/configure/settings.md` SHALL document Language settings, `docs/api.md` SHALL document language API fields, and a `docs/` page SHALL cover `ui-internationalization`.

#### Scenario: Automated docs checks pass with DEFAULT_LANGUAGE and capability coverage
- **WHEN** `make docs-check` and `go test ./internal/docsverify/...` run after implementation
- **THEN** `DEFAULT_LANGUAGE` is verified in `docs/self-hosting/configuration.md`, `ui-internationalization` is listed in at least one `docs/` page's `capabilities:` front matter, and lowercase `itemized` brand-casing checks pass outside sentence starts
