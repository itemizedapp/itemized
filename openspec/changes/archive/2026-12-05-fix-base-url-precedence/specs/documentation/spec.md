# Spec Delta

## MODIFIED Requirements

### Requirement: Configuration reference is complete
`docs/self-hosting/configuration.md` SHALL list every environment variable read by Itemized (`cmd/`, `internal/`, and `docker-entrypoint.sh`), each with its default value, an example, whether it can also be edited in Settings (explicitly noting that `BASE_URL` takes precedence over the Settings UI and locks the field read-only when set), and a link to the page that explains it. No environment variable SHALL be mandatory, and the page SHALL state that first. A Go test SHALL collect all environment variable names read by `cmd/`, `internal/`, and `docker-entrypoint.sh` and SHALL fail when a variable is read in code but missing from `docs/self-hosting/configuration.md`, or listed in the table but never read.

#### Scenario: Undocumented environment variable
- **WHEN** a change makes `internal/api` read a new environment variable `MAX_UPLOAD_MB` without adding a row to `docs/self-hosting/configuration.md`
- **THEN** `go test ./...` fails and names `MAX_UPLOAD_MB` and the file that reads it

#### Scenario: Stale environment variable row
- **WHEN** an environment variable is removed from code while its row remains in `docs/self-hosting/configuration.md`
- **THEN** `go test ./...` fails and names the stale row

#### Scenario: BASE_URL precedence documented across config and self-hosting docs
- **WHEN** an operator reads `docs/self-hosting/configuration.md` or `docs/self-hosting/README.md`
- **THEN** the documentation states that `BASE_URL` overrides the Settings UI (`settings.base_url`), makes the UI field read-only when set, and must never be set to a rotating `/api/hassio_ingress/` URL
