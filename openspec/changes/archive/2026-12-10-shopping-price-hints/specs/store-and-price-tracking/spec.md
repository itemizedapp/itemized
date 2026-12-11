# Spec Delta

## ADDED Requirements

### Requirement: Cross-store recent price comparison rules
Cross-store shopping deal hints SHALL compare each store's **most recent** priced `Item` purchase and emit `cheaper_store` only when savings are at least `10%`. Comparisons SHALL use normalized unit prices (`"unit_price"`) when both latest purchases share a canonical unit, raw `price_cents` (`"package_price"`) when neither has measurements, and SHALL be skipped when measurements are incomparable.

#### Scenario: Comparing different package sizes via normalized unit price
- **WHEN** Store A's latest purchase is a `16 oz` variant at `$4.00` (`$0.25 / oz`) and Store B's latest purchase is a `32 oz` variant at `$6.40` (`$0.20 / oz`, `20%` cheaper per `oz`)
- **THEN** the comparison evaluates `"unit_price"` and identifies Store B as `20%` cheaper even though its package price (`$6.40`) is higher

#### Scenario: Outdated historical sale does not trigger a false cheaper-store hint
- **WHEN** Store B had an older purchase at `$2.00` in January, a newer purchase at `$5.00` in November, and Store A's latest purchase is `$4.80` in December
- **THEN** Store B's latest price (`$5.00`) is compared against Store A (`$4.80`), so no cheaper-store nudge is emitted

#### Scenario: Incomparable measurements skip cross-store comparison
- **WHEN** Store A's latest purchase uses a variant with weight (`16 oz`) and Store B's latest purchase uses a variant with no measurement (or a different dimension such as `fl_oz`)
- **THEN** the system skips cross-store comparison and omits `cheaper_store` instead of producing an inaccurate comparison
