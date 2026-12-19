# Spec Delta

## ADDED Requirements

### Requirement: Custom field definition mutations require an interactive session
Creating, updating, or deleting category custom field definitions (`POST /api/categories/{id}/fields`, `PATCH /api/categories/{id}/fields/{fieldId}`, and `DELETE /api/categories/{id}/fields/{fieldId}`) SHALL require an interactive session. Requests authenticated with an `itm_...` Personal API Token SHALL be rejected with HTTP 403 Forbidden without modifying definitions. Listing definitions via `GET /api/categories/{id}/fields` SHALL remain available to Personal API Tokens.

#### Scenario: Personal API Tokens cannot create a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `POST /api/categories/{id}/fields` in local or Home Assistant mode
- **THEN** the system rejects the request with HTTP 403 Forbidden and does not create the field definition

#### Scenario: Personal API Tokens cannot toggle sensitive or update a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `PATCH /api/categories/{id}/fields/{fieldId}` with `{"sensitive": false}` and then requests `GET /api/products/{id}` or `GET /api/items`
- **THEN** the system rejects the patch with HTTP 403 Forbidden, does not change the definition, and continues to omit the sensitive plaintext from product and item responses

#### Scenario: Personal API Tokens cannot delete a field definition
- **WHEN** a client authenticated with an `itm_...` Personal API Token sends `DELETE /api/categories/{id}/fields/{fieldId}`
- **THEN** the system rejects the request with HTTP 403 Forbidden and does not delete the definition or its stored values

#### Scenario: Interactive sessions can still manage field definitions
- **WHEN** a user authenticated with a browser session cookie, local bearer session, Demo Mode, or trusted Home Assistant Ingress header sends create, patch, or delete requests to category custom field endpoints
- **THEN** the system processes the mutation normally
