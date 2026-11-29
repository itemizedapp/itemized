# Spec Delta

## ADDED Requirements

### Requirement: Resilient bulk reclassification chunking and retry
The Reclassify Products modal SHALL request name suggestions in small chunks (5 products per request), continue processing remaining chunks when an individual chunk request fails by recording per-row error entries for the failed chunk, and provide a retry action that re-requests suggestions only for failed rows while preserving already-fetched rows.

#### Scenario: Continuing remaining chunks when one chunk request fails
- **WHEN** a user starts bulk reclassification for a selection spanning multiple chunks and one chunk request to `POST /api/products/reclassify/suggest` fails (for example, due to an upstream timeout or HTTP 502 error)
- **THEN** the modal records unchecked error rows for the products in the failed chunk, continues fetching suggestions for the remaining chunks until all selected products have been attempted, and displays the progress and summary including both succeeded and failed rows

#### Scenario: Retrying failed rows preserves existing suggestions
- **WHEN** the Reclassify Products modal finishes loading with one or more rows in an error state and the user activates `Retry Failed`
- **THEN** the modal re-requests `POST /api/products/reclassify/suggest` only for the failed product IDs (in chunks of 5), updates those rows in place with any newly returned suggestions (auto-checking changed rows that succeed), and leaves previously succeeded rows and user edits intact
