# Spec Delta

## MODIFIED Requirements

### Requirement: Single-container embedded deployment
The application SHALL compile the React frontend into static assets embedded inside the Go server binary and run as a single container serving both the UI and API on one HTTP port (default `8080`). The same image and binary SHALL serve the SPA and API at `/` by default and SHALL also work beneath a static public subpath or a Home Assistant Ingress dynamic prefix without rebuilding the frontend or binary.

#### Scenario: Container serves SPA and API from one port
- **WHEN** the container starts with a mounted `/data` volume
- **THEN** the server initializes `/data/itemized.db` (applying any pending schema migrations automatically), serves the React SPA at `/`, serves JSON endpoints at `/api/*`, and responds `200 OK` on `GET /up`

#### Scenario: Same image serves a static subpath
- **WHEN** the same image is started with `BASE_PATH=/itemized` behind a reverse proxy that exposes `https://home.example.com/itemized` and either preserves or strips that prefix
- **THEN** the server serves the SPA, API, and health checks correctly under `/itemized`, and `/itemized/up` reports healthy

#### Scenario: Same image serves Home Assistant Ingress
- **WHEN** the same image is started with `TRUST_INGRESS_HEADER=true` and Home Assistant forwards requests from a dynamic `/api/hassio_ingress/<token>` prefix in `X-Ingress-Path`
- **THEN** the server serves the SPA, API, and health checks correctly for that prefix without a rebuild

#### Scenario: Root deployment remains unchanged
- **WHEN** the container is started with neither new environment variable set
- **THEN** root-relative routing, assets, cookies, and health checks behave as before, and unprefixed `/up` health checks continue to work
