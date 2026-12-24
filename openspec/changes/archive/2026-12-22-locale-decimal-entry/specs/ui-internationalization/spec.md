# Spec Delta

## ADDED Requirements

### Requirement: Locale-aware decimal and math expression parsing
Frontend numeric and price inputs—including `parsePriceInputToMinorUnits`, `evaluateMathExpression`, `NumberInput`, `OptionalNumberInput`, `measurementToPayload`, and numeric category custom fields—SHALL accept both `.` and `,` as decimal separators (without thousands separators) while rejecting malformed inputs, multiple separators in a single number, or fractional digits exceeding currency minor-unit precision.

#### Scenario: Comma-decimal price and math expression parsing
- **WHEN** a user enters `"10,99"`, `",50"`, or `"19,98/2"` in a price input for a two-decimal currency
- **THEN** `parsePriceInputToMinorUnits` returns `1099`, `50`, and `999` respectively, and `evaluateMathExpression("19,98/2")` returns `9.99`

#### Scenario: Rejecting thousands separators and excess precision
- **WHEN** a user enters `"1,234.56"`, `"1.234,56"`, `"1,2,3"`, `"1,234"` (for a two-decimal currency), or `"500,5"` (for a zero-decimal currency like `JPY`)
- **THEN** `parsePriceInputToMinorUnits` returns `"invalid"` and `evaluateMathExpression` returns `null` for multi-separator tokens

#### Scenario: Comma-decimal entry in NumberInput, OptionalNumberInput, and numeric custom fields
- **WHEN** a user enters `"1,5"` or `"3/2"` into a decimal `NumberInput`, `OptionalNumberInput` (such as measurement value), or numeric category custom field
- **THEN** the input parses `1.5`, emits canonical numeric/dot-decimal values (`1.5` or `"1.5"`) to callbacks and API payloads, and `measurementToPayload` / `serializeCustomFieldsDraft` accept comma decimals defensively

### Requirement: Locale-formatted editable numeric drafts, placeholders, and measurements
Editable price drafts (`minorUnitsToInputString`, `resolvePriceDraftOnBlur`), `NumberInput` and `OptionalNumberInput` displayed drafts, measurement displays (`formatMeasurement`, `formatCompactMeasurement`), and localized price input placeholders SHALL format decimal numbers using the active UI locale's decimal separator (derived via `Intl.NumberFormat` with `useGrouping: false`), while `OptionalNumberInput` keeps its emitted `value` canonical (`.` decimal) for callers.

#### Scenario: Price drafts and on-blur normalization follow active UI locale
- **WHEN** the active UI locale is German (`de`) and currency is `EUR`
- **THEN** `minorUnitsToInputString(1099, "EUR")` returns `"10,99"`, `resolvePriceDraftOnBlur("19,98 / 2", "EUR")` returns `"9,99"`, `resolvePriceDraftOnBlur("10.99", "EUR")` returns `"10,99"`, and `resolvePriceDraftOnBlur("4.9", "EUR")` returns `"4,9"` (while in `en`, `"4.9"` remains `"4.9"` and `"4,9"` becomes `"4.9"`)

#### Scenario: NumberInput and OptionalNumberInput display locale decimal while emitting canonical values
- **WHEN** the active UI locale is German (`de`) and `OptionalNumberInput` with `allowDecimal` receives `value="1.5"`
- **THEN** the input displays `"1,5"`, accepts typing `"2,25"` or `"2.25"`, commits `"2.25"` to `onChange`, and displays `"2,25"` on blur or Enter

#### Scenario: Measurements and localized placeholders use active locale decimal separator without grouping
- **WHEN** the active UI locale is German (`de`), French (`fr`), Spanish (`es`), or Dutch (`nl`)
- **THEN** `formatMeasurement` renders `1.5 l` as `"1,5 l"` and `1500 g` as `"1500 g"`, `formatCompactMeasurement(1.44, "kg")` renders `"1,44 kg"`, and localized price placeholders show comma-decimal examples (`4,99`, `9,99/3`)
