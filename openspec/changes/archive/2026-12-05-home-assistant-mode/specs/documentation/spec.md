# Spec Delta

## MODIFIED Requirements

### Requirement: Configuration reference is complete
`docs/self-hosting/configuration.md` SHALL list every environment variable read by Itemized (`cmd/`, `internal/`, and `docker-entrypoint.sh`), each with its default value, an example, whether it can also be edited in Settings, and a link to the page that explains it (including `AUTH_MODE`, `HA_TRUSTED_PROXIES`, and `HA_APP_SLUG`, with Home Assistant mode usage and `itemized-ha-app` guidance documented in `docs/self-hosting/README.md` and `docs/configure/accounts-and-sso.md`). No environment variable SHALL be mandatory, and the page SHALL state that first. A Go test SHALL collect all environment variable names read by `cmd/`, `internal/`, and `docker-entrypoint.sh` and SHALL fail when a variable is read in code but missing from `docs/self-hosting/configuration.md`, or listed in the table but never read.

#### Scenario: Undocumented environment variable
- **WHEN** a change makes `internal/api` read a new environment variable `MAX_UPLOAD_MB` without adding a row to `docs/self-hosting/configuration.md`
- **THEN** `go test ./...` fails and names `MAX_UPLOAD_MB` and the file that reads it

#### Scenario: Stale environment variable row
- **WHEN** an environment variable is removed from code while its row remains in `docs/self-hosting/configuration.md`
- **THEN** `go test ./...` fails and names the stale row

#### Scenario: Home Assistant mode environment variables documented
- **WHEN** `AUTH_MODE`, `HA_TRUSTED_PROXIES`, and `HA_APP_SLUG` are read in code
- **THEN** `docs/self-hosting/configuration.md` lists all three variables with defaults and links, and `make docs-check` passes
