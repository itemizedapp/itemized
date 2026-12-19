# Spec Delta

## ADDED Requirements

### Requirement: Interactive-only restrictions apply to Personal API Tokens
Despite the general acceptance of `itm_...` Personal API Tokens on protected `/api/*` endpoints, endpoints designated as interactive-only SHALL reject Personal API Token authentication with HTTP 403 Forbidden in local, Home Assistant, and Demo authentication modes. Interactive-only restrictions SHALL include sensitive custom-field reveal (`GET /api/products/{id}?include_sensitive=true`) and category custom-field definition mutations.

#### Scenario: Personal API Token is rejected on an interactive-only endpoint
- **WHEN** a client authenticated with a valid `itm_...` Personal API Token owned by an authorized user calls a protected endpoint restricted to interactive sessions
- **THEN** the system rejects the request with HTTP 403 Forbidden without performing the operation or returning restricted data

#### Scenario: Interactive authentication is unaffected by token-class restrictions
- **WHEN** a user authenticated with a browser session cookie, local bearer session, Demo Mode, or trusted Home Assistant Ingress header calls an interactive-only endpoint
- **THEN** the system authenticates the request as that user and processes it normally
