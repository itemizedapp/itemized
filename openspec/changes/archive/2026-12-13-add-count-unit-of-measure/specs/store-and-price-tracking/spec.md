# Spec Delta

## MODIFIED Requirements

### Requirement: Normalized unit-price calculation from measurements
When a priced purchase has a measurement (using the item's variant measurement first, falling back to the product measurement), the system SHALL compute a normalized unit price in canonical comparison units per dimension (e.g., `oz`, `100g`, `fl_oz`, `100ml`, `ft`, `m`, or `ct`) so different package sizes of the same product can be compared directly.

#### Scenario: Comparing different package sizes in weight units
- **WHEN** a product's 16 `oz` variant was bought for `$4.00` (`400` minor units) and a 2 `lb` (`32 oz`) variant was bought for `$6.40` (`640` minor units)
- **THEN** the computed unit prices normalize to `$0.25 / oz` and `$0.20 / oz` respectively

#### Scenario: Comparing different pack sizes in count units
- **WHEN** a product's `12 ct` variant was bought for `$3.60` (`360` minor units) and an `18 ct` variant was bought for `$4.50` (`450` minor units)
- **THEN** the computed unit prices normalize to `$0.30 / ct` and `$0.25 / ct` (`unit_price_unit: "ct"`) respectively

#### Scenario: Missing or zero measurement omits unit price
- **WHEN** neither the item's variant nor its product defines a positive measurement
- **THEN** the price history entry exposes `unit_price_cents: null` and `unit_price_unit: null` without error

### Requirement: Cross-store recent price comparison rules
Cross-store shopping deal hints SHALL compare each store's **most recent** priced `Item` purchase and emit `cheaper_store` only when savings are at least `10%`. Comparisons SHALL use normalized unit prices (`"unit_price"`) when both latest purchases share a canonical unit (including `ct`), raw `price_cents` (`"package_price"`) when neither has measurements, and SHALL be skipped when measurements are incomparable.

#### Scenario: Comparing different package sizes via normalized unit price
- **WHEN** Store A's latest purchase is a `16 oz` variant at `$4.00` (`$0.25 / oz`) and Store B's latest purchase is a `32 oz` variant at `$6.40` (`$0.20 / oz`, `20%` cheaper per `oz`)
- **THEN** the comparison evaluates `"unit_price"` and identifies Store B as `20%` cheaper even though its package price (`$6.40`) is higher

#### Scenario: Comparing different count pack sizes across stores via per-count unit price
- **WHEN** Store A's latest purchase is a `12 ct` variant at `$3.60` (`$0.30 / ct`) and Store B's latest purchase is an `18 ct` variant at `$4.50` (`$0.25 / ct`, `16.7%` cheaper per `ct`)
- **THEN** the comparison evaluates `"unit_price"` with `unit_price_unit: "ct"` and identifies Store B as cheaper even though its package price (`$4.50`) is higher

#### Scenario: Outdated historical sale does not trigger a false cheaper-store hint
- **WHEN** Store B had an older purchase at `$2.00` in January, a newer purchase at `$5.00` in November, and Store A's latest purchase is `$4.80` in December
- **THEN** Store B's latest price (`$5.00`) is compared against Store A (`$4.80`), so no cheaper-store nudge is emitted

#### Scenario: Incomparable measurements skip cross-store comparison
- **WHEN** Store A's latest purchase uses a variant with weight (`16 oz`) or count (`12 ct`) and Store B's latest purchase uses a variant with no measurement or a different dimension (such as `fl_oz` or `oz` vs `ct`)
- **THEN** the system skips cross-store comparison and omits `cheaper_store` instead of producing an inaccurate comparison
