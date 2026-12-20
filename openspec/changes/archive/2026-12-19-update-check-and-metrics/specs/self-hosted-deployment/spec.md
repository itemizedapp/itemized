# Spec Delta

## ADDED Requirements

### Requirement: Optional DISABLE_UPDATE_CHECK environment variable and container marker
The server SHALL support an optional, unprefixed `DISABLE_UPDATE_CHECK` environment variable (case-insensitive `"true"`) that disables outbound update checks and locks the admin UI toggle to off (`update_check_source: "env"`). The official `Dockerfile` SHALL create a static `/etc/itemized-container` marker file so containerized deployments (Docker, Podman, Kubernetes, and Unraid) are deterministically identified as `docker` (unless superseded by Home Assistant App signals).

#### Scenario: DISABLE_UPDATE_CHECK=true disables checks and locks Settings
- **WHEN** the container starts with `DISABLE_UPDATE_CHECK=true`
- **THEN** no `instance_id` is generated, no outbound update requests are sent, and `GET /api/settings` reports `update_check_enabled: false` and `update_check_source: "env"`

#### Scenario: Official container image carries container marker file
- **WHEN** the server runs inside the official Docker image without Home Assistant App signals
- **THEN** `/etc/itemized-container` exists and install-method detection resolves to `"docker"`
