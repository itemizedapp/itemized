# Spec Delta

## ADDED Requirements

### Requirement: Privacy transparency document and update-check doc parity
The repository SHALL include a root `PRIVACY.md` documenting exact metadata transmitted during update checks, data explicitly never collected, edge IP stripping, disabled Workers Logs/Traces, monthly salted SHA-256 hashing (`SHA256(uuid + ":" + YYYY-MM + ":" + SECRET_SALT)`), direct source links to the Go client (`internal/updates/`) and Cloudflare Worker (`workers/updates/src/index.ts`), and opt-out instructions (`DISABLE_UPDATE_CHECK=true` and the Admin UI toggle). `DISABLE_UPDATE_CHECK` SHALL be documented in `docs/self-hosting/configuration.md` and `internal/updates` SHALL be documented in `docs/architecture.md` and `docs/contributing/packages.md` so automated `internal/docsverify` checks pass. All authored docs SHALL follow the lowercase `itemized` brand-casing rule outside sentence starts.

#### Scenario: PRIVACY.md links directly to auditable client and receiver code
- **WHEN** a user or operator opens `PRIVACY.md` from the repository root or Admin Settings
- **THEN** it clearly enumerates every header sent, explains monthly salted hashing and IP stripping, links directly to `internal/updates/` and `workers/updates/src/index.ts`, and documents how to disable update checks
