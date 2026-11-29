# Spec Delta

## ADDED Requirements

### Requirement: Timeout-resilient bulk reclassification batching
`POST /api/products/reclassify/suggest` SHALL process requests in bounded upstream LLM sub-batches using a default upstream timeout of at least 120 seconds, split and retry timed-out multi-item sub-batches while the caller context remains active, and return sanitized per-item error entries (preserving `current_name` as `suggested_name`) when individual items still time out.

#### Scenario: Splitting and retrying a timed-out multi-item sub-batch
- **WHEN** `POST /api/products/reclassify/suggest` sends a multi-item sub-batch to the configured LLM provider and that upstream call hits its client timeout while the caller's HTTP request context is still active
- **THEN** the system splits the timed-out sub-batch into smaller sub-batches and retries them, returning HTTP 200 with the recovered suggestions for items that succeed and sanitized per-item error entries (with `suggested_name` equal to `current_name`) for any individual items that still time out

#### Scenario: Large direct bulk request is split into bounded LLM sub-batches
- **WHEN** an authenticated client sends `POST /api/products/reclassify/suggest` with more products than the per-call LLM batch limit (for example, 12 products)
- **THEN** the system splits the request into bounded upstream LLM sub-batches and returns HTTP 200 with one suggestion entry per requested product in the original requested order
