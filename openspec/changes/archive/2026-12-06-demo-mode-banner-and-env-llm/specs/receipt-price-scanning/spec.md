# Spec Delta

## MODIFIED Requirements

### Requirement: Ephemeral multi-photo receipt upload and validation
`POST /api/shopping/cart/match-receipt` SHALL accept `multipart/form-data` with 1–4 receipt images (`image/jpeg`, `image/png`, or `image/webp` verified by magic bytes; at most 5 MiB per file and 12 MiB total). Requests MUST require an enabled receipt model (from settings/env outside Demo Mode, or `LLM_PROVIDER` + `LLM_RECEIPT_MODEL` env vars in Demo Mode) and a non-empty cart. Uploaded bytes MUST remain in memory only and be discarded immediately after parsing.

#### Scenario: Empty cart, missing configuration, or demo mode rejected
- **WHEN** an authenticated client calls `POST /api/shopping/cart/match-receipt` with receipt scanning disabled, in Demo Mode without `LLM_PROVIDER` and `LLM_RECEIPT_MODEL` configured via environment variables, or with zero items in `In Cart`
- **THEN** the system rejects the request (HTTP 400 when disabled in standard mode or empty cart; HTTP 403 when unconfigured in Demo Mode) without calling any upstream LLM or writing files

#### Scenario: Env-configured receipt matching succeeds in demo mode
- **WHEN** `DEMO_MODE=true` with `LLM_PROVIDER` and `LLM_RECEIPT_MODEL` configured via environment variables and at least one item in `In Cart`, and a visitor calls `POST /api/shopping/cart/match-receipt` and `POST /api/shopping/cart/apply-receipt`
- **THEN** receipt matching runs against the environment-configured provider subject to the demo LLM rate limit without persisting images or exposing `LLM_API_KEY`, and reviewed prices can be applied to `shopping_cart_items`

#### Scenario: Invalid image count, MIME type, or oversized upload rejected
- **WHEN** a client uploads 0 files, 5 files, an unsupported non-image file disguised as `.jpg`, a file exceeding 5 MiB, or a batch exceeding 12 MiB
- **THEN** the system rejects the request with HTTP 400 or HTTP 422 before invoking the LLM

#### Scenario: Receipt images are processed strictly in memory
- **WHEN** 1–4 valid receipt photos are submitted for parsing
- **THEN** no image files, base64 blobs, or card/payment metadata are written to SQLite or the filesystem
