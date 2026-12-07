# Spec Delta

## MODIFIED Requirements

### Requirement: Direct UPC lookup via OpenFoodFacts
When a scanned retail barcode is not already associated in `barcodes`, the system SHALL query OpenFoodFacts with `product_type=all` (covering OpenFoodFacts, OpenProductsFacts, OpenBeautyFacts, and OpenPetFoodFacts), follow bounded HTTPS redirects to trusted Open Facts domains while rejecting untrusted hosts, and return the normalized title, description, measurement, and optional `source` if found.

#### Scenario: Successful OpenFoodFacts lookup
- **WHEN** an unrecognized retail barcode is looked up and the upstream response returns food product data (`product_type: "food"`)
- **THEN** the system returns the normalized title, description, measurement, and `source: "OpenFoodFacts"` for use in product creation

#### Scenario: Successful sibling Open Facts lookup via redirect
- **WHEN** an unrecognized retail barcode is looked up via `?product_type=all` and `world.openfoodfacts.org` responds with an HTTP 302 redirect to a sibling Open Facts host (such as `world.openbeautyfacts.org` or `world.openproductsfacts.org`)
- **THEN** the system follows the redirect and returns the normalized title, description, measurement, and matching `source` (`OpenBeautyFacts`, `OpenProductsFacts`, or `OpenPetFoodFacts`)

#### Scenario: Redirect to untrusted external host is rejected
- **WHEN** the upstream lookup responds with an HTTP redirect to a host outside the configured base host and trusted Open Facts domains
- **THEN** the system rejects the redirect instead of forwarding the request to the untrusted host, treating the lookup as unavailable so the Purchase workflow degrades gracefully

#### Scenario: Barcode not found or upstream unavailable
- **WHEN** the Open Facts lookup returns no match (`status: 0` or HTTP 404) or is unreachable
- **THEN** the system returns a not-found result without failing the Purchase workflow so the user can still create or select a product manually
